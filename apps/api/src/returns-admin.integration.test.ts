import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import { SignJWT } from "jose";
import { prisma } from "./lib/prisma.js";

test("return management scopes records, protects transitions, and avoids duplicate refunds and bookings", async () => {
  const overrides: Record<string, string> = {
    JWT_SECRET: "return-test-secret-longer-than-thirty-two-characters",
    LOG_LEVEL: "silent", DATABASE_URL: "postgresql://test:test@localhost/test", NODE_ENV: "development",
    SHIPROCKET_EMAIL: "shiprocket@example.invalid", SHIPROCKET_PASSWORD: "fixture",
    SHIPROCKET_PICKUP_LOCATION: "fixture", SHIPROCKET_WEBHOOK_TOKEN: "fixture-webhook-secret",
    SHIPROCKET_RETURN_WAREHOUSE_ID: "1", SHIPROCKET_RETURN_WAREHOUSE_NAME: "Warehouse",
    SHIPROCKET_RETURN_WAREHOUSE_EMAIL: "warehouse@example.invalid", SHIPROCKET_RETURN_WAREHOUSE_PHONE: "9999999999",
    SHIPROCKET_RETURN_WAREHOUSE_ADDRESS: "Fixture", SHIPROCKET_RETURN_WAREHOUSE_CITY: "Delhi",
    SHIPROCKET_RETURN_WAREHOUSE_STATE: "Delhi", SHIPROCKET_RETURN_WAREHOUSE_PINCODE: "110001",
  };
  const oldEnv = new Map(Object.keys(overrides).map((key) => [key, process.env[key]]));
  Object.assign(process.env, overrides);
  const userId = "11111111-1111-4111-8111-111111111111";
  const orderId = "22222222-2222-4222-8222-222222222222";
  const returnId = "33333333-3333-4333-8333-333333333333";
  const paymentId = "44444444-4444-4444-8444-444444444444";
  const order = { id: orderId, orderNumber: "FIXTURE", email: "customer@example.invalid", discountTotal: new Prisma.Decimal(0),
    shippingAddressSnapshot: { recipientName: "Test User", addressLine1: "Example", city: "Delhi", region: "Delhi", postalCode: "110001", phone: "9999999999", countryCode: "IN" } };
  const returned: { id: string; orderId: string; status: string; decisionNote: string | null; provider: string | null; providerShipmentId: string | null; providerOrderId: string | null; packageWeight: number | null; packageLength: number | null; packageBreadth: number | null; packageHeight: number | null; requestedAt: Date; reason: string } = {
    id: returnId, orderId, status: "REQUESTED", decisionNote: null, provider: null, providerShipmentId: null, providerOrderId: null,
    packageWeight: null, packageLength: null, packageBreadth: null, packageHeight: null, requestedAt: new Date(), reason: "Fixture reason",
  };
  const items = [{ quantity: 1, reason: null, orderItem: { unitPrice: new Prisma.Decimal(100), discountAmount: new Prisma.Decimal(0), skuSnapshot: "FIXTURE", productNameSnapshot: "Product" } }];
  const payment = { id: paymentId, orderId, amount: new Prisma.Decimal(100), currency: "INR", status: "CAPTURED", provider: "COD", order };
  const refunds: { id: string; returnRequestId: string; paymentId: string; amount: Prisma.Decimal; status: string; idempotencyKey: string; reason: string | null }[] = [];
  const audits: string[] = [];
  let permissions: string[] = [];
  let listWhere: unknown;
  let failCreate = true;
  let creates = 0;
  let presentAtProvider = false;
  let simulateStaleTransition = false;
  const originals = { auth: prisma.user.findFirst, list: prisma.returnRequest.findMany, count: prisma.returnRequest.count,
    find: prisma.returnRequest.findUnique, update: prisma.returnRequest.update, updateMany: prisma.returnRequest.updateMany,
    transaction: prisma.$transaction, fetch: globalThis.fetch };
  const detail = () => ({ ...returned, order: { ...order, payments: [payment] }, items, refunds, trackingEvents: [] });
  const updateMany = async ({ where, data }: { where: { status?: string; provider?: string | null }; data: Partial<typeof returned> }) => {
    if (simulateStaleTransition) return { count: 0 };
    if (where.status && returned.status !== where.status) return { count: 0 };
    if ("provider" in where && returned.provider !== where.provider) return { count: 0 };
    Object.assign(returned, data); return { count: 1 };
  };
  const tx = {
    $queryRaw: async () => [],
    payment: { findUnique: async () => payment },
    returnRequest: {
      findUniqueOrThrow: async () => ({ ...returned }),
      findFirst: async ({ where }: { where: { id: string; orderId: string; status: { in: string[] } } }) =>
        where.id === returned.id && where.orderId === returned.orderId && where.status.in.includes(returned.status) ? { id: returned.id } : null,
      updateMany,
    },
    refund: {
      findUnique: async ({ where }: { where: { idempotencyKey: string } }) => refunds.find((refund) => refund.idempotencyKey === where.idempotencyKey) ?? null,
      findFirst: async () => refunds.find((refund) => ["PENDING", "PROCESSING", "SUCCEEDED"].includes(refund.status)) ?? null,
      aggregate: async () => ({ _sum: { amount: null } }),
      create: async ({ data }: { data: typeof refunds[number] }) => { const entry = { ...data, id: "55555555-5555-4555-8555-555555555555" }; refunds.push(entry); return entry; },
    },
    auditLog: { create: async ({ data }: { data: { action: string } }) => { audits.push(data.action); } },
  };
  Reflect.set(prisma.user, "findFirst", async () => ({ id: userId, email: "admin@example.invalid", roles: [{ role: { key: "TEST", permissions: permissions.map((key) => ({ permission: { key } })) } }] }));
  Reflect.set(prisma.returnRequest, "findMany", async ({ where }: { where: unknown }) => { listWhere = where; return []; });
  Reflect.set(prisma.returnRequest, "count", async () => 0);
  Reflect.set(prisma.returnRequest, "findUnique", async () => detail());
  Reflect.set(prisma.returnRequest, "updateMany", updateMany);
  Reflect.set(prisma.returnRequest, "update", async ({ data }: { data: Partial<typeof returned> }) => { Object.assign(returned, data); return detail(); });
  Reflect.set(prisma, "$transaction", async (op: Promise<unknown>[] | ((transaction: typeof tx) => Promise<unknown>)) => Array.isArray(op) ? Promise.all(op) : op(tx));
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (!url.startsWith("https://apiv2.shiprocket.in/")) return originals.fetch(input, init);
    if (url.endsWith("/auth/login")) return Response.json({ token: "fixture-token" });
    if (url.includes("/orders?")) return Response.json({ data: presentAtProvider ? [{ channel_order_id: `RET-${returnId.replaceAll("-", "").slice(0, 24)}`, id: 501, shipments: [{ id: 601 }] }] : [] });
    if (url.endsWith("/orders/create/return")) {
      creates++;
      if (failCreate) throw new Error("simulated uncertain provider response");
      return Response.json({ order_id: 501, shipment_id: 601 });
    }
    throw new Error(`Unexpected provider request ${url}`);
  };
  const { app } = await import("./app.js");
  const server = app.listen(0);
  await once(server, "listening");
  const root = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  const token = await new SignJWT({ sid: userId }).setProtectedHeader({ alg: "HS256" }).setSubject(userId)
    .setIssuer("sheetal-api").setAudience("sheetal-client").setIssuedAt().setExpirationTime("5m")
    .sign(new TextEncoder().encode(overrides.JWT_SECRET));
  const headers = { origin: "http://localhost:3001", "content-type": "application/json",
    cookie: `sheetal_access=${token}; sheetal_csrf=fixture`, "x-csrf-token": "fixture" };
  const request = (method: string, route: string, body?: unknown) =>
    fetch(`${root}${route}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
  try {
    assert.equal((await request("GET", "/returns/manage/capabilities")).status, 403);
    assert.equal((await request("GET", `/returns/manage/${returnId}`)).status, 403);
    assert.equal((await request("GET", "/returns?q=FIXTURE")).status, 200);
    assert.deepEqual((listWhere as { userId: string }).userId, userId);
    assert.equal((await request("PATCH", `/returns/${returnId}/status`, { status: "APPROVED" })).status, 403);
    permissions = ["orders.read"];
    assert.deepEqual((await (await request("GET", "/returns/manage/capabilities")).json() as { data: unknown }).data, { canManage: false });
    assert.equal((await request("GET", `/returns/manage/${returnId}`)).status, 200);
    assert.equal((await request("GET", "/returns?status=INVALID")).status, 400);
    permissions = ["orders.read", "orders.write"];
    simulateStaleTransition = true;
    assert.equal((await request("PATCH", `/returns/${returnId}/status`, { status: "APPROVED" })).status, 409);
    simulateStaleTransition = false;
    assert.equal((await request("PATCH", `/returns/${returnId}/status`, { status: "APPROVED", decisionNote: "Approved" })).status, 200);
    assert.equal(returned.status, "APPROVED");
    assert.equal((await request("PATCH", `/returns/${returnId}/status`, { status: "REJECTED" })).status, 409);
    const dimensions = { weight: 1, length: 10, breadth: 10, height: 10 };
    assert.equal((await request("POST", `/shipping/returns/${returnId}/order`, dimensions)).status, 502);
    assert.equal(creates, 1);
    failCreate = false;
    assert.equal((await request("POST", `/shipping/returns/${returnId}/order`, dimensions)).status, 409);
    assert.equal(creates, 1);
    presentAtProvider = true;
    assert.equal((await request("POST", `/shipping/returns/${returnId}/order`, dimensions)).status, 201);
    assert.equal(creates, 1);
    assert.equal(returned.providerShipmentId, "601");
    assert.equal((await request("PATCH", `/returns/${returnId}/status`, { status: "RECEIVED" })).status, 200);
    assert.equal(returned.decisionNote, "Approved");
    const data = { paymentId, returnRequestId: returnId, amount: 25, reason: "Fixture", idempotencyKey: "return-refund-key-0001" };
    assert.equal((await request("POST", "/refunds", data)).status, 201);
    assert.equal((await request("POST", "/refunds", data)).status, 200);
    assert.equal((await request("POST", "/refunds", { ...data, idempotencyKey: "return-refund-key-0002" })).status, 409);
    assert.equal(refunds.length, 1);
    assert.deepEqual(audits, ["return.status.record", "return.status.record", "refund.create"]);
  } finally {
    server.close(); server.closeAllConnections();
    Reflect.set(prisma.user, "findFirst", originals.auth);
    Reflect.set(prisma.returnRequest, "findMany", originals.list); Reflect.set(prisma.returnRequest, "count", originals.count);
    Reflect.set(prisma.returnRequest, "findUnique", originals.find); Reflect.set(prisma.returnRequest, "update", originals.update);
    Reflect.set(prisma.returnRequest, "updateMany", originals.updateMany); Reflect.set(prisma, "$transaction", originals.transaction);
    globalThis.fetch = originals.fetch;
    for (const [key, value] of oldEnv) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});
