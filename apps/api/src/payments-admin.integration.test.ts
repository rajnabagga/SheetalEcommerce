import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { after, before, test } from "node:test";
import { Prisma } from "@prisma/client";
import { SignJWT } from "jose";
import { prisma } from "./lib/prisma.js";

let server: Server;
let baseUrl: string;
before(async () => {
  process.env.LOG_LEVEL = "silent";
  const { app } = await import("./app.js");
  server = app.listen(0);
  await once(server, "listening");
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => { server.close(); server.closeAllConnections(); });

test("payment administration protects COD collection and reserves refund balances safely", async () => {
  const oldEnv = { secret: process.env.JWT_SECRET, key: process.env.RAZORPAY_KEY_ID, keySecret: process.env.RAZORPAY_KEY_SECRET };
  const secret = "isolated-payment-admin-test-secret-123456";
  Object.assign(process.env, { JWT_SECRET: secret, RAZORPAY_KEY_ID: "rzp_test_fixture", RAZORPAY_KEY_SECRET: "fixture-secret" });
  const adminId = "11111111-1111-4111-8111-111111111111";
  const codId = "22222222-2222-4222-8222-222222222222";
  const onlineId = "33333333-3333-4333-8333-333333333333";
  const orderId = "44444444-4444-4444-8444-444444444444";
  let permissions = ["payments.read"];
  const order = { id: orderId, orderNumber: "TEST-ORDER", status: "SHIPPED", grandTotal: new Prisma.Decimal("100.00") };
  const cod = { id: codId, orderId, provider: "COD", status: "PENDING", amount: new Prisma.Decimal("100.00"), currency: "INR", order };
  const online = { id: onlineId, orderId, provider: "RAZORPAY", status: "CAPTURED", amount: new Prisma.Decimal("100.00"), currency: "INR", providerPaymentId: "pay_fixture", order };
  type Refund = { id: string; orderId: string; paymentId: string; returnRequestId: string | null; amount: Prisma.Decimal; currency: string; status: string; reason: string | null; idempotencyKey: string; providerRefundId: string | null };
  const refunds: Refund[] = [];
  const audits: { action: string }[] = [];
  let locks = 0;
  let gatewayCalls = 0;
  let gatewayMode: "network-error" | "rate-limit" | "rejected" | "webhook-won" = "network-error";
  const originals = {
    user: prisma.user.findFirst, transaction: prisma.$transaction,
    paymentList: prisma.payment.findMany, paymentCount: prisma.payment.count,
    refundUpdateMany: prisma.refund.updateMany, fetch: globalThis.fetch,
  };
  Reflect.set(prisma.user, "findFirst", async () => ({ id: adminId, email: "admin@example.invalid", roles: [{ role: { key: "ADMIN", permissions: permissions.map((key) => ({ permission: { key } })) } }] }));
  Reflect.set(prisma.payment, "findMany", async (query: { where: { provider?: string; OR?: unknown } }) => {
    assert.equal(query.where.provider, "COD");
    assert.ok(query.where.OR);
    return [];
  });
  Reflect.set(prisma.payment, "count", async () => 0);
  function paymentFor(id: string) { return id === codId ? cod : id === onlineId ? online : null; }
  const tx = {
    $queryRaw: async () => { locks++; return []; },
    payment: {
      findUnique: async ({ where }: { where: { id: string } }) => paymentFor(where.id),
      findUniqueOrThrow: async ({ where }: { where: { id: string } }) => paymentFor(where.id),
      updateMany: async ({ where, data }: { where: { id: string }; data: { status: string } }) => {
        const payment = paymentFor(where.id);
        if (!payment || payment.status !== "PENDING" || payment.order.status !== "DELIVERED") return { count: 0 };
        payment.status = data.status;
        return { count: 1 };
      },
      update: async ({ where, data }: { where: { id: string }; data: { status: string } }) => {
        const payment = paymentFor(where.id);
        assert.ok(payment);
        payment.status = data.status;
        return payment;
      },
    },
    refund: {
      findUnique: async ({ where }: { where: { idempotencyKey: string } }) => refunds.find((refund) => refund.idempotencyKey === where.idempotencyKey) ?? null,
      findUniqueOrThrow: async ({ where, include }: { where: { id: string }; include?: unknown }) => {
        const refund = refunds.find((entry) => entry.id === where.id);
        assert.ok(refund);
        if (include) return { ...refund, payment: paymentFor(refund.paymentId), order };
        return refund;
      },
      aggregate: async ({ where }: { where: { paymentId?: string; orderId?: string; status: string | { in: string[] } } }) => {
        const statuses = typeof where.status === "string" ? [where.status] : where.status.in;
        const amount = refunds.filter((r) => (!where.paymentId || r.paymentId === where.paymentId) && (!where.orderId || r.orderId === where.orderId) && statuses.includes(r.status)).reduce((sum, r) => sum.add(r.amount), new Prisma.Decimal(0));
        return { _sum: { amount } };
      },
      create: async ({ data }: { data: Omit<Refund, "id" | "providerRefundId" | "returnRequestId" | "reason"> & { returnRequestId?: string; reason?: string } }) => {
        const refund: Refund = { ...data, id: `55555555-5555-4555-8555-${String(refunds.length + 1).padStart(12, "0")}`, providerRefundId: null, returnRequestId: data.returnRequestId ?? null, reason: data.reason ?? null };
        refunds.push(refund);
        return refund;
      },
      updateMany: async ({ where, data }: { where: { id: string; status?: string | { in: string[] } }; data: { status?: string; providerRefundId?: string } }) => {
        const refund = refunds.find((entry) => entry.id === where.id);
        if (!refund) return { count: 0 };
        const allowed = typeof where.status === "string" ? [where.status] : where.status?.in;
        if (allowed && !allowed.includes(refund.status)) return { count: 0 };
        Object.assign(refund, data);
        return { count: 1 };
      },
    },
    auditLog: { create: async ({ data }: { data: { action: string } }) => { audits.push(data); return data; } },
    order: { update: async ({ data }: { data: { status: string } }) => { order.status = data.status; return order; } },
    returnRequest: { findFirst: async () => null, update: async () => null },
  };
  Reflect.set(prisma.refund, "updateMany", tx.refund.updateMany);
  Reflect.set(prisma, "$transaction", async (operation: Promise<unknown>[] | ((transaction: typeof tx) => Promise<unknown>), options?: { isolationLevel?: string }) => {
    if (Array.isArray(operation)) return Promise.all(operation);
    if (options) assert.equal(options.isolationLevel, "Serializable");
    return operation(tx);
  });
  globalThis.fetch = async (input, init) => {
    if (String(input).startsWith("https://api.razorpay.com/")) {
      gatewayCalls++;
      if (gatewayMode === "network-error") throw new Error("simulated network failure");
      if (gatewayMode === "rate-limit") return Response.json({ error: "rate limited" }, { status: 429 });
      if (gatewayMode === "rejected") return Response.json({ error: "rejected" }, { status: 400 });
      const body = JSON.parse(String(init?.body)) as { amount: number; receipt: string };
      assert.equal(body.amount, 2500);
      assert.ok(body.receipt);
      if (gatewayMode === "webhook-won") {
        const recorded = refunds.find((refund) => refund.id === body.receipt);
        assert.ok(recorded);
        recorded.status = "SUCCEEDED";
        recorded.providerRefundId = "refund_fixture";
      }
      return Response.json({ id: "refund_fixture", status: "created" });
    }
    return originals.fetch(input, init);
  };
  try {
    const token = await new SignJWT({ sid: adminId }).setProtectedHeader({ alg: "HS256" }).setSubject(adminId)
      .setIssuer("sheetal-api").setAudience("sheetal-client").setIssuedAt().setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = { origin: "http://localhost:3001", "content-type": "application/json",
      cookie: `sheetal_access=${token}; sheetal_csrf=payment-test`, "x-csrf-token": "payment-test" };
    const get = (path: string) => fetch(`${baseUrl}/api/v1${path}`, { headers });
    const mutate = (method: string, path: string, body: unknown) => fetch(`${baseUrl}/api/v1${path}`, { method, headers, body: JSON.stringify(body) });
    const record = () => mutate("POST", `/payments/${codId}/cod-collection`, { reference: "receipt-1" });
    const refund = (paymentId: string, amount: number, key: string, reason = "Test refund") => mutate("POST", "/refunds", { paymentId, amount, reason, idempotencyKey: key });
    assert.equal((await get("/payments?provider=COD&q=TEST")).status, 200);
    const capabilities = await get("/payments/manage/capabilities");
    assert.deepEqual((await capabilities.json() as { data: unknown }).data, { canRefund: false, canRecordCod: false });
    assert.equal((await record()).status, 403);
    assert.equal((await refund(codId, 10, "manual-key-00000001")).status, 403);
    permissions = ["payments.read", "payments.record", "orders.write"];
    assert.equal((await record()).status, 409);
    assert.equal(cod.status, "PENDING");
    order.status = "DELIVERED";
    cod.amount = new Prisma.Decimal("99.00");
    assert.equal((await record()).status, 409);
    cod.amount = new Prisma.Decimal("100.00");
    assert.equal((await record()).status, 200);
    assert.equal(cod.status, "CAPTURED");
    assert.equal((await record()).status, 409);
    assert.equal(audits.filter((entry) => entry.action === "payment.cod_collection.record").length, 1);
    assert.equal((await refund(codId, 0.001, "manual-key-00000001")).status, 400);
    const manual = await refund(codId, 60, "manual-key-00000001");
    assert.equal(manual.status, 201);
    const manualRecord = (await manual.json() as { data: Refund }).data;
    assert.equal(manualRecord.status, "PENDING");
    assert.equal((await refund(codId, 60, "manual-key-00000001")).status, 200);
    assert.equal(refunds.length, 1);
    assert.equal((await refund(codId, 50, "manual-key-00000002")).status, 409);
    assert.equal((await refund(codId, 20, "manual-key-00000001")).status, 409);
    const completion = await mutate("PATCH", `/refunds/${manualRecord.id}/status`, { status: "SUCCEEDED" });
    assert.equal(completion.status, 200);
    assert.equal(cod.status, "PARTIALLY_REFUNDED");
    assert.equal((await mutate("PATCH", `/refunds/${manualRecord.id}/status`, { status: "SUCCEEDED" })).status, 409);
    const uncertain = await refund(onlineId, 25, "online-key-00000001");
    assert.equal(uncertain.status, 502);
    assert.equal(gatewayCalls, 1);
    const retry = await refund(onlineId, 25, "online-key-00000001");
    assert.equal(retry.status, 200);
    assert.equal(gatewayCalls, 1);
    const onlineRecord = (await retry.json() as { data: Refund }).data;
    assert.equal(onlineRecord.status, "PROCESSING");
    assert.equal((await mutate("PATCH", `/refunds/${onlineRecord.id}/status`, { status: "SUCCEEDED" })).status, 409);
    gatewayMode = "rate-limit";
    assert.equal((await refund(onlineId, 25, "online-key-00000002")).status, 502);
    assert.equal(refunds.at(-1)?.status, "PROCESSING");
    assert.equal((await refund(onlineId, 25, "online-key-00000002")).status, 200);
    assert.equal(gatewayCalls, 2);
    gatewayMode = "webhook-won";
    const raced = await refund(onlineId, 25, "online-key-00000003");
    assert.equal(raced.status, 201);
    assert.equal((await raced.json() as { data: Refund }).data.status, "SUCCEEDED");
    assert.equal(gatewayCalls, 3);
    gatewayMode = "rejected";
    assert.equal((await refund(onlineId, 25, "online-key-00000004")).status, 502);
    assert.equal(refunds.at(-1)?.status, "FAILED");
    assert.equal((await refund(onlineId, 25, "online-key-00000004")).status, 200);
    assert.equal(gatewayCalls, 4);
    assert.ok(locks >= 4);
    assert.equal(audits.filter((entry) => entry.action === "refund.create").length, 5);
    assert.equal(audits.filter((entry) => entry.action === "refund.status.record").length, 1);
  } finally {
    Reflect.set(prisma.user, "findFirst", originals.user);
    Reflect.set(prisma, "$transaction", originals.transaction);
    Reflect.set(prisma.payment, "findMany", originals.paymentList);
    Reflect.set(prisma.payment, "count", originals.paymentCount);
    Reflect.set(prisma.refund, "updateMany", originals.refundUpdateMany);
    globalThis.fetch = originals.fetch;
    if (oldEnv.secret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = oldEnv.secret;
    if (oldEnv.key === undefined) delete process.env.RAZORPAY_KEY_ID; else process.env.RAZORPAY_KEY_ID = oldEnv.key;
    if (oldEnv.keySecret === undefined) delete process.env.RAZORPAY_KEY_SECRET; else process.env.RAZORPAY_KEY_SECRET = oldEnv.keySecret;
  }
});
