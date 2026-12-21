import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { after, before, test } from "node:test";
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

after(() => {
  server.close();
  server.closeAllConnections();
});

test("customer management scopes accounts, protects sensitive sections, and validates profile updates", async () => {
  const oldSecret = process.env.JWT_SECRET;
  const secret = "isolated-customer-admin-test-secret-123456";
  process.env.JWT_SECRET = secret;
  const adminId = "11111111-1111-4111-8111-111111111111";
  const customerId = "22222222-2222-4222-8222-222222222222";
  const otherId = "33333333-3333-4333-8333-333333333333";
  let permissions = ["customers.read"];
  let customer = {
    id: customerId, firstName: "Test", lastName: "Customer", email: "customer@example.invalid",
    phone: "9999999999", status: "ACTIVE", emailVerifiedAt: null, createdAt: new Date(), updatedAt: new Date(),
  };
  let writes = 0;
  const originals = {
    findFirst: prisma.user.findFirst, findMany: prisma.user.findMany, count: prisma.user.count,
    transaction: prisma.$transaction, orders: prisma.order.findMany, orderCount: prisma.order.count,
    reviews: prisma.review.findMany, reviewCount: prisma.review.count,
    returns: prisma.returnRequest.findMany, returnCount: prisma.returnRequest.count,
  };
  const verifyScope = (where: { roles: unknown; deletedAt: unknown; status: unknown }) => {
    assert.deepEqual(where.roles, { some: { role: { key: "CUSTOMER" } }, every: { role: { key: "CUSTOMER" } } });
    assert.equal(where.deletedAt, null);
  };
  Reflect.set(prisma.user, "findFirst", async (query: { where: { id?: string; authSessions?: unknown; roles: unknown; deletedAt: unknown; status: unknown }; select: { addresses?: unknown; passwordHash?: unknown; id?: unknown } }) => {
    if (query.where.authSessions) return { id: adminId, email: "admin@example.invalid", roles: [{ role: { key: "ADMIN", permissions: permissions.map((key) => ({ permission: { key } })) } }] };
    verifyScope(query.where);
    if (query.where.id !== customerId) return null;
    assert.equal(query.select.passwordHash, undefined);
    return query.select.addresses ? { ...customer, addresses: [] } : { id: customerId };
  });
  Reflect.set(prisma.user, "findMany", async (query: { where: { roles: unknown; deletedAt: unknown; status: unknown; OR?: unknown }; select: { passwordHash?: unknown }; skip: number; take: number }) => {
    verifyScope(query.where);
    assert.equal(query.select.passwordHash, undefined);
    assert.equal(query.skip, 0);
    assert.equal(query.take, 20);
    assert.ok(query.where.OR);
    return [customer];
  });
  Reflect.set(prisma.user, "count", async () => 1);
  Reflect.set(prisma.order, "findMany", async ({ where }: { where: unknown }) => { assert.deepEqual(where, { userId: customerId }); return []; });
  Reflect.set(prisma.order, "count", async () => 0);
  Reflect.set(prisma.review, "findMany", async ({ where }: { where: unknown }) => { assert.deepEqual(where, { userId: customerId, deletedAt: null }); return []; });
  Reflect.set(prisma.review, "count", async () => 0);
  Reflect.set(prisma.returnRequest, "findMany", async ({ where }: { where: unknown }) => { assert.deepEqual(where, { userId: customerId }); return []; });
  Reflect.set(prisma.returnRequest, "count", async () => 0);
  Reflect.set(prisma, "$transaction", async (operation: Promise<unknown>[] | ((tx: unknown) => Promise<unknown>)) => {
    if (Array.isArray(operation)) return Promise.all(operation);
    return operation({
      user: {
        updateMany: async ({ where, data }: { where: { id: string; roles: unknown; deletedAt: unknown; status: unknown }; data: Partial<typeof customer> }) => {
          verifyScope(where);
          if (where.id !== customerId) return { count: 0 };
          writes++;
          customer = { ...customer, ...data };
          return { count: 1 };
        },
        findFirstOrThrow: async () => customer,
      },
    });
  });
  try {
    const token = await new SignJWT({ sid: adminId }).setProtectedHeader({ alg: "HS256" }).setSubject(adminId)
      .setIssuer("sheetal-api").setAudience("sheetal-client").setIssuedAt().setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = { origin: "http://localhost:3001", "content-type": "application/json",
      cookie: `sheetal_access=${token}; sheetal_csrf=customer-test`, "x-csrf-token": "customer-test" };
    const get = (path: string) => fetch(`${baseUrl}/api/v1/customers${path}`, { headers });
    const patch = (id: string, body: unknown) => fetch(`${baseUrl}/api/v1/customers/${id}`, { method: "PATCH", headers, body: JSON.stringify(body) });

    assert.equal((await fetch(`${baseUrl}/api/v1/customers`)).status, 401);
    permissions = ["orders.read", "reviews.read", "customers.write"];
    assert.equal((await get("?q=Test")).status, 403);
    assert.equal((await get(`/${customerId}`)).status, 403);
    assert.equal((await patch(customerId, { status: "SUSPENDED" })).status, 403);
    permissions = ["customers.read"];
    assert.equal((await get("?q=Test")).status, 200);
    const detail = await get(`/${customerId}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.headers.get("cache-control"), "no-store");
    const body = await detail.json() as { data: { permissions: { canEdit: boolean; canViewOrders: boolean; canViewReviews: boolean }; passwordHash?: string } };
    assert.deepEqual(body.data.permissions, { canEdit: false, canViewOrders: false, canViewReviews: false });
    assert.equal(body.data.passwordHash, undefined);
    assert.equal((await get(`/${otherId}`)).status, 404);
    assert.equal((await get(`/${customerId}/orders`)).status, 403);
    assert.equal((await get(`/${customerId}/reviews`)).status, 403);
    assert.equal((await get(`/${customerId}/returns`)).status, 403);
    assert.equal((await patch(customerId, { status: "SUSPENDED" })).status, 403);
    permissions = ["customers.read", "customers.write", "orders.read", "reviews.read"];
    assert.equal((await get(`/${customerId}/orders`)).status, 200);
    assert.equal((await get(`/${customerId}/reviews`)).status, 200);
    assert.equal((await get(`/${customerId}/returns`)).status, 200);
    assert.equal((await get(`/${otherId}/orders`)).status, 404);
    assert.equal((await patch(customerId, { status: "DELETED" })).status, 400);
    assert.equal((await patch(customerId, { email: "other@example.invalid" })).status, 400);
    assert.equal((await patch(otherId, { status: "SUSPENDED" })).status, 404);
    assert.equal(writes, 0);
    assert.equal((await patch(customerId, { firstName: "New", phone: null, status: "SUSPENDED" })).status, 200);
    assert.equal(writes, 1);
    assert.equal(customer.firstName, "New");
    assert.equal(customer.phone, null);
    assert.equal(customer.status, "SUSPENDED");
  } finally {
    Reflect.set(prisma.user, "findFirst", originals.findFirst);
    Reflect.set(prisma.user, "findMany", originals.findMany);
    Reflect.set(prisma.user, "count", originals.count);
    Reflect.set(prisma, "$transaction", originals.transaction);
    Reflect.set(prisma.order, "findMany", originals.orders);
    Reflect.set(prisma.order, "count", originals.orderCount);
    Reflect.set(prisma.review, "findMany", originals.reviews);
    Reflect.set(prisma.review, "count", originals.reviewCount);
    Reflect.set(prisma.returnRequest, "findMany", originals.returns);
    Reflect.set(prisma.returnRequest, "count", originals.returnCount);
    if (oldSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = oldSecret;
  }
});
