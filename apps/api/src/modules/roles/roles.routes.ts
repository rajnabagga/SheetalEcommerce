import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { routeId } from "../../lib/ids.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";

export const rolesRouter = Router();
export const permissionsRouter = Router();
export const roleAssignmentsRouter = Router();

const roleSchema = z.object({
  key: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[A-Z][A-Z0-9_]*$/),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).nullable().optional(),
});
const reservedRoleKeys = ["ADMIN", "CUSTOMER", "STAFF"];

rolesRouter.use(authenticate, requirePermission("access.manage"));
permissionsRouter.use(authenticate, requirePermission("access.manage"));
roleAssignmentsRouter.use(authenticate, requirePermission("access.manage"));

rolesRouter.get(
  "/",
  asyncHandler(async (_request, response) => {
    const roles = await prisma.role.findMany({
      orderBy: { name: "asc" },
      include: {
        permissions: { include: { permission: true } },
        _count: { select: { users: true } },
      },
    });
    response.json({ data: roles });
  }),
);

rolesRouter.post(
  "/",
  asyncHandler(async (request, response) => {
    const input = roleSchema.parse(request.body);
    if (reservedRoleKeys.includes(input.key)) {
      throw new HttpError(409, "SYSTEM_ROLE_PROTECTED", "That role key is reserved.");
    }
    const role = await prisma.role.create({ data: input });
    response.status(201).json({ data: role });
  }),
);

rolesRouter.patch(
  "/:id",
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const input = roleSchema.partial().parse(request.body);
    if (!Object.keys(input).length) {
      throw new HttpError(
        400,
        "EMPTY_UPDATE",
        "Provide at least one role field to update.",
      );
    }
    const role = await prisma.$transaction(async (transaction) => {
      const currentRole = await transaction.role.findUniqueOrThrow({ where: { id } });
      if (input.key && input.key !== currentRole.key &&
        (currentRole.isSystem || reservedRoleKeys.includes(currentRole.key) || reservedRoleKeys.includes(input.key))) {
        throw new HttpError(409, "SYSTEM_ROLE_PROTECTED", "System and reserved role keys cannot be changed.");
      }
      const updated = await transaction.role.update({ where: { id }, data: input });
      await transaction.auditLog.create({ data: {
        actorUserId: request.auth!.userId, action: "role.update", entityType: "Role", entityId: id,
        requestId: request.header("x-request-id"),
        before: { key: currentRole.key, name: currentRole.name, description: currentRole.description },
        after: { key: updated.key, name: updated.name, description: updated.description },
      } });
      return updated;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    response.json({ data: role });
  }),
);

