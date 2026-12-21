import { Router } from "express";
import { Prisma, UserStatus } from "@prisma/client";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { HttpError } from "../../lib/http-error.js";
import { parsePagination } from "../../lib/pagination.js";
import { sendPage } from "../../lib/pagination-response.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";
import { routeId } from "../../lib/ids.js";

export const usersRouter = Router();

async function preserveLastActiveAdmin(
  transaction: Prisma.TransactionClient,
  userId: string,
  nextStatus: UserStatus,
) {
  if (nextStatus === UserStatus.ACTIVE) return;
  const user = await transaction.user.findFirstOrThrow({
    where: { id: userId, deletedAt: null },
    include: { roles: { include: { role: { select: { key: true } } } } },
  });
  if (
    user.status !== UserStatus.ACTIVE ||
    !user.roles.some(({ role }) => role.key === "ADMIN")
  ) {
    return;
  }
  const activeAdmins = await transaction.user.count({
    where: {
      status: UserStatus.ACTIVE,
      deletedAt: null,
      roles: { some: { role: { key: "ADMIN" } } },
    },
  });
  if (activeAdmins <= 1) {
    throw new HttpError(
      409,
      "LAST_ADMIN_PROTECTED",
      "The last active administrator cannot be deactivated.",
    );
  }
}

async function protectStaffAccount(
  transaction: Prisma.TransactionClient,
  userId: string,
  actorId: string,
  permissions: string[],
  deleting: boolean,
) {
  const user = await transaction.user.findFirstOrThrow({
    where: { id: userId, deletedAt: null },
    select: { roles: { select: { role: { select: { key: true } } } } },
  });
  const isStaff = user.roles.some(({ role }) => role.key === "ADMIN" || role.key === "STAFF");
  if (isStaff) {
    if ((deleting && actorId === userId) || (actorId !== userId && !permissions.includes("access.manage"))) {
      throw new HttpError(403, "FORBIDDEN", "Staff accounts require access management permission.");
    }
    return isStaff;
  }
}

const updateUserSchema = z
  .object({
    firstName: z.string().trim().min(1).max(100).optional(),
    lastName: z.string().trim().min(1).max(100).optional(),
    phone: z.string().trim().min(6).max(32).nullable().optional(),
    status: z.nativeEnum(UserStatus).optional(),
  })
  .refine((value) => Object.keys(value).length > 0);

usersRouter.use(authenticate);

usersRouter.get(
  "/",
  requirePermission("customers.read"),
  asyncHandler(async (request, response) => {
    const pagination = parsePagination(request.query);
    const querySchema = z.object({
      q: z.string().trim().max(120).optional(),
      status: z.nativeEnum(UserStatus).optional(),
    });
    const query = querySchema.parse(request.query);
    const where = {
      deletedAt: null,
      ...(!request.auth!.permissions.includes("access.manage")
        ? { roles: { none: { role: { key: { in: ["ADMIN", "STAFF"] } } } } }
        : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.q
        ? {
            OR: [
              { email: { contains: query.q, mode: "insensitive" as const } },
              { firstName: { contains: query.q, mode: "insensitive" as const } },
              { lastName: { contains: query.q, mode: "insensitive" as const } },
            ],
          }
        : {}),
    };
    const [data, total] = await prisma.$transaction([
      prisma.user.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          phone: true,
          status: true,
          createdAt: true,
        },
      }),
      prisma.user.count({ where }),
    ]);
    sendPage(response, data, total, pagination);
  }),
);

usersRouter.get(
  "/:id",
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    if (
      request.auth?.userId !== id &&
      !request.auth?.permissions.includes("customers.read")
    ) {
      throw new HttpError(403, "FORBIDDEN", "You cannot view this account.");
    }
    const user = await prisma.user.findFirstOrThrow({
      where: {
        id, deletedAt: null,
        ...(request.auth?.userId !== id && !request.auth?.permissions.includes("access.manage")
          ? { roles: { none: { role: { key: { in: ["ADMIN", "STAFF"] } } } } }
          : {}),
      },
      select: {
        id: true,
        email: true,
        firstName: true,
        lastName: true,
        phone: true,
        status: true,
        createdAt: true,
        updatedAt: true,
      },
    });
    response.json({ data: user });
  }),
);

usersRouter.patch(
  "/:id",
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const input = updateUserSchema.parse(request.body);
    const isSelf = request.auth?.userId === id;
    if (!isSelf && !request.auth?.permissions.includes("customers.write")) {
      throw new HttpError(403, "FORBIDDEN", "You cannot update this account.");
    }
    if (isSelf && "status" in input) {
      throw new HttpError(
        403,
        "FORBIDDEN",
        "Only administrators can change account status.",
      );
    }
    const user = await prisma.$transaction(
      async (transaction) => {
        const isStaff = await protectStaffAccount(transaction, id, request.auth!.userId, request.auth!.permissions, false);
        if (input.status) {
          await preserveLastActiveAdmin(transaction, id, input.status);
        }
        const updated = await transaction.user.update({
          where: { id },
          data: {
            ...input,
            ...(input.status === UserStatus.DELETED
              ? { deletedAt: new Date() }
              : input.status === UserStatus.ACTIVE
                ? { deletedAt: null }
                : {}),
          },
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            phone: true,
            status: true,
            updatedAt: true,
          },
        });
        if (isStaff && input.status && input.status !== UserStatus.ACTIVE) {
          const now = new Date();
          await transaction.authSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: now } });
          await transaction.passwordResetToken.updateMany({ where: { userId: id, consumedAt: null }, data: { consumedAt: now } });
        }
        return updated;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    response.json({ data: user });
  }),
);

usersRouter.delete(
  "/:id",
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const isSelf = request.auth?.userId === id;
    if (!isSelf && !request.auth?.permissions.includes("customers.write")) {
      throw new HttpError(403, "FORBIDDEN", "You cannot deactivate this account.");
    }
    const user = await prisma.$transaction(
      async (transaction) => {
        const isStaff = await protectStaffAccount(transaction, id, request.auth!.userId, request.auth!.permissions, true);
        await preserveLastActiveAdmin(transaction, id, UserStatus.DELETED);
        const updated = await transaction.user.update({
          where: { id },
          data: { status: UserStatus.DELETED, deletedAt: new Date() },
          select: { id: true, status: true, deletedAt: true },
        });
        if (isStaff) {
          const now = new Date();
          await transaction.authSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: now } });
          await transaction.passwordResetToken.updateMany({ where: { userId: id, consumedAt: null }, data: { consumedAt: now } });
        }
        return updated;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    response.json({ data: user });
  }),
);
