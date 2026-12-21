import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { SignJWT } from "jose";
import { prisma } from "./lib/prisma.js";

test("role management enforces system and self-access protections and audits changes", async () => {
  const saved = { secret: process.env.JWT_SECRET, log: process.env.LOG_LEVEL };
  process.env.JWT_SECRET = "roles-test-secret-longer-than-thirty-two-characters";
  process.env.LOG_LEVEL = "silent";
  const actor = "11111111-1111-4111-8111-111111111111";
  const roleId = "22222222-2222-4222-8222-222222222222";
  const accessId = "33333333-3333-4333-8333-333333333333";
  const ordersId = "44444444-4444-4444-8444-444444444444";
  const missingId = "55555555-5555-4555-8555-555555555555";
  const permission = (id: string) => ({ id, key: id === accessId ? "access.manage" : "orders.read", description: null });
  let canManage = true;
  let assignedToActor = true;
  let otherAccess = false;
  let role = {
    id: roleId, key: "ORDERS", name: "Orders", description: null as string | null, isSystem: false,
    permissions: [{ permissionId: accessId, permission: permission(accessId) }, { permissionId: ordersId, permission: permission(ordersId) }],
    _count: { users: 1 },
  };
  const audit: { action: string; before?: unknown; after?: unknown }[] = [];
  const tx = {
    role: {
      findUniqueOrThrow: async () => structuredClone(role),
      update: async ({ data }: { data: Partial<typeof role> }) => { role = { ...role, ...data }; return role; },
      delete: async () => role,
    },
    permission: {
      count: async ({ where }: { where: { id: { in: string[] } } }) => where.id.in.filter((id) => [accessId, ordersId].includes(id)).length,
      findUnique: async () => ({ id: accessId }),
    },
    userRole: {
      findUnique: async () => assignedToActor ? { userId: actor } : null,
      findFirst: async () => otherAccess ? { userId: actor } : null,
    },
    rolePermission: {
      deleteMany: async () => { role.permissions = []; },
      createMany: async ({ data }: { data: { permissionId: string }[] }) => {
        role.permissions = data.map(({ permissionId }) => ({ permissionId, permission: permission(permissionId) }));
      },
    },
    auditLog: { create: async ({ data }: { data: { action: string; before?: unknown; after?: unknown } }) => { audit.push(data); } },
  };
  const original = {
    user: prisma.user.findFirst, roles: prisma.role.findMany, permissions: prisma.permission.findMany, transaction: prisma.$transaction,
  };
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: actor, email: "actor@example.invalid",
    roles: [{ role: { key: "TEST", permissions: canManage ? [{ permission: { key: "access.manage" } }] : [] } }],
  }));
  Reflect.set(prisma.role, "findMany", async () => [role]);
  Reflect.set(prisma.permission, "findMany", async () => [permission(accessId), permission(ordersId)]);
  Reflect.set(prisma, "$transaction", async (operation: (value: typeof tx) => Promise<unknown>) => {
    const snapshot = structuredClone(role);
    try { return await operation(tx); } catch (error) { role = snapshot; throw error; }
  });
  const { app } = await import("./app.js");
  const server = app.listen(0);
  await once(server, "listening");
  const root = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  const jwt = await new SignJWT({ sid: actor }).setProtectedHeader({ alg: "HS256" }).setSubject(actor)
    .setIssuer("sheetal-api").setAudience("sheetal-client").setIssuedAt().setExpirationTime("5m")
    .sign(new TextEncoder().encode(process.env.JWT_SECRET));
  const headers = { origin: "http://localhost:3001", cookie: `sheetal_access=${jwt}; sheetal_csrf=test`, "x-csrf-token": "test", "content-type": "application/json" };
  const request = (path: string, method = "GET", body?: unknown) => fetch(`${root}${path}`, {
    method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const permissions = (ids: string[]) => request(`/roles/${roleId}/permissions`, "PUT", { permissionIds: ids });
  try {
    assert.equal((await fetch(`${root}/roles`)).status, 401);
    canManage = false;
    assert.equal((await request("/roles")).status, 403);
    assert.equal((await permissions([ordersId])).status, 403);
    canManage = true;
    assert.equal((await request("/roles")).status, 200);
    assert.equal((await request("/permissions")).status, 200);
    assert.equal((await request("/roles", "POST", { key: "CUSTOMER", name: "Customer" })).status, 409);
    assert.equal((await request(`/roles/${roleId}`, "PATCH", { key: "STAFF" })).status, 409);
    assert.equal((await permissions([missingId])).status, 400);
    assert.equal((await permissions([ordersId])).status, 409);
    assert.equal(role.permissions.length, 2);
    otherAccess = true;
    assert.equal((await permissions([ordersId])).status, 200);
    assert.deepEqual(role.permissions.map((item) => item.permissionId), [ordersId]);
    assert.equal(audit.at(-1)?.action, "role.permissions.replace");
    assert.deepEqual(audit.at(-1)?.before, [accessId, ordersId]);
    assert.deepEqual(audit.at(-1)?.after, [ordersId]);
    assert.equal((await request(`/roles/${roleId}`, "PATCH", { name: "Order staff", description: "Order support" })).status, 200);
    assert.equal(role.name, "Order staff");
    assert.equal(audit.at(-1)?.action, "role.update");
    assert.equal((await request(`/roles/${roleId}`, "DELETE")).status, 409);
    role._count.users = 0;
    assert.equal((await request(`/roles/${roleId}`, "DELETE")).status, 204);
    assert.equal(audit.at(-1)?.action, "role.delete");
    role = { ...role, key: "CUSTOMER", isSystem: true, permissions: [] };
    assert.equal((await permissions([ordersId])).status, 409);
    role.permissions = [{ permissionId: ordersId, permission: permission(ordersId) }];
    assert.equal((await permissions([])).status, 200);
    assert.equal((await request(`/roles/${roleId}`, "DELETE")).status, 409);
    assert.equal((await request(`/roles/${roleId}`, "PATCH", { key: "OTHER" })).status, 409);
    role = { ...role, key: "STAFF", permissions: [] };
    assert.equal((await permissions([ordersId])).status, 409);
    role = { ...role, key: "ADMIN", permissions: [{ permissionId: accessId, permission: permission(accessId) }] };
    assert.equal((await permissions([ordersId])).status, 409);
    assignedToActor = false; otherAccess = false;
    role = { ...role, key: "OTHER", isSystem: false };
    assert.equal((await permissions([ordersId])).status, 200);
  } finally {
    server.close(); server.closeAllConnections();
    Reflect.set(prisma.user, "findFirst", original.user);
    Reflect.set(prisma.role, "findMany", original.roles);
    Reflect.set(prisma.permission, "findMany", original.permissions);
    Reflect.set(prisma, "$transaction", original.transaction);
    if (saved.secret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = saved.secret;
    if (saved.log === undefined) delete process.env.LOG_LEVEL; else process.env.LOG_LEVEL = saved.log;
  }
});
