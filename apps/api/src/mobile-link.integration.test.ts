import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { SignJWT } from "jose";
import { prisma } from "./lib/prisma.js";

test("linking a mobile number requires the same authenticated customer to verify it", async () => {
  process.env.LOG_LEVEL = "silent";
  process.env.JWT_SECRET = "mobile-link-integration-test-secret-123456";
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
  const userId = "00000000-0000-4000-8000-000000000001";
  const otherId = "00000000-0000-4000-8000-000000000002";
  const sessionId = "00000000-0000-4000-8000-000000000003";
  let currentUser = userId;
  let challenge: { phone: string; tokenHash: string; purpose: string; userId: string; consumedAt: Date | null } | undefined;
  let linked: { phone: string; userId: string } | undefined;
  let updatedPhone: string | undefined;
  async function updateChallenge({
    where,
    data,
  }: {
    where: { tokenHash: string; userId: string; purpose: string };
    data: { consumedAt?: Date };
  }) {
    if (!challenge || challenge.tokenHash !== where.tokenHash ||
        challenge.userId !== where.userId || challenge.purpose !== where.purpose ||
        challenge.consumedAt) return { count: 0 };
    if (data.consumedAt) challenge.consumedAt = data.consumedAt;
    return { count: 1 };
  }
  const transaction = {
    mobileOtpChallenge: {
      findUnique: async () => null,
      upsert: async ({ create }: { create: NonNullable<typeof challenge> }) => {
        challenge = create;
      },
      updateMany: updateChallenge,
    },
    mobileIdentity: { create: async ({ data }: { data: NonNullable<typeof linked> }) => { linked = data; } },
    user: { update: async ({ data }: { data: { phone: string } }) => { updatedPhone = data.phone; } },
    auditLog: { create: async () => ({}) },
  };
  Reflect.set(prisma, "$transaction", async (callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction));
  Reflect.set(prisma.mobileOtpChallenge, "updateMany", updateChallenge);
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: currentUser,
    email: "existing@example.invalid",
    roles: [{ role: { key: "CUSTOMER", permissions: [] } }],
  }));
  globalThis.fetch = async (input, init) => {
    if (new URL(String(input)).hostname === "control.msg91.com") {
      return Response.json({ type: "success" });
    }
    return originalFetch(input, init);
  };
  try {
    const token = await new SignJWT({ sid: sessionId })
      .setProtectedHeader({ alg: "HS256" }).setSubject(userId)
      .setIssuer("sheetal-api").setAudience("sheetal-client")
      .setIssuedAt().setExpirationTime("5m")
      .sign(new TextEncoder().encode(process.env.JWT_SECRET));
    const post = (path: string, body: unknown) =>
      fetch(`${baseUrl}${path}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3000",
          cookie: `sheetal_access=${token}; sheetal_csrf=test-csrf`,
          "x-csrf-token": "test-csrf",
        },
        body: JSON.stringify(body),
      });
    const start = await post("/auth/mobile/link/start", { mobile: "9876543210" });
    assert.equal(start.status, 200);
    const started = (await start.json()) as { data: { challenge: string } };
    const body = { mobile: "9876543210", challenge: started.data.challenge, code: "123456" };
    currentUser = otherId;
    assert.equal((await post("/auth/mobile/link/verify", body)).status, 400);
    currentUser = userId;
    assert.equal((await post("/auth/mobile/link/verify", body)).status, 200);
    assert.deepEqual(linked, { phone: "+919876543210", userId });
    assert.equal(updatedPhone, "+919876543210");
    assert.equal((await post("/auth/mobile/link/verify", body)).status, 400);
  } finally {
    globalThis.fetch = originalFetch;
    Reflect.set(prisma, "$transaction", originalTransaction);
    Reflect.set(prisma.mobileOtpChallenge, "updateMany", originalAttempt);
    Reflect.set(prisma.user, "findFirst", originalFindUser);
    server.close();
    server.closeAllConnections();
  }
});
