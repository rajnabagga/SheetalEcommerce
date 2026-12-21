import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import bcrypt from "bcryptjs";
import { SignJWT } from "jose";
import { hashOpaqueToken } from "./lib/auth-tokens.js";
import { HttpError } from "./lib/http-error.js";
import { prisma } from "./lib/prisma.js";

test("staff invitations, access controls and session safeguards", async () => {
  const saved = Object.fromEntries(["JWT_SECRET", "LOG_LEVEL", "EMAIL_PROVIDER", "RESEND_API_KEY", "EMAIL_FROM", "STOREFRONT_URL"].map((key) => [key, process.env[key]]));
  Object.assign(process.env, {
    JWT_SECRET: "staff-test-secret-longer-than-thirty-two-characters",
    LOG_LEVEL: "silent", EMAIL_PROVIDER: "resend", RESEND_API_KEY: "test",
    EMAIL_FROM: "sender@example.invalid", STOREFRONT_URL: "http://localhost:3000",
  });
  const actor = "11111111-1111-4111-8111-111111111111";
  const id = "22222222-2222-4222-8222-222222222222";
  const marker = "33333333-3333-4333-8333-333333333333";
  const staffRole = "44444444-4444-4444-8444-444444444444";
  const adminRole = "55555555-5555-4555-8555-555555555555";
  let permissions = ["access.manage"];
  let mailFails = false;
  const emails: { text: string; html: string; attachments: { content_id: string }[] }[] = [];
  let revoked = 0;
  let state: {
    user: null | { id: string; email: string; firstName: string; lastName: string; phone: null; status: string; emailVerifiedAt: Date | null; passwordHash: string | null; deletedAt: null; lockedUntil: null; failedLoginAttempts: number; roles: { role: { id: string; key: string; name: string } }[] };
    tokens: { id: string; userId: string; tokenHash: string; expiresAt: Date; consumedAt: Date | null; createdAt: Date }[];
  } = { user: null, tokens: [] };
  const role = (roleId: string) => roleId === marker ? { id: marker, key: "STAFF", name: "Staff access" } : roleId === staffRole ? { id: staffRole, key: "ORDERS", name: "Orders" } : { id: adminRole, key: "ADMIN", name: "Administrator" };
  const tx = {
    role: {
      upsert: async () => ({ ...role(marker), isSystem: true, _count: { permissions: 0 } }),
      findMany: async ({ where }: { where: { id: { in: string[] } } }) => where.id.in.filter((value) => [staffRole, adminRole, marker].includes(value)).map(role),
      findUniqueOrThrow: async () => role(marker),
      create: async ({ data }: { data: { key: string; name: string } }) => ({ id: staffRole, ...data }),
    },
    permission: { count: async ({ where }: { where: { id: { in: string[] } } }) => where.id.in.filter((value) => value === staffRole).length },
    rolePermission: { createMany: async () => ({ count: 1 }) },
    user: {
      create: async ({ data }: { data: { email: string; firstName: string; lastName: string; roles: { create: { roleId: string }[] } } }) => {
        if (state.user) throw new HttpError(409, "CONFLICT", "Email already exists.");
        state.user = { id, email: data.email, firstName: data.firstName, lastName: data.lastName, phone: null, status: "ACTIVE", emailVerifiedAt: null, passwordHash: null, deletedAt: null, lockedUntil: null, failedLoginAttempts: 0, roles: data.roles.create.map(({ roleId }) => ({ role: role(roleId) })) };
        return { id: state.user.id, email: state.user.email, firstName: state.user.firstName, lastName: state.user.lastName, status: state.user.status, roles: state.user.roles };
      },
      findFirst: async ({ where }: { where: { id: string; passwordHash?: null; emailVerifiedAt?: null; status?: string; AND?: unknown; OR?: unknown } }) => {
        if (!state.user || where.id !== id || (where.passwordHash === null && state.user.passwordHash !== null) || (where.emailVerifiedAt === null && state.user.emailVerifiedAt !== null) || (where.status && state.user.status !== where.status)) return null;
        if (where.AND) { assert.ok(where.OR, "login must retain the lockout predicate"); }
        return state.user;
      },
      findFirstOrThrow: async () => state.user,
      count: async () => 1,
      update: async ({ where, data }: { where: { emailVerifiedAt?: { not: null } }; data: Partial<NonNullable<typeof state.user>> }) => {
        if (!state.user || (where.emailVerifiedAt && !state.user.emailVerifiedAt)) throw new HttpError(404, "NOT_FOUND", "Record not found.");
        Object.assign(state.user, data);
        return state.user;
      },
      updateMany: async ({ where, data }: { where: { passwordHash?: null; emailVerifiedAt: null | { not: null }; status: string; roles?: unknown }; data: Partial<NonNullable<typeof state.user>> }) => {
        if (where.emailVerifiedAt === null) assert.ok(where.roles);
        if (!state.user || (where.passwordHash === null && state.user.passwordHash !== null) || (where.emailVerifiedAt === null && state.user.emailVerifiedAt !== null) || (where.emailVerifiedAt !== null && state.user.emailVerifiedAt === null) || state.user.status !== where.status) return { count: 0 };
        Object.assign(state.user, data);
        return { count: 1 };
      },
    },
    passwordResetToken: {
      count: async () => state.tokens.length,
      create: async ({ data }: { data: { userId: string; tokenHash: string; expiresAt: Date } }) => { state.tokens.push({ ...data, id: `token-${state.tokens.length}`, consumedAt: null, createdAt: new Date() }); },
      updateMany: async ({ where, data }: { where: { id?: string | { not: string }; userId?: string; consumedAt: null; expiresAt?: { gt: Date } }; data: { consumedAt: Date } }) => {
        let count = 0;
        for (const token of state.tokens) {
          if (token.consumedAt !== null || (where.userId && token.userId !== where.userId) || (typeof where.id === "string" && token.id !== where.id) || (typeof where.id === "object" && token.id === where.id.not) || (where.expiresAt && token.expiresAt <= where.expiresAt.gt)) continue;
          token.consumedAt = data.consumedAt; count++;
        }
        return { count };
      },
    },
    userRole: {
      deleteMany: async () => { if (state.user) state.user.roles = []; },
      createMany: async ({ data }: { data: { roleId: string }[] }) => { if (state.user) state.user.roles = data.map(({ roleId }) => ({ role: role(roleId) })); },
    },
    authSession: {
      updateMany: async () => { revoked++; return { count: 1 }; },
      create: async ({ data }: { data: { customerOnly: boolean } }) => { assert.equal(data.customerOnly, false); return { id: actor }; },
    },
    auditLog: { create: async () => ({}) },
  };
  const originals = { auth: prisma.user.findFirst, detail: prisma.user.findFirstOrThrow, login: prisma.user.findUnique, token: prisma.passwordResetToken.findUnique, transaction: prisma.$transaction, fetch: globalThis.fetch };
  Reflect.set(prisma.user, "findFirst", async () => ({ id: actor, email: "actor@example.invalid", roles: [{ role: { key: "ADMIN", permissions: permissions.map((key) => ({ permission: { key } })) } }] }));
  Reflect.set(prisma.user, "findUnique", async () => state.user);
  Reflect.set(prisma.user, "findFirstOrThrow", async ({ where }: { where: { roles?: unknown } }) => {
    if (where.roles) throw new HttpError(404, "NOT_FOUND", "Record not found.");
    return state.user;
  });
  Reflect.set(prisma.passwordResetToken, "findUnique", async ({ where }: { where: { tokenHash: string } }) => state.tokens.find((token) => token.tokenHash === where.tokenHash) ?? null);
  Reflect.set(prisma, "$transaction", async (operation: ((transaction: typeof tx) => Promise<unknown>) | Promise<unknown>[]) => {
    if (Array.isArray(operation)) return Promise.all(operation);
    const snapshot = structuredClone(state);
    try { return await operation(tx); } catch (error) { state = snapshot; throw error; }
  });
  globalThis.fetch = async (input, init) => {
    if (input === "https://api.resend.com/emails") {
      emails.push(JSON.parse(String(init?.body)) as (typeof emails)[number]);
      return Response.json({}, { status: mailFails ? 503 : 200 });
    }
    return originals.fetch(input, init);
  };
  const { app } = await import("./app.js");
  const server = app.listen(0);
  await once(server, "listening");
  const root = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  const jwt = await new SignJWT({ sid: actor }).setProtectedHeader({ alg: "HS256" }).setSubject(actor).setIssuer("sheetal-api").setAudience("sheetal-client").setIssuedAt().setExpirationTime("5m").sign(new TextEncoder().encode(process.env.JWT_SECRET));
  const headers = { origin: "http://localhost:3001", cookie: `sheetal_access=${jwt}; sheetal_csrf=test`, "x-csrf-token": "test", "content-type": "application/json" };
  const request = (path: string, method = "GET", body?: unknown) => fetch(`${root}${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  try {
    permissions = ["customers.write"];
    assert.equal((await request("/staff/me")).status, 403);
    permissions = ["access.manage"];
    assert.equal((await request(`/staff/${actor}/roles`, "PUT", { roleIds: [] })).status, 403);
    assert.equal((await request(`/staff/${actor}`, "PATCH", { status: "SUSPENDED" })).status, 403);
    assert.equal((await request(`/users/${actor}/roles`, "PUT", { roleIds: [] })).status, 403);
    assert.equal((await request(`/roles/${marker}/permissions`, "PUT", { permissionIds: [staffRole] })).status, 409);
    assert.equal((await request("/staff/roles", "POST", { key: "ORDERS", name: "Orders", permissionIds: [adminRole] })).status, 400);
    assert.equal((await request("/staff/roles", "POST", { key: "ORDERS", name: "Orders", permissionIds: [staffRole] })).status, 201);
    const create = { email: "STAFF@example.invalid", firstName: "Staff", lastName: "Member", roleIds: [staffRole] };
    const created = await request("/staff", "POST", create);
    assert.equal(created.status, 201);
    const data = (await created.json() as { data: Record<string, unknown> }).data;
    assert.equal(data.email, "staff@example.invalid");
    assert.equal("passwordHash" in data, false);
    assert.equal((await request("/staff", "POST", create)).status, 409);
    assert.equal((await request("/auth/register", "POST", { ...create, password: "A-strong-password1" })).status, 202);
    assert.equal((await request("/auth/email/verification/resend", "POST", { email: create.email })).status, 202);
    assert.equal(emails.length, 1, "customer verification must not replace staff invitation");
    permissions = ["customers.read", "customers.write"];
    assert.equal((await request(`/users/${id}`)).status, 404);
    assert.equal((await request(`/users/${id}`, "PATCH", { firstName: "Changed" })).status, 403);
    permissions = ["access.manage"];
    assert.match(emails[0].html, /src="cid:sheetal-newsletter-logo"/);
    assert.match(emails[0].html, />Accept staff invitation<\/a>/);
    assert.equal(emails[0].attachments[0].content_id, "sheetal-newsletter-logo");
    const firstToken = new URL(emails[0].text.match(/https?:\/\/\S+/)![0]).hash.slice("#token=".length);
    assert.equal(state.tokens[0].tokenHash, hashOpaqueToken(firstToken));
    const reset = await request("/auth/password/reset", "POST", { token: firstToken, password: "A-strong-password1" });
    assert.equal(reset.status, 400);
    assert.equal(state.tokens[0].consumedAt, null);
    mailFails = true;
    const failed = await request(`/staff/${id}/invitation`, "POST", {});
    assert.equal(failed.status, 502);
    assert.equal((await failed.json() as { error: { code: string } }).error.code, "INVITATION_DELIVERY_UNKNOWN");
    assert.notEqual(state.tokens[0].consumedAt, null);
    mailFails = false;
    assert.equal((await request(`/staff/${id}/invitation`, "POST", {})).status, 200);
    const latestToken = new URL(emails[2].text.match(/https?:\/\/\S+/)![0]).hash.slice("#token=".length);
    assert.equal((await request("/auth/staff/accept-invitation", "POST", { token: firstToken, password: "A-strong-password1" })).status, 400);
    const accepted = await request("/auth/staff/accept-invitation", "POST", { token: latestToken, password: "A-strong-password1" });
    assert.equal(accepted.status, 200);
    assert.ok(state.user?.emailVerifiedAt);
    assert.ok(await bcrypt.compare("A-strong-password1", state.user!.passwordHash!));
    assert.equal((await request("/auth/staff/accept-invitation", "POST", { token: latestToken, password: "A-strong-password1" })).status, 400);
    assert.equal((await request("/auth/admin/login", "POST", { email: create.email, password: "A-strong-password1" })).status, 200);
    assert.equal((await request("/auth/login", "POST", { email: create.email, password: "A-strong-password1" })).status, 401);
    state.user!.roles.push({ role: { id: "66666666-6666-4666-8666-666666666666", key: "CUSTOMER", name: "Customer" } });
    assert.equal((await request("/auth/admin/login", "POST", { email: create.email, password: "A-strong-password1" })).status, 401);
    state.user!.roles.pop();
    assert.equal((await request(`/staff/${id}`, "PATCH", { status: "SUSPENDED" })).status, 200);
    assert.equal((await request(`/staff/${id}`, "PATCH", { status: "ACTIVE" })).status, 200);
    assert.equal((await request(`/staff/${id}/roles`, "PUT", { roleIds: [adminRole] })).status, 200);
    assert.ok(revoked > 0);
    assert.equal((await request(`/staff/${id}`, "PATCH", { status: "SUSPENDED" })).status, 409);
    assert.equal((await request(`/staff/${id}/roles`, "PUT", { roleIds: [] })).status, 409);
  } finally {
    server.close(); server.closeAllConnections();
    Reflect.set(prisma.user, "findFirst", originals.auth); Reflect.set(prisma.user, "findFirstOrThrow", originals.detail); Reflect.set(prisma.user, "findUnique", originals.login);
    Reflect.set(prisma.passwordResetToken, "findUnique", originals.token); Reflect.set(prisma, "$transaction", originals.transaction);
    globalThis.fetch = originals.fetch;
    for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});
