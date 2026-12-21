import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import { SignJWT } from "jose";
import { ipKeyGenerator } from "express-rate-limit";
import { prisma } from "./lib/prisma.js";
import { apiRateLimit } from "./middleware/rate-limit.js";

type TestShipment = {
  id: string;
  orderId: string;
  provider: string;
  status: string;
  trackingNumber: string | null;
  providerIdempotencyKey: string | null;
  providerOrderId: string | null;
  providerShipmentId: string | null;
  shippedAt: Date | null;
  deliveredAt: Date | null;
  pickupScheduledAt: Date | null;
  packageWeight?: number;
  packageLength?: number;
  packageBreadth?: number;
  packageHeight?: number;
};

test("manual and Shiprocket shipment workflows keep order and inventory in sync", async () => {
  const keys = ["JWT_SECRET", "LOG_LEVEL", "DATABASE_URL", "NODE_ENV", "SHIPROCKET_EMAIL", "SHIPROCKET_PASSWORD", "SHIPROCKET_PICKUP_LOCATION", "SHIPROCKET_WEBHOOK_TOKEN"] as const;
  const env = new Map(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, {
    JWT_SECRET: "shipping-isolated-test-secret-longer-than-thirty-two",
    LOG_LEVEL: "silent",
    DATABASE_URL: "postgresql://test:test@localhost/test",
    NODE_ENV: "development",
    SHIPROCKET_EMAIL: "shiprocket@example.invalid",
    SHIPROCKET_PASSWORD: "test-password",
    SHIPROCKET_PICKUP_LOCATION: "test",
    SHIPROCKET_WEBHOOK_TOKEN: "shipping-test-webhook-token",
  });
  const userId = "11111111-1111-4111-8111-111111111111";
  const orderId = "22222222-2222-4222-8222-222222222222";
  const shipmentId = "33333333-3333-4333-8333-333333333333";
  const originals = {
    auth: prisma.user.findFirst,
    order: prisma.order.findUnique,
    shipmentFind: prisma.shipment.findUnique,
    shipmentList: prisma.shipment.findMany,
    shipmentCount: prisma.shipment.count,
    shipmentUpdate: prisma.shipment.update,
    transaction: prisma.$transaction,
    fetch: globalThis.fetch,
  };
  let canWrite = true;
  let canRead = true;
  let listWhere: unknown;
  let countWhere: unknown;
  let listPagination: unknown;
  let orderStatus = "PROCESSING";
  let shipment: TestShipment | null = null;
  let quantityOnHand = 10;
  let quantityReserved = 2;
  let saleCount = 0;
  let providerCreates = 0;
  let providerCalls = 0;
  const order = () => ({
    id: orderId, orderNumber: "TEST-ORDER", status: orderStatus,
    userId, email: "customer@example.invalid", placedAt: null, createdAt: new Date(),
    grandTotal: new Prisma.Decimal(20), shippingTotal: new Prisma.Decimal(0), discountTotal: new Prisma.Decimal(0),
    shippingAddressSnapshot: { recipientName: "Test Customer", phone: "9999999999", addressLine1: "Example", city: "Delhi", region: "Delhi", postalCode: "110001", countryCode: "IN" },
    items: [{ productNameSnapshot: "Product", skuSnapshot: "TEST", quantity: 2, unitPrice: 10, discountAmount: 0 }],
    payments: [],
  });
  const withOrder = () => shipment && { ...shipment, order: order() };
  const reset = () => {
    orderStatus = "PROCESSING";
    shipment = null;
    quantityOnHand = 10;
    quantityReserved = 2;
    saleCount = 0;
  };
  const tx = {
    order: {
      findUniqueOrThrow: async () => order(),
      update: async ({ data }: { data: { status?: string } }) => {
        if (data.status) orderStatus = data.status;
        return order();
      },
    },
    shipment: {
      count: async () => shipment ? 1 : 0,
      findMany: async () => shipment ? [{ providerIdempotencyKey: shipment.providerIdempotencyKey }] : [],
      findUniqueOrThrow: async () => {
        assert.ok(shipment);
        return withOrder();
      },
      create: async ({ data }: { data: Partial<TestShipment> }) => {
        shipment = {
          id: shipmentId, orderId, provider: "MANUAL", status: "PROCESSING",
          trackingNumber: null, providerIdempotencyKey: null, providerOrderId: null,
          providerShipmentId: null, shippedAt: null, deliveredAt: null, pickupScheduledAt: null,
          ...data,
        };
        return withOrder();
      },
      upsert: async ({ create }: { create: Partial<TestShipment> }) => {
        if (!shipment) {
          shipment = {
            id: shipmentId, orderId, provider: "SHIPROCKET", status: "PROCESSING",
            trackingNumber: null, providerIdempotencyKey: null, providerOrderId: null,
            providerShipmentId: null, shippedAt: null, deliveredAt: null, pickupScheduledAt: null,
            ...create,
          };
        }
        return withOrder();
      },
      update: async ({ data }: { data: Partial<TestShipment> }) => {
        assert.ok(shipment);
        shipment = { ...shipment, ...data };
        return withOrder();
      },
    },
    inventoryTransaction: {
      findMany: async () => [{ inventoryId: "inventory", type: "RESERVATION", quantityChange: 2 }],
      create: async ({ data }: { data: { type: string } }) => {
        if (data.type === "SALE") saleCount++;
        return data;
      },
    },
    inventory: {
      findUniqueOrThrow: async () => ({ id: "inventory", quantityOnHand, quantityReserved }),
      update: async ({ data }: { data: { quantityOnHand: { decrement: number }; quantityReserved: { decrement: number } } }) => {
        quantityOnHand -= data.quantityOnHand.decrement;
        quantityReserved -= data.quantityReserved.decrement;
      },
    },
  };
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: userId, email: "admin@example.invalid",
    roles: [{ role: { key: "TEST", permissions: [...(canRead ? ["orders.read"] : []), ...(canWrite ? ["orders.write"] : [])].map((key) => ({ permission: { key } })) } }],
  }));
  Reflect.set(prisma.order, "findUnique", async () => order());
  Reflect.set(prisma.shipment, "findUnique", async () => withOrder());
  Reflect.set(prisma.shipment, "findMany", async ({ where, skip, take, orderBy }: { where: unknown; skip: number; take: number; orderBy: unknown }) => {
    listWhere = where;
    listPagination = { skip, take, orderBy };
    return [];
  });
  Reflect.set(prisma.shipment, "count", async ({ where }: { where: unknown }) => { countWhere = where; return 0; });
  Reflect.set(prisma.shipment, "update", tx.shipment.update);
  Reflect.set(prisma, "$transaction", async (operation: Promise<unknown>[] | ((transaction: typeof tx) => Promise<unknown>)) =>
    Array.isArray(operation) ? Promise.all(operation) : operation(tx));
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (!url.startsWith("https://apiv2.shiprocket.in/")) return originals.fetch(input, init);
    providerCalls++;
    if (url.endsWith("/auth/login")) return Response.json({ token: "test-token" });
    if (url.includes("/orders?")) return Response.json({ data: [] });
    if (url.endsWith("/orders/create/adhoc")) {
      providerCreates++;
      return Response.json({ order_id: 501, shipment_id: 601 });
    }
    if (url.endsWith("/courier/assign/awb")) return Response.json({ response: { data: { awb_code: "TEST-AWB", courier_name: "Test Courier" } } });
    if (url.endsWith("/courier/generate/pickup")) return Response.json({ pickup_status: 1, response: { pickup_scheduled_date: "2026-12-20", pickup_token_number: "test" } });
    if (url.endsWith("/courier/track/awb/TEST-AWB")) return Response.json({ tracking_data: { shipment_track: [{ current_status: "DELIVERED" }] } });
    throw new Error(`Unexpected mocked provider URL: ${url}`);
  };
  const { app } = await import("./app.js");
  const server = app.listen(0);
  await once(server, "listening");
  const root = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  const token = await new SignJWT({ sid: userId }).setProtectedHeader({ alg: "HS256" }).setSubject(userId)
    .setIssuer("sheetal-api").setAudience("sheetal-client").setIssuedAt().setExpirationTime("5m")
    .sign(new TextEncoder().encode(process.env.JWT_SECRET));
  const headers = { origin: "http://localhost:3001", "content-type": "application/json",
    cookie: `sheetal_access=${token}; sheetal_csrf=shipping-test`, "x-csrf-token": "shipping-test" };
  const request = (method: string, route: string, body?: unknown) =>
    fetch(`${root}${route}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });
  try {
    canRead = false;
    assert.equal((await request("GET", "/shipping")).status, 403);
    assert.equal((await request("GET", "/shipping/manage/capabilities")).status, 403);
    canRead = true;
    canWrite = false;
    const capabilities = await request("GET", "/shipping/manage/capabilities");
    assert.deepEqual((await capabilities.json() as { data: unknown }).data, { canManage: false });
    const listing = await request("GET", "/shipping?status=SHIPPED&provider=MANUAL&q=TRACK-1&page=2&limit=5");
    assert.equal(listing.status, 200);
    assert.equal(listing.headers.get("cache-control"), "no-store");
    assert.deepEqual(listWhere, {
      status: "SHIPPED",
      provider: "MANUAL",
      OR: [
        { trackingNumber: { contains: "TRACK-1", mode: "insensitive" } },
        { carrier: { contains: "TRACK-1", mode: "insensitive" } },
        { order: { orderNumber: { contains: "TRACK-1", mode: "insensitive" } } },
        { order: { email: { contains: "TRACK-1", mode: "insensitive" } } },
      ],
    });
    assert.deepEqual(countWhere, listWhere);
    assert.deepEqual(listPagination, { skip: 5, take: 5, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    assert.equal((await request("GET", "/shipping?provider=INVALID")).status, 400);
    assert.equal((await request("POST", "/shipping", { orderId, dispatch: true })).status, 403);
    canWrite = true;
    assert.equal((await request("POST", "/shipping", { orderId, dispatch: true })).status, 201);
    assert.equal(orderStatus, "SHIPPED");
    assert.equal(withOrder()?.status, "SHIPPED");
    assert.equal((await request("PATCH", `/shipping/${shipmentId}/status`, { status: "DELIVERED" })).status, 200);
    assert.equal(orderStatus, "DELIVERED");
    assert.equal(quantityOnHand, 8);
    assert.equal(quantityReserved, 0);
    assert.equal(saleCount, 1);
    assert.equal((await request("PATCH", `/shipping/${shipmentId}/status`, { status: "DELIVERED" })).status, 409);
    assert.equal(saleCount, 1);

    reset();
    assert.equal((await request("POST", "/shipping", { orderId, trackingNumber: "TRACK-1" })).status, 201);
    assert.equal(orderStatus, "SHIPPED");
    assert.equal(withOrder()?.trackingNumber, "TRACK-1");

    reset();
    assert.equal((await request("POST", "/shipping", { orderId })).status, 201);
    assert.equal((await request("POST", "/shipping", { orderId })).status, 409);
    assert.equal((await request("PATCH", `/orders/${orderId}/status`, { status: "CANCELLED" })).status, 409);
    assert.equal((await request("PATCH", `/shipping/${shipmentId}/status`, { status: "SHIPPED" })).status, 200);
    assert.equal(orderStatus, "SHIPPED");

    reset();
    const oldShippedAt = new Date("2026-01-01T00:00:00.000Z");
    await tx.shipment.create({ data: { status: "SHIPPED", shippedAt: oldShippedAt } });
    assert.equal((await request("PATCH", `/shipping/${shipmentId}/status`, { status: "SHIPPED" })).status, 200);
    assert.equal(orderStatus, "SHIPPED");
    assert.equal(withOrder()?.shippedAt?.toISOString(), oldShippedAt.toISOString());

    reset();
    const dimensions = { weight: 1, length: 10, breadth: 10, height: 10 };
    assert.equal((await request("POST", `/shipping/orders/${orderId}`, dimensions)).status, 201);
    assert.equal((await request("POST", `/shipping/orders/${orderId}`, dimensions)).status, 200);
    assert.equal(providerCreates, 1);
    assert.equal((await request("POST", "/shipping", { orderId, dispatch: true })).status, 409);
    assert.equal((await request("POST", `/shipping/${shipmentId}/awb`, {})).status, 200);
    assert.equal(withOrder()?.trackingNumber, "TEST-AWB");
    assert.equal((await request("POST", `/shipping/${shipmentId}/pickup`, {})).status, 200);
    assert.ok(withOrder()?.pickupScheduledAt);
    assert.equal((await request("GET", `/shipping/${shipmentId}/track`)).status, 200);
    assert.equal(orderStatus, "DELIVERED");
    assert.equal(quantityOnHand, 8);
    assert.equal(quantityReserved, 0);
    assert.equal(saleCount, 1);
    const callsBefore = providerCalls;
    assert.equal((await request("POST", `/shipping/${shipmentId}/pickup`, {})).status, 409);
    assert.equal(providerCalls, callsBefore);
  } finally {
    server.close();
    server.closeAllConnections();
    Reflect.set(prisma.user, "findFirst", originals.auth);
    Reflect.set(prisma.order, "findUnique", originals.order);
    Reflect.set(prisma.shipment, "findUnique", originals.shipmentFind);
    Reflect.set(prisma.shipment, "findMany", originals.shipmentList);
    Reflect.set(prisma.shipment, "count", originals.shipmentCount);
    Reflect.set(prisma.shipment, "update", originals.shipmentUpdate);
    Reflect.set(prisma, "$transaction", originals.transaction);
    globalThis.fetch = originals.fetch;
    for (const address of ["127.0.0.1", "::ffff:127.0.0.1"]) apiRateLimit.resetKey(ipKeyGenerator(address));
    for (const [key, value] of env) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
