import { Router } from "express";
import { Prisma, UserStatus } from "@prisma/client";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { createOpaqueToken, hashOpaqueToken } from "../../lib/auth-tokens.js";
import { assertEmailProviderConfigured, sendTransactionalEmail } from "../../lib/email.js";
import { brandedEmail, emailActionHtml, emailTextHtml } from "../../lib/email-template.js";
import { HttpError } from "../../lib/http-error.js";
import { routeId } from "../../lib/ids.js";
import { parsePagination } from "../../lib/pagination.js";
import { sendPage } from "../../lib/pagination-response.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";

export const staffRouter = Router();
staffRouter.use(authenticate, requirePermission("access.manage"));
const staffWhere: Prisma.UserWhereInput = { deletedAt: null, roles: { some: { role: { key: { in: ["ADMIN", "STAFF"] } } } } };
const staffSelect = {
  id: true, email: true, firstName: true, lastName: true, phone: true, status: true,
  emailVerifiedAt: true, createdAt: true, updatedAt: true,
  roles: { select: { role: { select: { id: true, key: true, name: true } } } },
} satisfies Prisma.UserSelect;
const roleIdsSchema = z.array(z.string().uuid()).max(50).refine((ids) => ids.length === new Set(ids).size, "Duplicate roles are not allowed.");

async function markerRole(transaction: Prisma.TransactionClient) {
  const marker = await transaction.role.upsert({
    where: { key: "STAFF" }, update: {},
    create: { key: "STAFF", name: "Staff access", description: "Allows staff to sign in; grants no permissions.", isSystem: true },
    include: { _count: { select: { permissions: true } } },
  });
  if (!marker.isSystem || marker._count.permissions !== 0) {
    throw new HttpError(409, "STAFF_ROLE_CONFLICT", "The STAFF role must be a system role without permissions. Resolve the role conflict before proceeding.");
  }
  return marker;
}

async function selectedRoles(transaction: Prisma.TransactionClient, ids: string[]) {
  const roles = await transaction.role.findMany({ where: { id: { in: ids } }, select: { id: true, key: true } });
  if (roles.length !== ids.length || roles.some((role) => ["CUSTOMER", "STAFF"].includes(role.key))) {
    throw new HttpError(400, "INVALID_STAFF_ROLES", "Select existing staff roles only; customer and staff-access roles cannot be assigned here.");
  }
  return roles;
}

async function issueInvitation(transaction: Prisma.TransactionClient, userId: string, token: string, now: Date) {
  const recent = await transaction.passwordResetToken.count({ where: { userId, createdAt: { gt: new Date(now.getTime() - 15 * 60_000) } } });
  if (recent >= 3) throw new HttpError(429, "INVITATION_RATE_LIMIT", "Too many invitations sent. Try again later.");
  await transaction.passwordResetToken.updateMany({ where: { userId, consumedAt: null }, data: { consumedAt: now } });
  await transaction.passwordResetToken.create({ data: { userId, tokenHash: hashOpaqueToken(token), expiresAt: new Date(now.getTime() + 60 * 60_000) } });
}

function invitationUrl(token: string) {
  if (process.env.NODE_ENV === "production" && !process.env.STOREFRONT_URL) {
    throw new HttpError(503, "INVALID_STOREFRONT_URL", "Configure the public HTTPS storefront URL before inviting staff.");
  }
  let url: URL;
  try {
    url = new URL(`/staff-invitation#token=${token}`, process.env.STOREFRONT_URL ?? "http://localhost:3000");
  } catch {
    throw new HttpError(503, "INVALID_STOREFRONT_URL", "The storefront URL is not configured correctly.");
  }
  if (!["http:", "https:"].includes(url.protocol)) throw new HttpError(503, "INVALID_STOREFRONT_URL", "The storefront URL must use HTTP or HTTPS.");
  if (process.env.NODE_ENV === "production" && url.protocol !== "https:") {
    throw new HttpError(503, "INVALID_STOREFRONT_URL", "The production storefront URL must use HTTPS.");
  }
  return url.toString();
}

async function deliverInvitation(email: string, token: string, url: string) {
  try {
    const template = await brandedEmail({
      title: "Your Sheetal staff invitation",
      bodyHtml: emailTextHtml("Set up your Sheetal staff account using this one-hour link:") + emailActionHtml("Accept staff invitation", url),
    });
    await sendTransactionalEmail({
      to: email, idempotencyKey: hashOpaqueToken(token), subject: "Your Sheetal staff invitation",
      text: `Set up your Sheetal staff account using this link, which expires in one hour: ${url}`,
      ...template,
    });
  } catch {
    throw new HttpError(502, "INVITATION_DELIVERY_UNKNOWN", "The account was saved, but invitation delivery could not be confirmed. Check delivery before resending.");
  }
}

