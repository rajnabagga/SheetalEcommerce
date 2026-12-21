import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import { SignJWT } from "jose";
import { ipKeyGenerator } from "express-rate-limit";
import { prisma } from "./lib/prisma.js";
import { apiRateLimit } from "./middleware/rate-limit.js";

test("delivered purchases can submit one review, which requires moderator approval", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const previousLogLevel = process.env.LOG_LEVEL;
  process.env.JWT_SECRET = "reviews-test-secret-longer-than-thirty-two-characters";
  process.env.LOG_LEVEL = "silent";
  const customerId = "11111111-1111-4111-8111-111111111111";
  const productId = "22222222-2222-4222-8222-222222222222";
  const itemId = "33333333-3333-4333-8333-333333333333";
  const reviewId = "44444444-4444-4444-8444-444444444444";
  const originals = {
    auth: prisma.user.findFirst,
    item: prisma.orderItem.findFirst,
    items: prisma.orderItem.findMany,
    findUnique: prisma.review.findUnique,
    findFirst: prisma.review.findFirst,
    create: prisma.review.create,
    findMany: prisma.review.findMany,
    count: prisma.review.count,
    update: prisma.review.update,
    updateMany: prisma.review.updateMany,
    audit: prisma.auditLog.create,
    transaction: prisma.$transaction,
  };
  let permissions: string[] = [];
  let delivered = false;
  let cancelled = false;
  const audits: { action: string; actorUserId: string; before?: unknown; after?: unknown }[] = [];
  let record: {
    id: string;
    userId: string;
    productId: string;
    orderItemId: string;
    rating: number;
    title?: string | null;
    body?: string | null;
    status: "PENDING" | "PUBLISHED" | "REJECTED";
    deletedAt: Date | null;
    createdAt: Date;
  } | null = null;
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: customerId,
    email: "customer@example.invalid",
    roles: [{ role: { key: "TEST", permissions: permissions.map((key) => ({ permission: { key } })) } }],
  }));
  Reflect.set(prisma.orderItem, "findFirst", async ({ where }: {
    where: { id?: string; productId: string | { not: null }; cancelledAt: null; order: { userId: string | { not: null }; status: string } };
  }) => {
    assert.equal(where.cancelledAt, null);
    assert.equal(where.order.status, "DELIVERED");
    return delivered && !cancelled && (where.order.userId === customerId || typeof where.order.userId === "object") &&
      (where.productId === productId || typeof where.productId === "object") && (!where.id || where.id === itemId)
      ? { id: itemId, productId, order: { userId: customerId } } : null;
  });
  Reflect.set(prisma.orderItem, "findMany", async ({ where }: {
    where: { productId: { not: null }; cancelledAt: null; order: { orderNumber: string; status: string; userId: { not: null } } };
  }) => {
    assert.deepEqual(where.productId, { not: null });
    assert.deepEqual(where.order.userId, { not: null });
    assert.equal(where.cancelledAt, null);
    assert.equal(where.order.status, "DELIVERED");
    return delivered && !cancelled && where.order.orderNumber === "ORDER-1"
      ? [{ id: itemId, productId, productNameSnapshot: "Product", order: { orderNumber: "ORDER-1", user: { id: customerId, firstName: "Customer", email: "customer@example.invalid" } } }]
      : [];
  });
  Reflect.set(prisma.review, "findUnique", async ({ where }: {
    where: { userId_productId: { userId: string; productId: string } };
  }) => record && where.userId_productId.userId === record.userId &&
    where.userId_productId.productId === record.productId
    ? { status: record.status, deletedAt: record.deletedAt } : null);
  Reflect.set(prisma.review, "create", async ({ data }: {
    data: { userId: string; productId: string; orderItemId: string; rating: number; title?: string; body?: string; status: "PENDING" };
  }) => {
    if (record) throw new Prisma.PrismaClientKnownRequestError("Duplicate review", { code: "P2002", clientVersion: "test" });
    record = { ...data, id: reviewId, deletedAt: null, createdAt: new Date() };
    return record;
  });
  Reflect.set(prisma.review, "findFirst", async ({ where }: { where: { id: string; status: string; deletedAt: null } }) =>
    record && record.id === where.id && record.status === where.status && record.deletedAt === null
      ? { rating: record.rating, title: record.title ?? null, body: record.body ?? null } : null);
  Reflect.set(prisma.review, "findMany", async ({ where }: {
    where: { productId?: string; status?: string; deletedAt: null };
  }) => record && !record.deletedAt && (!where.productId || where.productId === record.productId) &&
    (!where.status || where.status === record.status) ? [record] : []);
  Reflect.set(prisma.review, "count", async ({ where }: {
    where: { productId?: string; status?: string; deletedAt: null };
  }) => record && !record.deletedAt && (!where.productId || where.productId === record.productId) &&
    (!where.status || where.status === record.status) ? 1 : 0);
  Reflect.set(prisma.review, "update", async ({ where, data }: {
    where: { id: string; deletedAt: null };
    data: { status: "PUBLISHED" | "REJECTED" };
  }) => {
    assert.ok(record);
    assert.equal(where.id, record.id);
    assert.equal(where.deletedAt, null);
    record.status = data.status;
    return record;
  });
  Reflect.set(prisma.review, "updateMany", async ({ where, data }: {
    where: { id: string; status: string; deletedAt: null };
    data: { rating: number; title: string | null; body: string | null };
  }) => {
    if (!record || record.id !== where.id || record.status !== where.status || record.deletedAt !== null) return { count: 0 };
    Object.assign(record, data);
    return { count: 1 };
  });
  Reflect.set(prisma.auditLog, "create", async ({ data }: { data: typeof audits[number] }) => {
    audits.push(data);
    return data;
  });
  Reflect.set(prisma, "$transaction", async (queries: Promise<unknown>[] | ((transaction: typeof prisma) => Promise<unknown>)) =>
    typeof queries === "function" ? queries(prisma) : Promise.all(queries));
  const { app } = await import("./app.js");
  const server = app.listen(0);
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/reviews`;
  const token = await new SignJWT({ sid: customerId }).setProtectedHeader({ alg: "HS256" })
    .setSubject(customerId).setIssuer("sheetal-api").setAudience("sheetal-client")
    .setIssuedAt().setExpirationTime("5m").sign(new TextEncoder().encode(process.env.JWT_SECRET));
  const headers = {
    origin: "http://localhost:3000",
    "content-type": "application/json",
    cookie: `sheetal_access=${token}; sheetal_csrf=reviews-test`,
    "x-csrf-token": "reviews-test",
  };
  const eligibility = () => fetch(`${base}/eligibility?productId=${productId}`, { headers });
  const submit = (body: unknown, auth = true) => fetch(base, {
    method: "POST",
    headers: auth ? headers : { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const change = (status: string) => fetch(`${base}/${reviewId}/moderation`, {
    method: "PATCH", headers, body: JSON.stringify({ status }),
  });
  const body = { productId, orderItemId: itemId, rating: 5, body: "A lovely product." };
  const lookup = () => fetch(`${base}/moderation/eligible-purchases?orderNumber=ORDER-1`, { headers });
  const adminSubmit = (input: unknown) => fetch(`${base}/moderation`, { method: "POST", headers, body: JSON.stringify(input) });
  const edit = (input: unknown) => fetch(`${base}/${reviewId}/content`, { method: "PATCH", headers, body: JSON.stringify(input) });
  try {
    assert.equal((await fetch(`${base}/eligibility?productId=${productId}`)).status, 401);
    assert.equal((await submit(body, false)).status, 401);
    assert.deepEqual((await (await eligibility()).json()).data, { kind: "purchase_required" });
    assert.equal((await submit(body)).status, 403);
    delivered = true;
    cancelled = true;
    assert.deepEqual((await (await eligibility()).json()).data, { kind: "purchase_required" });
    assert.equal((await submit(body)).status, 403);
    cancelled = false;
    const eligible = await eligibility();
    assert.equal(eligible.headers.get("cache-control"), "no-store");
    assert.deepEqual((await eligible.json()).data, { kind: "eligible", orderItemId: itemId });
    assert.equal((await submit({ ...body, orderItemId: "55555555-5555-4555-8555-555555555555" })).status, 403);
    assert.equal((await submit({ ...body, rating: 6 })).status, 400);
    assert.equal((await submit({ ...body, body: "   " })).status, 400);
    assert.equal((await submit(body)).status, 201);
    assert.deepEqual((await (await eligibility()).json()).data, { kind: "already_reviewed", status: "PENDING" });
    const duplicate = await submit(body);
    assert.equal(duplicate.status, 409);
    assert.equal((await duplicate.json()).error.code, "REVIEW_ALREADY_SUBMITTED");
    const publicReviews = async () => (await (await fetch(`${base}?productId=${productId}`)).json()).data as unknown[];
    assert.equal((await publicReviews()).length, 0);
    assert.equal((await fetch(`${base}/moderation`, { headers })).status, 403);
    assert.equal((await change("PUBLISHED")).status, 403);
    permissions = ["reviews.read"];
    assert.equal((await fetch(`${base}/moderation`, { headers })).status, 200);
    assert.equal((await change("PUBLISHED")).status, 403);
    permissions.push("reviews.write");
    assert.equal((await change("PENDING")).status, 400);
    assert.equal((await change("PUBLISHED")).status, 200);
    assert.equal((await publicReviews()).length, 1);
    assert.equal((await change("REJECTED")).status, 200);
    assert.equal((await publicReviews()).length, 0);
    assert.deepEqual((await (await eligibility()).json()).data, { kind: "already_reviewed", status: "REJECTED" });

    record = null;
    permissions = ["reviews.read"];
    assert.equal((await lookup()).status, 403);
    assert.equal((await adminSubmit(body)).status, 403);
    assert.equal((await edit(body)).status, 403);
    permissions.push("reviews.write");
    delivered = false;
    assert.deepEqual((await (await lookup()).json()).data, []);
    assert.equal((await adminSubmit(body)).status, 403);
    delivered = true;
    cancelled = true;
    assert.deepEqual((await (await lookup()).json()).data, []);
    assert.equal((await adminSubmit(body)).status, 403);
    cancelled = false;
    const lookupResponse = await lookup();
    assert.equal(lookupResponse.headers.get("cache-control"), "no-store");
    assert.equal((await lookupResponse.json()).data[0].id, itemId);
    assert.equal((await adminSubmit({ ...body, rating: 0 })).status, 400);
    assert.equal((await adminSubmit({ ...body, body: "  " })).status, 400);
    assert.equal((await adminSubmit({ ...body, orderItemId: "55555555-5555-4555-8555-555555555555" })).status, 403);
    assert.equal((await adminSubmit(body)).status, 201);
    assert.equal((await adminSubmit(body)).status, 409);
    assert.equal((await publicReviews()).length, 0);
    assert.equal((await edit({ rating: 4 })).status, 400);
    assert.equal((await edit({ rating: 3, title: "Updated" })).status, 200);
    assert.equal(audits[0].action, "review.admin_create");
    assert.equal(audits[0].actorUserId, customerId);
    assert.deepEqual(audits[1].before, { rating: 5, title: null, body: "A lovely product." });
    assert.deepEqual(audits[1].after, { rating: 3, title: "Updated", body: null });
    assert.equal((await change("PUBLISHED")).status, 200);
    assert.equal((await edit({ rating: 1, title: "Too late" })).status, 409);
    const published = await publicReviews() as { rating: number; title: string; body: string | null }[];
    assert.equal(published[0].rating, 3);
    assert.equal(published[0].title, "Updated");
    assert.equal(published[0].body, null);
  } finally {
    server.close();
    server.closeAllConnections();
    Reflect.set(prisma.user, "findFirst", originals.auth);
    Reflect.set(prisma.orderItem, "findFirst", originals.item);
    Reflect.set(prisma.orderItem, "findMany", originals.items);
    Reflect.set(prisma.review, "findUnique", originals.findUnique);
    Reflect.set(prisma.review, "findFirst", originals.findFirst);
    Reflect.set(prisma.review, "create", originals.create);
    Reflect.set(prisma.review, "findMany", originals.findMany);
    Reflect.set(prisma.review, "count", originals.count);
    Reflect.set(prisma.review, "update", originals.update);
    Reflect.set(prisma.review, "updateMany", originals.updateMany);
    Reflect.set(prisma.auditLog, "create", originals.audit);
    Reflect.set(prisma, "$transaction", originals.transaction);
    for (const address of ["127.0.0.1", "::ffff:127.0.0.1"]) apiRateLimit.resetKey(ipKeyGenerator(address));
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
    if (previousLogLevel === undefined) delete process.env.LOG_LEVEL;
    else process.env.LOG_LEVEL = previousLogLevel;
  }
});
