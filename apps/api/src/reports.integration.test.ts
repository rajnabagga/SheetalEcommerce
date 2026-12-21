import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import { SignJWT } from "jose";
import { prisma } from "./lib/prisma.js";

test("reports enforce per-report permissions, dates, cursor pagination and output", async () => {
  const savedSecret = process.env.JWT_SECRET;
  const savedLogLevel = process.env.LOG_LEVEL;
  process.env.JWT_SECRET = "reports-test-secret-longer-than-thirty-two-characters";
  process.env.LOG_LEVEL = "silent";
  const userId = "11111111-1111-4111-8111-111111111111";
  const originalAuth = prisma.user.findFirst;
  const originalOrder = prisma.order.findMany;
  const originalProduct = prisma.product.findMany;
  const originalInventory = prisma.inventory.findMany;
  const originalUsers = prisma.user.findMany;
  const originalPayment = prisma.payment.findMany;
  const originalRefund = prisma.refund.findMany;
  const originalShipment = prisma.shipment.findMany;
  const originalReturn = prisma.returnRequest.findMany;
  let permissions: string[] = [];
  let lastQuery: { where: Record<string, unknown>; take: number; orderBy: unknown } | null = null;
  const stamp = new Date("2026-01-15T10:00:00Z");
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const order = { orderNumber: "ORD-1" };
  Reflect.set(prisma.user, "findFirst", async () => ({ id: userId, email: "admin@example.invalid", roles: [{ role: { key: "TEST", permissions: permissions.map((key) => ({ permission: { key } })) } }] }));
  Reflect.set(prisma.order, "findMany", async (query: typeof lastQuery) => {
    lastQuery = query;
    return Array.from({ length: 101 }, (_, index) => ({ id: id(index + 1), orderNumber: "ORD-1", createdAt: stamp, status: "CONFIRMED", currency: "INR", grandTotal: new Prisma.Decimal("19.99"), email: "customer@example.invalid" }));
  });
  Reflect.set(prisma.product, "findMany", async () => [{ id: id(1), name: "Product", slug: "product", status: "ACTIVE", currency: "INR", price: new Prisma.Decimal("10.50") }]);
  Reflect.set(prisma.inventory, "findMany", async () => [{ id: id(1), quantityOnHand: 5, quantityReserved: 2, location: { name: "Store", isActive: true }, variant: { name: "M", sku: "S1", product: { name: "Product" } } }]);
  Reflect.set(prisma.user, "findMany", async () => [{ id: id(1), createdAt: stamp, firstName: "Test", lastName: null, email: null, phone: null, status: "ACTIVE" }]);
  Reflect.set(prisma.payment, "findMany", async () => [{ id: id(1), createdAt: stamp, provider: "COD", status: "PENDING", currency: "INR", amount: new Prisma.Decimal(20), providerPaymentId: null, order }]);
  Reflect.set(prisma.refund, "findMany", async () => [{ id: id(1), createdAt: stamp, status: "PENDING", currency: "INR", amount: new Prisma.Decimal(5), providerRefundId: null, order }]);
  Reflect.set(prisma.shipment, "findMany", async () => [{ id: id(1), createdAt: stamp, provider: "MANUAL", status: "SHIPPED", carrier: null, trackingNumber: null, shippedAt: stamp, deliveredAt: null, order }]);
  Reflect.set(prisma.returnRequest, "findMany", async () => [{ id: id(1), requestedAt: stamp, status: "REQUESTED", provider: null, trackingNumber: null, reason: "Wrong size", order }]);
  const { app } = await import("./app.js");
  const server = app.listen(0);
  await once(server, "listening");
  const root = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  const token = await new SignJWT({ sid: userId }).setProtectedHeader({ alg: "HS256" }).setSubject(userId)
    .setIssuer("sheetal-api").setAudience("sheetal-client").setIssuedAt().setExpirationTime("5m")
    .sign(new TextEncoder().encode(process.env.JWT_SECRET));
  const headers = { origin: "http://localhost:3001", cookie: `sheetal_access=${token}` };
  const get = (query: string) => fetch(`${root}/reports${query}`, { headers });
  try {
    assert.equal((await fetch(`${root}/reports/capabilities`)).status, 401);
    const capability = await get("/capabilities");
    assert.equal(capability.headers.get("cache-control"), "no-store");
    assert.equal((await capability.json() as { data: { orders: boolean } }).data.orders, false);
    const range = "from=2026-01-01&to=2026-01-31";
    assert.equal((await get(`?kind=orders&${range}`)).status, 403);
    permissions = ["orders.read", "catalog.read", "inventory.read", "customers.read", "payments.read"];
    assert.equal((await get("?kind=orders&from=2026-02-30&to=2026-03-01")).status, 400);
    assert.equal((await get("?kind=orders&from=2025-01-01&to=2026-01-02")).status, 400);
    assert.equal((await get(`?kind=orders&${range}&after=invalid`)).status, 400);
    const response = await get(`?kind=orders&${range}`);
    const result = (await response.json() as { data: { columns: string[]; rows: string[][]; next: string | null } }).data;
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(result.rows.length, 100);
    assert.equal(result.next, id(100));
    assert.equal(result.rows[0][4], "19.99");
    assert.deepEqual(lastQuery, { take: 101, orderBy: { id: "asc" }, where: { id: undefined, createdAt: { gte: new Date("2026-01-01T00:00:00Z"), lt: new Date("2026-02-01T00:00:00Z") } }, select: { id: true, orderNumber: true, createdAt: true, status: true, currency: true, grandTotal: true, email: true } });
    await get(`?kind=orders&${range}&after=${id(100)}`);
    assert.deepEqual((lastQuery as unknown as { where: { id: unknown } }).where.id, { gt: id(100) });
    for (const kind of ["products", "inventory", "customers", "payments", "refunds", "shipments", "returns"]) {
      const current = await get(`?kind=${kind}&${range}`);
      assert.equal(current.status, 200, kind);
      const data = (await current.json() as { data: { columns: string[]; rows: string[][]; next: string | null } }).data;
      assert.equal(data.rows.length, 1, kind);
      assert.equal(data.rows[0].length, data.columns.length, kind);
      assert.equal(data.next, null, kind);
      if (kind === "inventory") assert.equal(data.rows[0].at(-1), "3");
    }
    permissions = ["orders.read"];
    assert.equal((await get(`?kind=customers&${range}`)).status, 403);
    assert.equal((await get(`?kind=payments&${range}`)).status, 403);
    assert.equal((await get(`?kind=inventory&${range}`)).status, 403);
  } finally {
    server.close(); server.closeAllConnections();
    Reflect.set(prisma.user, "findFirst", originalAuth); Reflect.set(prisma.order, "findMany", originalOrder);
    Reflect.set(prisma.product, "findMany", originalProduct); Reflect.set(prisma.inventory, "findMany", originalInventory);
    Reflect.set(prisma.user, "findMany", originalUsers); Reflect.set(prisma.payment, "findMany", originalPayment);
    Reflect.set(prisma.refund, "findMany", originalRefund); Reflect.set(prisma.shipment, "findMany", originalShipment);
    Reflect.set(prisma.returnRequest, "findMany", originalReturn);
    if (savedSecret === undefined) delete process.env.JWT_SECRET; else process.env.JWT_SECRET = savedSecret;
    if (savedLogLevel === undefined) delete process.env.LOG_LEVEL; else process.env.LOG_LEVEL = savedLogLevel;
  }
});
