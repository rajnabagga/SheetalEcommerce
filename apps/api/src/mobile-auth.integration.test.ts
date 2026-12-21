import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { SignJWT } from "jose";
import { prisma } from "./lib/prisma.js";
import { authRateLimit } from "./middleware/rate-limit.js";

type Challenge = {
  phone: string;
  tokenHash: string;
  purpose: string;
  userId: string | null;
  attempts: number;
  sendCount: number;
  windowStartedAt: Date;
  lastSentAt: Date;
  expiresAt: Date;
  consumedAt: Date | null;
};

test("mobile OTP is rate-limited, one-time, and creates a customer session", async () => {
  process.env.LOG_LEVEL = "silent";
  process.env.JWT_SECRET = "mobile-auth-integration-test-secret-123456";
  process.env.MSG91_AUTH_KEY = "mock-key";
  process.env.MSG91_TEMPLATE_ID = "mock-template";
  const { app } = await import("./app.js");
  const server = app.listen(0);
  await once(server, "listening");
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  const originalFetch = globalThis.fetch;
  const originalTransaction = prisma.$transaction;
  const originalAttempt = prisma.mobileOtpChallenge.updateMany;
  const originalFindUser = prisma.user.findFirst;
  const originalMe = prisma.user.findUniqueOrThrow;
  const userId = "00000000-0000-4000-8000-000000000001";
  const sessionId = "00000000-0000-4000-8000-000000000002";
  let challenge: Challenge | undefined;
  let createdUser = false;
  let role = "CUSTOMER";
  const user = {
    id: userId,
    email: null,
    firstName: null,
    lastName: null,
    phone: "+919876543210",
    status: "ACTIVE",
    emailVerifiedAt: null,
    deletedAt: null,
    mobileIdentity: { id: "verified" },
    roles: [{ role: { key: "CUSTOMER" } }],
  };
  type UpdateInput = {
    where: {
      phone: string;
      tokenHash: string;
      purpose: string;
      userId: string | null;
      consumedAt: null;
      expiresAt: { gt: Date };
      attempts?: { lt: number };
    };
    data: { attempts?: { increment: number }; consumedAt?: Date };
  };
  async function updateChallenge({ where, data }: UpdateInput) {
    if (
      !challenge ||
      challenge.phone !== where.phone ||
      challenge.tokenHash !== where.tokenHash ||
      challenge.purpose !== where.purpose ||
      challenge.userId !== where.userId ||
      challenge.consumedAt !== null ||
      challenge.expiresAt <= where.expiresAt.gt ||
      (where.attempts && challenge.attempts >= where.attempts.lt)
    ) return { count: 0 };
    if (data.attempts) challenge.attempts += data.attempts.increment;
    if (data.consumedAt) challenge.consumedAt = data.consumedAt;
    return { count: 1 };
  }
  const transaction = {
    mobileOtpChallenge: {
      findUnique: async () => challenge ?? null,
      upsert: async ({ create }: { create: Challenge }) => {
        challenge = create;
        return challenge;
      },
      updateMany: updateChallenge,
    },
    mobileIdentity: { findUnique: async () => null },
    role: { upsert: async () => ({ id: "customer-role" }) },
    user: {
      create: async ({ data }: { data: { email?: string; phone: string } }) => {
        assert.equal(data.email, undefined);
        assert.equal(data.phone, "+919876543210");
        createdUser = true;
        return user;
      },
    },
    authSession: {
      create: async () => ({ id: sessionId }),
      findUnique: async () => ({
        id: sessionId,
        userId,
        familyId: "family",
        revokedAt: null,
        expiresAt: new Date(Date.now() + 60_000),
        user,
      }),
      updateMany: async () => ({ count: 1 }),
      update: async () => ({}),
    },
    auditLog: { create: async () => ({}) },
  };
  Reflect.set(prisma, "$transaction", async (callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction));
  Reflect.set(prisma.mobileOtpChallenge, "updateMany", updateChallenge);
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: userId,
    email: null,
    roles: [{ role: { key: role, permissions: [] } }],
  }));
  Reflect.set(prisma.user, "findUniqueOrThrow", async () => user);
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname === "control.msg91.com") {
      return Response.json({
        type: url.pathname.endsWith("/verify") && url.searchParams.get("otp") !== "123456"
          ? "error"
          : "success",
      });
    }
    return originalFetch(input, init);
  };
  const post = (path: string, body: unknown, cookie?: string) =>
    fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(cookie ? { origin: "http://localhost:3000", cookie, "x-csrf-token": "test-csrf" } : {}),
      },
      body: JSON.stringify(body),
    });
  try {
    const start = await post("/auth/mobile/start", { mobile: "9876543210" });
    assert.equal(start.status, 200);
    const started = (await start.json()) as { data: { challenge: string } };
    assert.equal((await post("/auth/mobile/start", { mobile: "9876543210" })).status, 429);
    const body = { mobile: "9876543210", challenge: started.data.challenge };
    assert.equal((await post("/auth/mobile/verify", { ...body, code: "000000" })).status, 400);
    const verified = await post("/auth/mobile/verify", { ...body, code: "123456" });
    assert.equal(verified.status, 200);
    assert.equal(createdUser, true);
    assert.equal((await post("/auth/mobile/verify", { ...body, code: "123456" })).status, 400);
    const cookies = verified.headers.getSetCookie().map((cookie) => cookie.split(";")[0]).join("; ");
    const me = await fetch(`${baseUrl}/auth/me`, { headers: { cookie: cookies } });
    assert.equal(me.status, 200);
    assert.equal(((await me.json()) as { data: { email: null } }).data.email, null);
    const refreshCookies = cookies.replace(/sheetal_csrf=[^;]+/, "sheetal_csrf=test-csrf");
    assert.equal((await post("/auth/refresh", {}, refreshCookies)).status, 200);
    assert.ok(challenge);
    challenge.lastSentAt = new Date(Date.now() - 61_000);
    const second = await post("/auth/mobile/start", { mobile: "9876543210" });
    assert.equal(second.status, 200);
    const secondBody = (await second.json()) as { data: { challenge: string } };
    assert.ok(challenge);
    challenge.expiresAt = new Date(Date.now() - 1);
    assert.equal((await post("/auth/mobile/verify", { mobile: "9876543210", challenge: secondBody.data.challenge, code: "123456" })).status, 400);
    role = "ADMIN";
    const token = await new SignJWT({ sid: sessionId })
      .setProtectedHeader({ alg: "HS256" }).setSubject(userId)
      .setIssuer("sheetal-api").setAudience("sheetal-client")
      .setIssuedAt().setExpirationTime("5m")
      .sign(new TextEncoder().encode(process.env.JWT_SECRET));
    assert.equal((await post("/auth/mobile/link/start", { mobile: "9876543210" }, `sheetal_access=${token}; sheetal_csrf=test-csrf`)).status, 403);
    await authRateLimit.resetKey("127.0.0.1");
    challenge.lastSentAt = new Date(Date.now() - 61_000);
    challenge.sendCount = 3;
    assert.equal((await post("/auth/mobile/start", { mobile: "9876543210" })).status, 429);
    challenge.sendCount = 1;
    const limitedStart = await post("/auth/mobile/start", { mobile: "9876543210" });
    assert.equal(limitedStart.status, 200);
    const limited = (await limitedStart.json()) as { data: { challenge: string } };
    const limitedBody = { mobile: "9876543210", challenge: limited.data.challenge };
    for (let attempt = 0; attempt < 5; attempt++) {
      assert.equal((await post("/auth/mobile/verify", { ...limitedBody, code: "000000" })).status, 400);
    }
    assert.equal((await post("/auth/mobile/verify", { ...limitedBody, code: "123456" })).status, 400);
  } finally {
    globalThis.fetch = originalFetch;
    Reflect.set(prisma, "$transaction", originalTransaction);
    Reflect.set(prisma.mobileOtpChallenge, "updateMany", originalAttempt);
    Reflect.set(prisma.user, "findFirst", originalFindUser);
    Reflect.set(prisma.user, "findUniqueOrThrow", originalMe);
    server.close();
    server.closeAllConnections();
  }
});