rolesRouter.put(
  "/:id/permissions",
  asyncHandler(async (request, response) => {
    const roleId = routeId(request);
    const input = z
      .object({ permissionIds: z.array(z.string().uuid()).max(250) })
      .parse(request.body);
    const result = await prisma.$transaction(async (transaction) => {
      const role = await transaction.role.findUniqueOrThrow({
        where: { id: roleId },
        include: { permissions: { select: { permissionId: true, permission: { select: { key: true } } } } },
      });
      const uniquePermissionIds = [...new Set(input.permissionIds)];
      if (role.key === "STAFF" && uniquePermissionIds.length) {
        throw new HttpError(409, "SYSTEM_ROLE_PROTECTED", "The STAFF sign-in role cannot have permissions.");
      }
      const permissionCount = await transaction.permission.count({
        where: { id: { in: uniquePermissionIds } },
      });
      if (permissionCount !== uniquePermissionIds.length) {
        throw new HttpError(
          400,
          "INVALID_PERMISSION",
          "One or more permission IDs do not exist.",
        );
      }
      if (role.key === "CUSTOMER" && uniquePermissionIds.some((id) => !role.permissions.some((item) => item.permissionId === id))) {
        throw new HttpError(409, "SYSTEM_ROLE_PROTECTED", "Permissions cannot be added to the customer sign-in role.");
      }
      if (role.isSystem && role.key === "ADMIN" && input.permissionIds.length === 0) {
        throw new HttpError(
          409,
          "SYSTEM_ROLE_PROTECTED",
          "The administrator role must retain permissions.",
        );
      }
      if (role.key === "ADMIN") {
        const accessPermission = await transaction.permission.findUnique({
          where: { key: "access.manage" },
          select: { id: true },
        });
        if (accessPermission && !input.permissionIds.includes(accessPermission.id)) {
          throw new HttpError(
            409,
            "SYSTEM_ROLE_PROTECTED",
            "The administrator role must retain access.manage permission.",
          );
        }
      }
      const currentAccess = role.permissions.find(({ permission }) => permission.key === "access.manage");
      if (currentAccess && !uniquePermissionIds.includes(currentAccess.permissionId)) {
        const [assigned, otherAccess] = await Promise.all([
          transaction.userRole.findUnique({
            where: { userId_roleId: { userId: request.auth!.userId, roleId } }, select: { userId: true },
          }),
          transaction.userRole.findFirst({
            where: { userId: request.auth!.userId, roleId: { not: roleId }, role: { permissions: { some: { permission: { key: "access.manage" } } } } },
            select: { userId: true },
          }),
        ]);
        if (assigned && !otherAccess) throw new HttpError(409, "SELF_ACCESS_PROTECTED", "You cannot remove your own access management permission.");
      }
      await transaction.rolePermission.deleteMany({ where: { roleId } });
      if (uniquePermissionIds.length) {
        await transaction.rolePermission.createMany({
          data: uniquePermissionIds.map((permissionId) => ({ roleId, permissionId })),
          skipDuplicates: true,
        });
      }
      await transaction.auditLog.create({ data: {
        actorUserId: request.auth!.userId, action: "role.permissions.replace", entityType: "Role", entityId: roleId,
        requestId: request.header("x-request-id"),
        before: role.permissions.map(({ permissionId }) => permissionId), after: uniquePermissionIds,
      } });
      return transaction.role.findUniqueOrThrow({
        where: { id: roleId },
        include: { permissions: { include: { permission: true } } },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    response.json({ data: result });
  }),
);

rolesRouter.delete(
  "/:id",
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    await prisma.$transaction(async (transaction) => {
      const role = await transaction.role.findUniqueOrThrow({ where: { id }, include: { _count: { select: { users: true } } } });
      if (role.isSystem || reservedRoleKeys.includes(role.key)) {
        throw new HttpError(409, "SYSTEM_ROLE_PROTECTED", "System roles cannot be deleted.");
      }
      if (role._count.users > 0) throw new HttpError(409, "ROLE_IN_USE", "Remove this role from all users before deleting it.");
      await transaction.role.delete({ where: { id } });
      await transaction.auditLog.create({ data: {
        actorUserId: request.auth!.userId, action: "role.delete", entityType: "Role", entityId: id,
        requestId: request.header("x-request-id"), before: { key: role.key, name: role.name },
      } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    response.status(204).end();
  }),
);

permissionsRouter.get(
  "/",
  asyncHandler(async (_request, response) => {
    const permissions = await prisma.permission.findMany({ orderBy: { key: "asc" } });
    response.json({ data: permissions });
  }),
);

permissionsRouter.post(
  "/",
  asyncHandler(async (request, response) => {
    const input = z
      .object({
        key: z
          .string()
          .trim()
          .min(3)
          .max(120)
          .regex(/^[a-z][a-z0-9_.-]*$/),
        description: z.string().trim().max(500).nullable().optional(),
      })
      .parse(request.body);
    const permission = await prisma.permission.create({ data: input });
    response.status(201).json({ data: permission });
  }),
);

roleAssignmentsRouter.put(
  "/:userId/roles",
  asyncHandler(async (request, response) => {
    const userId = routeId(request, "userId");
    if (userId === request.auth!.userId) {
      throw new HttpError(403, "SELF_ROLES_PROTECTED", "You cannot change your own roles.");
    }
    const input = z
      .object({ roleIds: z.array(z.string().uuid()).max(100) })
      .parse(request.body);
    const result = await prisma.$transaction(
      async (transaction) => {
        const [user, roles] = await Promise.all([
          transaction.user.findFirstOrThrow({
            where: { id: userId, deletedAt: null },
            include: { roles: { include: { role: true } } },
          }),
          transaction.role.findMany({ where: { id: { in: input.roleIds } } }),
        ]);
        if (roles.length !== new Set(input.roleIds).size) {
          throw new HttpError(
            400,
            "INVALID_ROLE",
            "One or more role IDs do not exist.",
          );
        }
        const hadAdmin = user.roles.some(({ role }) => role.key === "ADMIN");
        const keepsAdmin = roles.some((role) => role.key === "ADMIN");
        if (roles.some((role) => role.key === "STAFF") && roles.some((role) => role.key === "CUSTOMER")) {
          throw new HttpError(400, "INVALID_ROLE", "Staff and customer roles cannot be combined.");
        }
        if (hadAdmin && !keepsAdmin) {
          const adminCount = await transaction.userRole.count({
            where: {
              role: { key: "ADMIN" },
              user: { status: "ACTIVE", deletedAt: null },
            },
          });
          if (adminCount <= 1) {
            throw new HttpError(
              409,
              "LAST_ADMIN_PROTECTED",
              "The last active administrator cannot be removed.",
            );
          }
        }
        await transaction.userRole.deleteMany({ where: { userId } });
        if (input.roleIds.length) {
          await transaction.userRole.createMany({
            data: [...new Set(input.roleIds)].map((roleId) => ({ userId, roleId })),
          });
        }
        await transaction.authSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
        await transaction.auditLog.create({
          data: {
            actorUserId: request.auth!.userId,
            action: "user.roles.replace",
            entityType: "User",
            entityId: userId,
            requestId: request.header("x-request-id"),
            before: user.roles.map(({ role }) => role.key),
            after: roles.map((role) => role.key),
          },
        });
        return transaction.userRole.findMany({
          where: { userId },
          include: {
            role: { include: { permissions: { include: { permission: true } } } },
          },
        });
      },
      { isolationLevel: "Serializable" },
    );
    response.json({ data: result });
  }),
);
