import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { SignJWT } from "jose";
import { prisma } from "./lib/prisma.js";
import { authRateLimit } from "./middleware/rate-limit.js";

type Attempt = {
  stateHash: string;
  browserHash: string;
  provider: string;
  verifier: string;
  nonce: string;
  purpose: string;
  returnTo: string;
  userId: string | null;
  sessionId: string | null;
  expiresAt: Date;
  consumedAt: Date | null;
};

test("social login and explicit account linking use one-time browser-bound state", async () => {
  process.env.LOG_LEVEL = "silent";
  process.env.JWT_SECRET = "social-auth-integration-test-secret-123456";
  process.env.FACEBOOK_CLIENT_ID = "test-facebook-app";
  process.env.FACEBOOK_CLIENT_SECRET = "test-facebook-secret";
  process.env.API_PUBLIC_URL = "http://localhost:4000";
  process.env.STOREFRONT_URL = "http://localhost:3000";
  const { app } = await import("./app.js");
  const server = app.listen(0);
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  const originalFetch = globalThis.fetch;
  const originals = {
    transaction: prisma.$transaction,
    createAttempt: prisma.socialAuthAttempt.create,
    deleteAttempts: prisma.socialAuthAttempt.deleteMany,
    findAttempt: prisma.socialAuthAttempt.findFirst,
    consumeAttempt: prisma.socialAuthAttempt.updateMany,
    user: prisma.user.findFirst,
  };
  const userId = "00000000-0000-4000-8000-000000000001";
  const sessionId = "00000000-0000-4000-8000-000000000002";
  const customer = {
    id: userId,
    email: null,
    firstName: "Test",
    lastName: null,
    status: "ACTIVE",
    deletedAt: null,
    lockedUntil: null,
    emailVerifiedAt: null,
    mobileIdentity: null,
    socialIdentities: [{ id: "identity" }],
    roles: [{ role: { key: "CUSTOMER" } }],
  };
  const attempts = new Map<string, Attempt>();
  const identities = new Map<string, typeof customer>();
  let newUsers = 0;
  let emailExists = false;
  let facebookId = "facebook-user";
  let providerCalls = 0;
  let currentRole = "CUSTOMER";
  type AttemptWhere = {
    stateHash: string;
    browserHash: string;
    provider: string;
    expiresAt: { gt: Date };
  };
  function matching(where: AttemptWhere) {
    const attempt = attempts.get(where.stateHash);
    if (!attempt || attempt.browserHash !== where.browserHash ||
        attempt.provider !== where.provider || attempt.consumedAt ||
        attempt.expiresAt <= where.expiresAt.gt) return null;
    return attempt;
  }
  Reflect.set(prisma.socialAuthAttempt, "create", async ({ data }: { data: Attempt }) => {
    const attempt = { ...data, consumedAt: null };
    attempts.set(data.stateHash, attempt);
    return attempt;
  });
  Reflect.set(prisma.socialAuthAttempt, "deleteMany", async () => ({ count: 0 }));
  Reflect.set(prisma.socialAuthAttempt, "findFirst", async ({ where }: { where: AttemptWhere }) => matching(where));
  Reflect.set(prisma.socialAuthAttempt, "updateMany", async ({ where }: { where: AttemptWhere }) => {
    const attempt = matching(where);
    if (!attempt) return { count: 0 };
    attempt.consumedAt = new Date();
    return { count: 1 };
  });
  Reflect.set(prisma.user, "findFirst", async ({ where }: {
    where: { authSessions: { some: { OR: unknown } } };
  }) => {
    assert.deepEqual(where.authSessions.some.OR, [
      { customerOnly: false },
      {
        customerOnly: true,
        user: { roles: {
          some: { role: { key: "CUSTOMER" } },
          every: { role: { key: "CUSTOMER" } },
        } },
      },
    ]);
    return {
      id: userId,
      email: "existing@example.invalid",
      roles: [{ role: { key: currentRole, permissions: [] } }],
    };
  });
  const transaction = {
    socialIdentity: {
      findUnique: async ({ where }: { where: { provider_providerUserId: { providerUserId: string } } }) => {
        const user = identities.get(where.provider_providerUserId.providerUserId);
        return user ? { user } : null;
      },
      create: async ({ data }: { data: { providerUserId: string; userId: string } }) => {
        assert.equal(data.userId, userId);
        identities.set(data.providerUserId, customer);
        return data;
      },
    },
    user: {
      findUnique: async () => emailExists ? { id: userId } : null,
      create: async ({ data }: { data: { email?: string; socialIdentities: { create: { providerUserId: string } } } }) => {
        assert.equal(data.email, undefined);
        newUsers++;
        identities.set(data.socialIdentities.create.providerUserId, customer);
        return customer;
      },
    },
    role: { upsert: async () => ({ id: "customer-role" }) },
    authSession: {
      create: async ({ data }: { data: { customerOnly: boolean } }) => {
        assert.equal(data.customerOnly, true);
        return { id: sessionId };
      },
      findFirst: async () => ({ userId, user: customer }),
      findUnique: async () => ({
        id: sessionId, userId, familyId: "family", revokedAt: null,
        customerOnly: true,
        expiresAt: new Date(Date.now() + 60_000), user: customer,
      }),
      updateMany: async () => ({ count: 1 }),
      update: async () => ({}),
    },
    auditLog: { create: async () => ({}) },
  };
  Reflect.set(prisma, "$transaction", async (callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction));
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname !== "graph.facebook.com") return originalFetch(input, init);
    providerCalls++;
    if (url.pathname.endsWith("/oauth/access_token")) return Response.json({ access_token: "mock-token", token_type: "bearer" });
    if (url.pathname.endsWith("/debug_token")) {
      return Response.json({ data: { app_id: "test-facebook-app", user_id: facebookId, type: "USER", is_valid: true } });
    }
    if (url.pathname.endsWith("/me")) return Response.json({ id: facebookId, email: "existing@example.invalid" });
    throw new Error("Unexpected provider call.");
  };
  const start = (path: string, cookie?: string) => fetch(`${base}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(cookie ? { origin: "http://localhost:3000", cookie, "x-csrf-token": "csrf" } : {}),
    },
    body: JSON.stringify({ returnTo: "checkout" }),
  });
  const callback = async (response: Response, cookieOverride?: string) => {
    assert.equal(response.status, 200);
    const body = await response.json() as { data: { url: string } };
    const state = new URL(body.data.url).searchParams.get("state");
    const cookie = cookieOverride ?? response.headers.getSetCookie().find((value) => value.startsWith("sheetal_social="))?.split(";")[0];
    assert.ok(state);
    assert.ok(cookie);
    return fetch(`${base}/auth/social/facebook/callback?state=${state}&code=mock-code`, {
      headers: { cookie },
      redirect: "manual",
    });
  };
  try {
    const token = await new SignJWT({ sid: sessionId }).setProtectedHeader({ alg: "HS256" })
      .setSubject(userId).setIssuer("sheetal-api").setAudience("sheetal-client")
      .setIssuedAt().setExpirationTime("5m").sign(new TextEncoder().encode(process.env.JWT_SECRET));
    const accountCookies = `sheetal_access=${token}; sheetal_csrf=csrf`;
    assert.equal((await start("/auth/social/facebook/link/start")).status, 401);
    const started = await start("/auth/social/facebook/start");
    const data = await started.clone().json() as { data: { url: string } };
    const state = new URL(data.data.url).searchParams.get("state");
    const cookie = started.headers.getSetCookie()[0]?.split(";")[0];
    assert.ok(state && cookie);
    const bad = await fetch(`${base}/auth/social/facebook/callback?state=${state}&code=mock-code`, {
      headers: { cookie: `sheetal_social=${"x".repeat(43)}` }, redirect: "manual",
    });
    assert.match(bad.headers.get("location") ?? "", /social=failed/);
    assert.equal(providerCalls, 0);
    const completed = await callback(started);
    assert.match(completed.headers.get("location") ?? "", /\/checkout$/);
    assert.equal(newUsers, 1);
    const replay = await fetch(`${base}/auth/social/facebook/callback?state=${state}&code=mock-code`, {
      headers: { cookie }, redirect: "manual",
    });
    assert.match(replay.headers.get("location") ?? "", /social=failed/);
    assert.equal(newUsers, 1);
    const socialCookies = completed.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ")
      .replace(/sheetal_csrf=[^;]+/, "sheetal_csrf=csrf");
    const refresh = await fetch(`${base}/auth/refresh`, {
      method: "POST",
      headers: { origin: "http://localhost:3000", cookie: socialCookies, "x-csrf-token": "csrf" },
    });
    assert.equal(refresh.status, 200);
    await authRateLimit.resetKey("127.0.0.1");
    emailExists = true;
    facebookId = "existing-email-unlinked";
    const conflict = await callback(await start("/auth/social/facebook/start"));
    assert.match(conflict.headers.get("location") ?? "", /social=account_exists/);
    assert.equal(newUsers, 1);
    const linked = await callback(await start("/auth/social/facebook/link/start", accountCookies));
    assert.match(linked.headers.get("location") ?? "", /\/account\?social=linked/);
    assert.equal(identities.has(facebookId), true);
    const login = await callback(await start("/auth/social/facebook/start"));
    assert.match(login.headers.get("location") ?? "", /\/checkout$/);
    assert.equal(newUsers, 1);
    Reflect.set(customer, "emailVerifiedAt", new Date());
    customer.roles = [{ role: { key: "ADMIN" } }];
    const adminLogin = await callback(await start("/auth/social/facebook/start"));
    assert.match(adminLogin.headers.get("location") ?? "", /social=failed/);
    assert.equal(adminLogin.headers.getSetCookie().some((value) => value.startsWith("sheetal_access=")), false);
    const adminRefresh = await fetch(`${base}/auth/refresh`, {
      method: "POST",
      headers: { origin: "http://localhost:3000", cookie: socialCookies, "x-csrf-token": "csrf" },
    });
    assert.equal(adminRefresh.status, 401);
    Reflect.set(customer, "emailVerifiedAt", null);
    customer.roles = [{ role: { key: "CUSTOMER" } }];
    await authRateLimit.resetKey("127.0.0.1");
    const expired = await start("/auth/social/facebook/start");
    const expiredState = new URL((await expired.clone().json() as { data: { url: string } }).data.url).searchParams.get("state");
    assert.ok(expiredState);
    const expiredAttempt = [...attempts.values()].find((attempt) => attempt.consumedAt === null);
    assert.ok(expiredAttempt);
    expiredAttempt.expiresAt = new Date(Date.now() - 1);
    const expiredResult = await callback(expired);
    assert.match(expiredResult.headers.get("location") ?? "", /social=failed/);
    currentRole = "ADMIN";
    assert.equal((await start("/auth/social/facebook/link/start", accountCookies)).status, 403);
  } finally {
    globalThis.fetch = originalFetch;
    Reflect.set(prisma, "$transaction", originals.transaction);
    Reflect.set(prisma.socialAuthAttempt, "create", originals.createAttempt);
    Reflect.set(prisma.socialAuthAttempt, "deleteMany", originals.deleteAttempts);
    Reflect.set(prisma.socialAuthAttempt, "findFirst", originals.findAttempt);
    Reflect.set(prisma.socialAuthAttempt, "updateMany", originals.consumeAttempt);
    Reflect.set(prisma.user, "findFirst", originals.user);
    server.close();
    server.closeAllConnections();
  }
});
