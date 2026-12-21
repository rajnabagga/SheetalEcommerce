import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { SignJWT } from "jose";
import { prisma } from "./lib/prisma.js";

test("cart snapshots check account and consent; reminder settings require permissions", async () => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = "cart-reminder-isolated-test-secret-longer-than-thirty-two";
  const originals = {
    user: prisma.user.findFirst,
    subscription: prisma.newsletterSubscription.findUnique,
    setting: prisma.storeSetting.findUnique,
    upsert: prisma.storeSetting.upsert,
    deliveries: prisma.abandonedCartDelivery.groupBy,
    transaction: prisma.$transaction,
  };
  const id = "00000000-0000-4000-8000-000000000001";
  const variant = "00000000-0000-4000-8000-000000000002";
  let permissions: string[] = [];
  let subscribed = true;
  let writes = 0;
  let value: { enabled: boolean; delayHours: number[] } | null = null;
  Reflect.set(prisma.user, "findFirst", async () => ({
    id, email: "buyer@example.invalid",
    roles: [{ role: { key: "CUSTOMER", permissions: permissions.map((key) => ({ permission: { key } })) } }],
  }));
  Reflect.set(prisma.newsletterSubscription, "findUnique", async () => ({
    status: subscribed ? "SUBSCRIBED" : "UNSUBSCRIBED", requestedAt: new Date("2025-01-01T00:00:00Z"),
  }));
  Reflect.set(prisma.storeSetting, "findUnique", async () => value ? { value } : null);
  Reflect.set(prisma.storeSetting, "upsert", async ({ create }: { create: { value: typeof value } }) => {
    value = create.value;
    return { value };
  });
  Reflect.set(prisma.abandonedCartDelivery, "groupBy", async () => []);
  Reflect.set(prisma, "$transaction", async (callback: (tx: {
    $queryRaw: () => Promise<unknown[]>;
    $executeRaw: () => Promise<number>;
  }) => Promise<unknown>) => callback({
    $queryRaw: async () => [],
    $executeRaw: async () => { writes++; return 1; },
  }));
  const { app } = await import("./app.js");
  const server = app.listen(0);
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  const token = await new SignJWT({ sid: id }).setProtectedHeader({ alg: "HS256" })
    .setSubject(id).setIssuer("sheetal-api").setAudience("sheetal-client")
    .setIssuedAt().setExpirationTime("5m").sign(new TextEncoder().encode(process.env.JWT_SECRET));
  const headers = {
    "content-type": "application/json", origin: "http://localhost:3001",
    cookie: `sheetal_access=${token}; sheetal_csrf=test-token`, "x-csrf-token": "test-token",
  };
  const snapshot = { expectedUserId: id, revision: variant, sessionId: variant, items: [{ variantId: variant, quantity: 1 }] };
  const post = (body: unknown) => fetch(`${base}/cart/abandonment`, { method: "POST", headers, body: JSON.stringify(body) });
  try {
    assert.equal((await post({ ...snapshot, expectedUserId: variant })).status, 403);
    assert.equal((await post({ ...snapshot, items: [...snapshot.items, ...snapshot.items] })).status, 400);
    subscribed = false;
    assert.equal((await post(snapshot)).status, 200);
    assert.equal(writes, 0);
    subscribed = true;
    assert.equal((await post(snapshot)).status, 200);
    assert.equal(writes, 1);
    assert.equal((await fetch(`${base}/settings/cart/abandonment`, { headers })).status, 403);
    permissions = ["settings.read"];
    const read = await fetch(`${base}/settings/cart/abandonment`, { headers });
    assert.deepEqual((await read.json()).data, { enabled: false, delayHours: [24], deliveries: {} });
    const put = (body: unknown) => fetch(`${base}/settings/cart/abandonment`, { method: "PUT", headers, body: JSON.stringify(body) });
    assert.equal((await put({ enabled: true, delayHours: [2] })).status, 403);
    permissions.push("settings.write");
    assert.equal((await put({ enabled: true, delayHours: [0] })).status, 400);
    assert.equal((await put({ enabled: true, delayHours: [2, 2] })).status, 400);
    assert.equal((await put({ enabled: true, delayHours: [24, 2] })).status, 200);
    assert.deepEqual(value, { enabled: true, delayHours: [2, 24] });
  } finally {
    server.close();
    server.closeAllConnections();
    Reflect.set(prisma.user, "findFirst", originals.user);
    Reflect.set(prisma.newsletterSubscription, "findUnique", originals.subscription);
    Reflect.set(prisma.storeSetting, "findUnique", originals.setting);
    Reflect.set(prisma.storeSetting, "upsert", originals.upsert);
    Reflect.set(prisma.abandonedCartDelivery, "groupBy", originals.deliveries);
    Reflect.set(prisma, "$transaction", originals.transaction);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});