staffRouter.get("/", asyncHandler(async (request, response) => {
  const pagination = parsePagination(request.query);
  const query = z.object({ q: z.string().trim().max(120).optional(), status: z.enum(["ACTIVE", "SUSPENDED"]).optional() }).parse(request.query);
  const where: Prisma.UserWhereInput = {
    ...staffWhere, ...(query.status ? { status: query.status } : {}),
    ...(query.q ? { OR: [
      { firstName: { contains: query.q, mode: "insensitive" } },
      { lastName: { contains: query.q, mode: "insensitive" } },
      { email: { contains: query.q, mode: "insensitive" } },
    ] } : {}),
  };
  const [data, total] = await prisma.$transaction([
    prisma.user.findMany({ where, skip: pagination.skip, take: pagination.limit, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: staffSelect }),
    prisma.user.count({ where }),
  ]);
  response.setHeader("Cache-Control", "no-store");
  sendPage(response, data, total, pagination);
}));

staffRouter.get("/me", asyncHandler(async (request, response) => {
  response.setHeader("Cache-Control", "no-store");
  response.json({ data: { userId: request.auth!.userId } });
}));

staffRouter.post("/roles", asyncHandler(async (request, response) => {
  const input = z.object({
    key: z.string().trim().min(2).max(64).regex(/^[A-Z][A-Z0-9_]*$/),
    name: z.string().trim().min(1).max(120),
    permissionIds: z.array(z.string().uuid()).max(250).refine((ids) => ids.length === new Set(ids).size, "Duplicate permissions are not allowed."),
  }).strict().parse(request.body);
  if (["ADMIN", "CUSTOMER", "STAFF"].includes(input.key)) {
    throw new HttpError(409, "SYSTEM_ROLE_PROTECTED", "That role key is reserved.");
  }
  const role = await prisma.$transaction(async (transaction) => {
    const count = await transaction.permission.count({ where: { id: { in: input.permissionIds } } });
    if (count !== input.permissionIds.length) throw new HttpError(400, "INVALID_PERMISSION", "One or more permissions do not exist.");
    const created = await transaction.role.create({ data: { key: input.key, name: input.name } });
    if (input.permissionIds.length) {
      await transaction.rolePermission.createMany({ data: input.permissionIds.map((permissionId) => ({ roleId: created.id, permissionId })) });
    }
    await transaction.auditLog.create({ data: {
      actorUserId: request.auth!.userId, action: "staff.role.create", entityType: "Role", entityId: created.id,
      requestId: request.header("x-request-id"), after: { key: created.key, permissionIds: input.permissionIds },
    } });
    return created;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  response.status(201).json({ data: role });
}));

staffRouter.post("/", asyncHandler(async (request, response) => {
  const input = z.object({
    email: z.string().trim().email().max(320).transform((value) => value.toLowerCase()),
    firstName: z.string().trim().min(1).max(100), lastName: z.string().trim().min(1).max(100),
    roleIds: roleIdsSchema,
  }).strict().parse(request.body);
  assertEmailProviderConfigured();
  const token = createOpaqueToken();
  const url = invitationUrl(token);
  const now = new Date();
  const user = await prisma.$transaction(async (transaction) => {
    const marker = await markerRole(transaction);
    const roles = await selectedRoles(transaction, input.roleIds);
    const created = await transaction.user.create({
      data: { email: input.email, firstName: input.firstName, lastName: input.lastName,
        roles: { create: [marker.id, ...roles.map((role) => role.id)].map((roleId) => ({ roleId })) } },
      select: staffSelect,
    });
    await issueInvitation(transaction, created.id, token, now);
    await transaction.auditLog.create({ data: {
      actorUserId: request.auth!.userId, action: "staff.invite", entityType: "User", entityId: created.id,
      requestId: request.header("x-request-id"), after: { roles: ["STAFF", ...roles.map((role) => role.key)] },
    } });
    return created;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  await deliverInvitation(input.email, token, url);
  response.status(201).json({ data: user });
}));

staffRouter.post("/:id/invitation", asyncHandler(async (request, response) => {
  const id = routeId(request);
  z.object({}).strict().parse(request.body);
  assertEmailProviderConfigured();
  const token = createOpaqueToken();
  const url = invitationUrl(token);
  const now = new Date();
  const email = await prisma.$transaction(async (transaction) => {
    const user = await transaction.user.findFirst({
      where: { ...staffWhere, id, status: UserStatus.ACTIVE, emailVerifiedAt: null, passwordHash: null,
        roles: { some: { role: { key: "STAFF" } }, none: { role: { key: "CUSTOMER" } } } },
      select: { email: true },
    });
    if (!user?.email) throw new HttpError(409, "INVITATION_NOT_ALLOWED", "Only active staff with an unaccepted invitation can receive a new invitation.");
    await issueInvitation(transaction, id, token, now);
    await transaction.auditLog.create({ data: {
      actorUserId: request.auth!.userId, action: "staff.invitation.resend", entityType: "User", entityId: id,
      requestId: request.header("x-request-id"),
    } });
    return user.email;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  await deliverInvitation(email, token, url);
  response.json({ data: { message: "Invitation sent." } });
}));

staffRouter.patch("/:id", asyncHandler(async (request, response) => {
  const id = routeId(request);
  const input = z.object({
    firstName: z.string().trim().min(1).max(100).nullable().optional(),
    lastName: z.string().trim().min(1).max(100).nullable().optional(),
    phone: z.string().trim().min(6).max(32).nullable().optional(),
    status: z.enum(["ACTIVE", "SUSPENDED"]).optional(),
  }).strict().refine((value) => Object.keys(value).length > 0).parse(request.body);
  if (id === request.auth!.userId && input.status) throw new HttpError(403, "SELF_STATUS_PROTECTED", "You cannot change your own account status.");
  const result = await prisma.$transaction(async (transaction) => {
    const current = await transaction.user.findFirst({ where: { ...staffWhere, id }, select: staffSelect });
    if (!current) throw new HttpError(404, "STAFF_NOT_FOUND", "Staff account was not found.");
    if (input.status === "SUSPENDED" && current.status === "ACTIVE" && current.roles.some(({ role }) => role.key === "ADMIN")) {
      const count = await transaction.user.count({ where: { status: UserStatus.ACTIVE, deletedAt: null, roles: { some: { role: { key: "ADMIN" } } } } });
      if (count <= 1) throw new HttpError(409, "LAST_ADMIN_PROTECTED", "The last active administrator cannot be suspended.");
    }
    const updated = await transaction.user.update({ where: { id }, data: input, select: staffSelect });
    if (input.status === "SUSPENDED" && current.status !== "SUSPENDED") {
      await transaction.authSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      await transaction.passwordResetToken.updateMany({ where: { userId: id, consumedAt: null }, data: { consumedAt: new Date() } });
    }
    await transaction.auditLog.create({ data: {
      actorUserId: request.auth!.userId, action: "staff.update", entityType: "User", entityId: id,
      requestId: request.header("x-request-id"),
      before: { firstName: current.firstName, lastName: current.lastName, phone: current.phone, status: current.status },
      after: { firstName: updated.firstName, lastName: updated.lastName, phone: updated.phone, status: updated.status },
    } });
    return updated;
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  response.json({ data: result });
}));

staffRouter.put("/:id/roles", asyncHandler(async (request, response) => {
  const id = routeId(request);
  const { roleIds } = z.object({ roleIds: roleIdsSchema }).strict().parse(request.body);
  if (id === request.auth!.userId) throw new HttpError(403, "SELF_ROLES_PROTECTED", "You cannot change your own roles.");
  const result = await prisma.$transaction(async (transaction) => {
    const current = await transaction.user.findFirst({ where: { ...staffWhere, id }, select: staffSelect });
    if (!current) throw new HttpError(404, "STAFF_NOT_FOUND", "Staff account was not found.");
    if (current.roles.some(({ role }) => role.key === "CUSTOMER")) {
      throw new HttpError(409, "MIXED_ACCOUNT_PROTECTED", "This account also has a customer role; review it in Roles & permissions.");
    }
    const marker = await markerRole(transaction);
    const roles = await selectedRoles(transaction, roleIds);
    if (current.status === "ACTIVE" && current.roles.some(({ role }) => role.key === "ADMIN") && !roles.some((role) => role.key === "ADMIN")) {
      const count = await transaction.user.count({ where: { status: UserStatus.ACTIVE, deletedAt: null, roles: { some: { role: { key: "ADMIN" } } } } });
      if (count <= 1) throw new HttpError(409, "LAST_ADMIN_PROTECTED", "The last active administrator cannot be removed.");
    }
    await transaction.userRole.deleteMany({ where: { userId: id } });
    await transaction.userRole.createMany({ data: [marker.id, ...roles.map((role) => role.id)].map((roleId) => ({ userId: id, roleId })) });
    await transaction.authSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    await transaction.auditLog.create({ data: {
      actorUserId: request.auth!.userId, action: "staff.roles.replace", entityType: "User", entityId: id,
      requestId: request.header("x-request-id"), before: current.roles.map(({ role }) => role.key),
      after: ["STAFF", ...roles.map((role) => role.key)],
    } });
    return transaction.user.findFirstOrThrow({ where: { ...staffWhere, id }, select: staffSelect });
  }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
  response.json({ data: result });
}));
