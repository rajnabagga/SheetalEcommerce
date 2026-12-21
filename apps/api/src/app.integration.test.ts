import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { after, before, test } from "node:test";
import type { Express } from "express";
import { SignJWT } from "jose";
import { Prisma, type Appointment } from "@prisma/client";
import { ipKeyGenerator } from "express-rate-limit";
import sharp from "sharp";
import { prisma } from "./lib/prisma.js";
import { defaultFooter } from "./modules/settings/footer.js";
import { defaultTopInfoBanner } from "./modules/banners/top-info-banner.js";
import { apiRateLimit, appointmentRateLimit, authRateLimit } from "./middleware/rate-limit.js";

let server: Server;
let baseUrl: string;
let app: Express;

before(async () => {
  process.env.LOG_LEVEL = "silent";
  ({ app } = await import("./app.js"));
  server = app.listen(0);
  await once(server, "listening");
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

after(async () => {
  server.close();
  server.closeAllConnections();
});

test("liveness endpoint returns a request id and service status", async () => {
  const response = await fetch(`${baseUrl}/health/live`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("x-request-id") ?? "", /^[\w-]{8,120}$/);
  assert.deepEqual(await response.json(), { status: "ok", service: "api" });
});

test("signed-out refreshes do not exhaust the authentication rate limit", async () => {
  const key = ipKeyGenerator("127.0.0.1");
  const originalTransaction = prisma.$transaction;
  await authRateLimit.resetKey(key);
  Reflect.set(prisma, "$transaction", async () => ({ state: "invalid" }));
  const refresh = (cookie: string) => fetch(`${baseUrl}/api/v1/auth/refresh`, {
    method: "POST",
    headers: { origin: "http://localhost:3000", cookie, "x-csrf-token": "test-csrf" },
  });
  try {
    for (let i = 0; i < 12; i++) {
      const response = await refresh("sheetal_csrf=test-csrf");
      assert.equal(response.status, 401);
      assert.equal(((await response.json()) as { error: { code: string } }).error.code, "SESSION_INVALID");
    }
    for (let i = 0; i < 10; i++) {
      assert.equal((await refresh("sheetal_refresh=invalid; sheetal_csrf=test-csrf")).status, 401);
    }
    assert.equal((await refresh("sheetal_refresh=invalid; sheetal_csrf=test-csrf")).status, 429);
    assert.equal((await refresh("sheetal_csrf=test-csrf")).status, 401);
  } finally {
    Reflect.set(prisma, "$transaction", originalTransaction);
    await authRateLimit.resetKey(key);
    await apiRateLimit.resetKey(key);
  }
});

test("appointments persist requests, enforce review permissions and safely retry admin and decision emails", async () => {
  const previousEnv = Object.fromEntries(
    ["JWT_SECRET", "RESEND_API_KEY", "EMAIL_FROM", "APPOINTMENTS_ADMIN_EMAIL"].map((key) => [key, process.env[key]]),
  );
  const secret = "isolated-appointments-test-secret-123456789";
  Object.assign(process.env, {
    JWT_SECRET: secret, RESEND_API_KEY: "test-key",
    EMAIL_FROM: "sender@example.invalid", APPOINTMENTS_ADMIN_EMAIL: "appointments@example.invalid",
  });
  const originalFetch = globalThis.fetch;
  const originals = {
    auth: prisma.user.findFirst, transaction: prisma.$transaction,
    upsert: prisma.appointment.upsert, find: prisma.appointment.findUniqueOrThrow,
    list: prisma.appointment.findMany, count: prisma.appointment.count,
    update: prisma.appointment.update, updateMany: prisma.appointment.updateMany,
  };
  const records = new Map<string, Appointment>();
  const emails: { to: string; subject: string; text: string; html: string; key: string }[] = [];
  let emailFailure = false;
  let permissions = ["appointments.read", "appointments.write"];
  const userId = "00000000-0000-4000-8000-000000000001";
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: userId, email: "admin@example.invalid",
    roles: [{ role: { key: "TEST", permissions: permissions.map((key) => ({ permission: { key } })) } }],
  }));
  Reflect.set(prisma.appointment, "upsert", async ({ create }: { create: Appointment }) => {
    const existing = [...records.values()].find((item) => item.submissionKey === create.submissionKey);
    if (existing) return existing;
    const record: Appointment = {
      ...create, id: `00000000-0000-4000-8000-${String(records.size + 10).padStart(12, "0")}`,
      status: "PENDING", decidedAt: null, adminEmailRecipient: null, adminEmailStatus: "QUEUED",
      adminEmailError: null, customerEmailStatus: null, customerEmailError: null,
      createdAt: new Date(), updatedAt: new Date(),
    };
    records.set(record.id, record);
    return record;
  });
  function getRecord(id: string) {
    const record = records.get(id);
    assert.ok(record, "Expected the appointment to exist.");
    return record;
  }
  Reflect.set(prisma.appointment, "findUniqueOrThrow", async ({ where }: { where: { id: string } }) => getRecord(where.id));
  Reflect.set(prisma.appointment, "updateMany", async ({ where, data }: {
    where: { id: string; status?: string; adminEmailRecipient?: null; adminEmailStatus?: { not: string }; customerEmailStatus?: { not: string } };
    data: Partial<Appointment>;
  }) => {
    const record = getRecord(where.id);
    if (where.status && record.status !== where.status) return { count: 0 };
    if ("adminEmailRecipient" in where && record.adminEmailRecipient !== null) return { count: 0 };
    if (where.adminEmailStatus?.not === record.adminEmailStatus || where.customerEmailStatus?.not === record.customerEmailStatus) return { count: 0 };
    records.set(record.id, { ...record, ...data });
    return { count: 1 };
  });
  Reflect.set(prisma.appointment, "update", async ({ where, data }: { where: { id: string }; data: Partial<Appointment> }) => {
    const record = { ...getRecord(where.id), ...data };
    records.set(record.id, record);
    return record;
  });
  Reflect.set(prisma.appointment, "findMany", async (input: { where: unknown; skip: number; take: number }) => {
    assert.deepEqual(input.where, { status: "PENDING", OR: ["name", "email", "contact", "city"].map((field) => ({ [field]: { contains: "Test", mode: "insensitive" } })) });
    assert.equal(input.skip, 0);
    assert.equal(input.take, 20);
    return [...records.values()];
  });
  Reflect.set(prisma.appointment, "count", async () => records.size);
  Reflect.set(prisma, "$transaction", async (operations: Promise<unknown>[]) => Promise.all(operations));
  globalThis.fetch = async (input, init) => {
    if (input === "https://api.resend.com/emails") {
      const email = JSON.parse(String(init?.body)) as Omit<(typeof emails)[number], "key">;
      emails.push({ ...email, key: new Headers(init?.headers).get("Idempotency-Key") ?? "" });
      return Response.json(emailFailure ? { message: "Unavailable" } : { id: "email-test" }, { status: emailFailure ? 503 : 200 });
    }
    return originalFetch(input, init);
  };
  try {
    const url = `${baseUrl}/api/v1/appointments`;
    const details = {
      submissionKey: "11111111-1111-4111-8111-111111111111",
      name: "<Test Customer>", email: "TEST@example.invalid", contact: "+91 98765 43210",
      address: "123 Example Street", city: "Test City", pincode: "121003",
      requirement: "<script>alert('test')</script>",
      status: "ACCEPTED", adminEmailRecipient: "attacker@example.invalid",
    };
    const submit = (body: unknown) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    assert.equal((await submit({ ...details, pincode: "abc" })).status, 400);
    assert.equal(records.size, 0);
    const created = await submit(details);
    assert.equal(created.status, 201);
    const createdBody = await created.json() as { data: { id: string; status: string; adminEmailStatus: string } };
    const firstId = createdBody.data.id;
    assert.deepEqual(Object.keys(createdBody.data).sort(), ["adminEmailStatus", "id", "status"]);
    assert.equal(createdBody.data.status, "PENDING");
    assert.equal(createdBody.data.adminEmailStatus, "SENT");
    assert.equal(emails[0].to, "appointments@example.invalid");
    assert.match(emails[0].text, /123 Example Street/);
    assert.match(emails[0].html, /&lt;script&gt;/);
    assert.equal(emails[0].html.includes("<script>"), false);
    assert.equal((await submit(details)).status, 201);
    assert.equal(records.size, 1);
    assert.equal(emails.length, 1);
    assert.equal((await submit({ ...details, name: "Different Customer" })).status, 409);

    delete process.env.APPOINTMENTS_ADMIN_EMAIL;
    const failedAdmin = await submit({ ...details, submissionKey: "22222222-2222-4222-8222-222222222222", requirement: "" });
    const failedAdminBody = await failedAdmin.json() as { data: { id: string; adminEmailStatus: string } };
    assert.equal(failedAdmin.status, 201);
    assert.equal(failedAdminBody.data.adminEmailStatus, "FAILED");
    const secondId = failedAdminBody.data.id;
    assert.equal(getRecord(secondId).adminEmailError, "APPOINTMENTS_EMAIL_NOT_CONFIGURED");
    assert.equal((await submit(details)).status, 429);

    const token = await new SignJWT({ sid: userId }).setProtectedHeader({ alg: "HS256" }).setSubject(userId)
      .setIssuer("sheetal-api").setAudience("sheetal-client").setIssuedAt().setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = { origin: "http://localhost:3001", "content-type": "application/json",
      cookie: `sheetal_access=${token}; sheetal_csrf=appointments-test`, "x-csrf-token": "appointments-test" };
    const change = (id: string, status: string) => fetch(`${url}/${id}`, { method: "PATCH", headers, body: JSON.stringify({ status }) });
    const retry = (id: string, kind: string) => fetch(`${url}/${id}/retry-email`, { method: "POST", headers, body: JSON.stringify({ kind }) });
    assert.equal((await fetch(url)).status, 401);
    permissions = [];
    assert.equal((await fetch(url, { headers })).status, 403);
    assert.equal((await change(firstId, "ACCEPTED")).status, 403);
    permissions = ["appointments.read"];
    const list = await fetch(`${url}?status=PENDING&search=Test`, { headers });
    assert.equal(list.status, 200);
    assert.equal(((await list.json()) as { meta: { total: number } }).meta.total, 2);
    assert.equal((await change(firstId, "ACCEPTED")).status, 403);
    assert.equal((await retry(secondId, "admin")).status, 403);
    permissions.push("appointments.write");
    assert.equal((await change(firstId, "PENDING")).status, 400);
    assert.equal((await retry(firstId, "customer")).status, 409);
    assert.equal(getRecord(firstId).status, "PENDING");

    emailFailure = true;
    assert.equal((await change(firstId, "ACCEPTED")).status, 200);
    assert.equal(getRecord(firstId).status, "ACCEPTED");
    assert.ok(getRecord(firstId).decidedAt);
    assert.equal(getRecord(firstId).customerEmailStatus, "FAILED");
    const failedEmailKey = emails.at(-1)!.key;
    assert.equal(emails.at(-1)!.to, "test@example.invalid");
    assert.match(emails.at(-1)!.subject, /accepted/);
    assert.equal((await change(firstId, "REJECTED")).status, 409);
    assert.equal(getRecord(firstId).status, "ACCEPTED");
    emailFailure = false;
    assert.equal((await retry(firstId, "customer")).status, 200);
    assert.equal(getRecord(firstId).customerEmailStatus, "SENT");
    assert.equal(getRecord(firstId).customerEmailError, null);
    assert.equal(emails.at(-1)!.key, failedEmailKey);
    const sentCount = emails.length;
    assert.equal((await change(firstId, "ACCEPTED")).status, 200);
    assert.equal((await retry(firstId, "customer")).status, 200);
    assert.equal(emails.length, sentCount, "Already-sent decisions must not be sent again.");
    process.env.APPOINTMENTS_ADMIN_EMAIL = "appointments@example.invalid";
    assert.equal((await retry(secondId, "admin")).status, 200);
    assert.equal(getRecord(secondId).adminEmailStatus, "SENT");
    assert.equal((await change(secondId, "REJECTED")).status, 200);
    assert.equal(getRecord(secondId).status, "REJECTED");
    assert.equal(getRecord(secondId).customerEmailStatus, "SENT");
    assert.match(emails.at(-1)!.subject, /rejected/);
    assert.equal((await retry(secondId, "invalid")).status, 400);
  } finally {
    globalThis.fetch = originalFetch;
    for (const address of ["127.0.0.1", "::ffff:127.0.0.1"]) {
      apiRateLimit.resetKey(ipKeyGenerator(address));
      appointmentRateLimit.resetKey(ipKeyGenerator(address));
    }
    Reflect.set(prisma.user, "findFirst", originals.auth);
    Reflect.set(prisma, "$transaction", originals.transaction);
    Reflect.set(prisma.appointment, "upsert", originals.upsert);
    Reflect.set(prisma.appointment, "findUniqueOrThrow", originals.find);
    Reflect.set(prisma.appointment, "findMany", originals.list);
    Reflect.set(prisma.appointment, "count", originals.count);
    Reflect.set(prisma.appointment, "update", originals.update);
    Reflect.set(prisma.appointment, "updateMany", originals.updateMany);
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("dashboard analytics validates dates and returns daily and previous-period totals", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-dashboard-test-secret-123456789";
  process.env.JWT_SECRET = secret;
  const originals = {
    user: prisma.user.findFirst,
    query: prisma.$queryRaw,
    products: prisma.product.count,
    inventory: prisma.inventory.count,
    setting: prisma.storeSetting.findUnique,
    orders: prisma.order.findMany,
    newUsers: prisma.user.findMany,
    reviews: prisma.review.findMany,
  };
  const userId = "00000000-0000-4000-8000-000000000001";
  let canRead = true;
  let canViewDetails = false;
  let canViewReviews = false;
  let reviewCount = 0;
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: userId, email: "admin@example.invalid",
    roles: [{ role: { key: "TEST", permissions: canRead ? [
      { permission: { key: "dashboard.read" } },
      ...(canViewDetails ? ["customers.read", "orders.read", "catalog.read"].map((key) => ({ permission: { key } })) : []),
      ...(canViewReviews ? [{ permission: { key: "reviews.read" } }] : []),
    ] : [] } }],
  }));
  Reflect.set(prisma, "$queryRaw", async (query: TemplateStringsArray, start: Date, end: Date) => {
    if (query.join("").includes("FROM inventory")) return [{ count: 5n }];
    assert.equal(end.toISOString(), "2026-01-03T00:00:00.000Z");
    if (query.join("").includes("FROM order_items")) {
      assert.equal(start.toISOString(), "2026-01-01T00:00:00.000Z");
      return [{ id: "product-1", name: "Shirt", image: null, units: 3n, revenue: new Prisma.Decimal("20.25") }];
    }
    assert.equal(start.toISOString(), "2025-12-30T00:00:00.000Z");
    if (query.join("").includes("FROM orders")) {
      return [
        { day: "2025-12-31", revenue: new Prisma.Decimal("10.50"), orders: 1n, pending: 0n },
        { day: "2026-01-01", revenue: new Prisma.Decimal("20.25"), orders: 2n, pending: 1n },
      ];
    }
    return [{ day: "2026-01-02", users: 3n }];
  });
  Reflect.set(prisma.product, "count", async () => 4);
  Reflect.set(prisma.inventory, "count", async () => 5);
  Reflect.set(prisma.storeSetting, "findUnique", async () => null);
  Reflect.set(prisma.order, "findMany", async (query: { where: unknown; select: Record<string, unknown> }) => {
    assert.deepEqual(query.where, { createdAt: { gte: new Date("2026-01-01T00:00:00Z"), lt: new Date("2026-01-03T00:00:00Z") } });
    assert.equal("shippingAddressSnapshot" in query.select, canViewDetails);
    return [{
      id: "order-1", orderNumber: "ORD-1", status: "PROCESSING", grandTotal: new Prisma.Decimal("20.25"),
      ...(canViewDetails ? { shippingAddressSnapshot: { recipientName: "Test buyer", phone: "private" }, user: { firstName: "Test", lastName: "User" } } : {}),
    }];
  });
  Reflect.set(prisma.user, "findMany", async (query: { where: unknown }) => {
    assert.equal(canViewDetails, true);
    assert.deepEqual(query.where, { deletedAt: null, status: "ACTIVE", createdAt: { gte: new Date("2026-01-01T00:00:00Z"), lt: new Date("2026-01-03T00:00:00Z") } });
    return [{ id: "user-1", firstName: "Test", lastName: "User", createdAt: new Date("2026-01-02T00:00:00Z") }];
  });
  Reflect.set(prisma.review, "findMany", async (query: {
    where: unknown; orderBy: unknown; take: number;
    select: { user: { select: Record<string, unknown> } };
  }) => {
    assert.equal(canViewReviews, true);
    assert.deepEqual(query.where, { status: "PUBLISHED", deletedAt: null, createdAt: { gte: new Date("2026-01-01T00:00:00Z"), lt: new Date("2026-01-03T00:00:00Z") } });
    assert.deepEqual(query.orderBy, [{ rating: "desc" }, { createdAt: "desc" }, { id: "desc" }]);
    assert.equal(query.take, 5);
    assert.equal("lastName" in query.select.user.select, canViewDetails);
    return reviewCount ? [{ id: "review-1", rating: 5, title: null, body: "Great", product: { name: "Shirt" }, user: { firstName: "Test", ...(canViewDetails ? { lastName: "User" } : {}) } }] : [];
  });
  try {
    const token = await new SignJWT({ sid: userId }).setProtectedHeader({ alg: "HS256" }).setSubject(userId)
      .setIssuer("sheetal-api").setAudience("sheetal-client").setIssuedAt().setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = { cookie: `sheetal_access=${token}` };
    const url = `${baseUrl}/api/v1/dashboard/analytics?from=2026-01-01&to=2026-01-02`;
    assert.equal((await fetch(url)).status, 401);
    canRead = false;
    assert.equal((await fetch(url, { headers })).status, 403);
    canRead = true;
    const response = await fetch(url, { headers });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { data: {
      current: { revenue: "20.25", orders: 2, pending: 1, users: 3 },
      previous: { revenue: "10.5", orders: 1, pending: 0, users: 0 },
      series: [
        { day: "2026-01-01", revenue: "20.25", orders: 2, pending: 1, users: 0 },
        { day: "2026-01-02", revenue: "0", orders: 0, pending: 0, users: 3 },
      ],
      totalProducts: 4, lowStockProducts: 5,
      recentOrders: [{ id: "order-1", orderNumber: "ORD-1", status: "PROCESSING", grandTotal: "20.25" }],
      newUsers: null,
      topProducts: [{ id: "product-1", name: "Shirt", image: null, units: 3, revenue: "20.25" }],
      topReviews: null,
      permissions: { canViewCustomers: false, canViewOrders: false, canViewProducts: false },
    } });
    canViewReviews = true;
    const emptyReviews = await fetch(url, { headers });
    assert.equal(emptyReviews.status, 200);
    assert.deepEqual(((await emptyReviews.json()) as { data: { topReviews: unknown } }).data.topReviews, []);
    reviewCount = 1;
    const limitedReview = await fetch(url, { headers });
    assert.deepEqual(((await limitedReview.json()) as { data: { topReviews: unknown } }).data.topReviews, [
      { id: "review-1", rating: 5, title: null, body: "Great", productName: "Shirt", reviewerName: "Test" },
    ]);
    canViewDetails = true;
    const permitted = await fetch(url, { headers });
    assert.equal(permitted.status, 200);
    const permittedBody = await permitted.json() as { data: { newUsers: unknown; permissions: unknown; recentOrders: unknown; topReviews: unknown } };
    assert.deepEqual(permittedBody.data.newUsers, [{ id: "user-1", firstName: "Test", lastName: "User", createdAt: "2026-01-02T00:00:00.000Z" }]);
    assert.deepEqual(permittedBody.data.permissions, { canViewCustomers: true, canViewOrders: true, canViewProducts: true });
    assert.deepEqual(permittedBody.data.recentOrders, [{ id: "order-1", orderNumber: "ORD-1", status: "PROCESSING", grandTotal: "20.25", customerName: "Test buyer" }]);
    assert.deepEqual(permittedBody.data.topReviews, [{ id: "review-1", rating: 5, title: null, body: "Great", productName: "Shirt", reviewerName: "Test User" }]);
    for (const dates of ["from=2026-02-30&to=2026-03-01", "from=2026-01-02&to=2026-01-01", "from=2025-01-01&to=2026-01-02"]) {
      assert.equal((await fetch(`${baseUrl}/api/v1/dashboard/analytics?${dates}`, { headers })).status, 400);
    }
  } finally {
    Reflect.set(prisma.user, "findFirst", originals.user);
    Reflect.set(prisma, "$queryRaw", originals.query);
    Reflect.set(prisma.product, "count", originals.products);
    Reflect.set(prisma.inventory, "count", originals.inventory);
    Reflect.set(prisma.storeSetting, "findUnique", originals.setting);
    Reflect.set(prisma.order, "findMany", originals.orders);
    Reflect.set(prisma.user, "findMany", originals.newUsers);
    Reflect.set(prisma.review, "findMany", originals.reviews);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("dashboard report details enforce permissions, dates and cursor pagination", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-dashboard-report-test-secret-123456";
  process.env.JWT_SECRET = secret;
  const originals = { auth: prisma.user.findFirst, orders: prisma.order.findMany, users: prisma.user.findMany };
  const userId = "00000000-0000-4000-8000-000000000001";
  const ids = Array.from({ length: 101 }, (_, index) =>
    `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`);
  let permissions = ["dashboard.read"];
  let orderQueries = 0;
  let customerQueries = 0;
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: userId, email: null,
    roles: [{ role: { key: "TEST", permissions: permissions.map((key) => ({ permission: { key } })) } }],
  }));
  Reflect.set(prisma.order, "findMany", async (query: { where: { createdAt: unknown; id?: unknown }; take: number }) => {
    orderQueries++;
    assert.deepEqual(query.where.createdAt, { gte: new Date("2026-01-01T00:00:00Z"), lt: new Date("2026-01-03T00:00:00Z") });
    assert.equal(query.take, 101);
    if (query.where.id) assert.deepEqual(query.where.id, { gt: ids[99] });
    const selected = query.where.id ? ids.slice(100) : ids;
    return selected.map((id) => ({
      id, orderNumber: id, createdAt: new Date("2026-01-01T00:00:00Z"), status: "PENDING",
      grandTotal: new Prisma.Decimal("19.99"), currency: "INR",
      shippingAddressSnapshot: { recipientName: "Buyer", phone: "not exported" },
      user: null, items: [],
    }));
  });
  Reflect.set(prisma.user, "findMany", async (query: { where: Record<string, unknown> }) => {
    customerQueries++;
    assert.equal(query.where.status, "ACTIVE");
    assert.equal(query.where.deletedAt, null);
    return [{ id: ids[0], firstName: "Test", lastName: "User", email: null, phone: null, createdAt: new Date("2026-01-02T00:00:00Z") }];
  });
  try {
    const token = await new SignJWT({ sid: userId }).setProtectedHeader({ alg: "HS256" }).setSubject(userId)
      .setIssuer("sheetal-api").setAudience("sheetal-client").setIssuedAt().setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = { cookie: `sheetal_access=${token}` };
    const url = `${baseUrl}/api/v1/dashboard/report-details?from=2026-01-01&to=2026-01-02`;
    assert.equal((await fetch(`${url}&kind=orders`)).status, 401);
    assert.equal((await fetch(`${url}&kind=orders`, { headers })).status, 403);
    assert.equal((await fetch(`${url}&kind=customers`, { headers })).status, 403);
    assert.equal(orderQueries, 0);
    assert.equal(customerQueries, 0);
    permissions.push("orders.read");
    assert.equal((await fetch(`${url}&kind=orders&after=invalid`, { headers })).status, 400);
    assert.equal((await fetch(`${baseUrl}/api/v1/dashboard/report-details?from=2026-02-30&to=2026-03-01&kind=orders`, { headers })).status, 400);
    const first = await fetch(`${url}&kind=orders`, { headers });
    assert.equal(first.status, 200);
    assert.equal(first.headers.get("cache-control"), "private, no-store");
    const firstBody = await first.json() as { data: { rows: Record<string, unknown>[]; next: string } };
    assert.equal(firstBody.data.rows.length, 100);
    assert.equal(firstBody.data.next, ids[99]);
    assert.equal(firstBody.data.rows[0].customerName, "Buyer");
    assert.equal("shippingAddressSnapshot" in firstBody.data.rows[0], false);
    const last = await fetch(`${url}&kind=orders&after=${firstBody.data.next}`, { headers });
    const lastBody = await last.json() as { data: { rows: unknown[]; next: string | null } };
    assert.equal(lastBody.data.rows.length, 1);
    assert.equal(lastBody.data.next, null);
    assert.equal((await fetch(`${url}&kind=customers`, { headers })).status, 403);
    permissions.push("customers.read");
    const customers = await fetch(`${url}&kind=customers`, { headers });
    assert.equal(customers.status, 200);
    assert.equal(((await customers.json()) as { data: { rows: unknown[] } }).data.rows.length, 1);
    permissions = ["orders.read", "customers.read"];
    assert.equal((await fetch(`${url}&kind=orders`, { headers })).status, 403);
  } finally {
    Reflect.set(prisma.user, "findFirst", originals.auth);
    Reflect.set(prisma.order, "findMany", originals.orders);
    Reflect.set(prisma.user, "findMany", originals.users);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("order summary requires permission and aggregates the requested date range", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-order-summary-test-secret-123456";
  process.env.JWT_SECRET = secret;
  const originals = {
    user: prisma.user.findFirst,
    aggregate: prisma.order.aggregate,
    groupBy: prisma.order.groupBy,
  };
  let canRead = true;
  const userId = "00000000-0000-4000-8000-000000000001";
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: userId,
    email: "admin@example.invalid",
    roles: [{ role: { key: "TEST", permissions: canRead ? [{ permission: { key: "orders.read" } }] : [] } }],
  }));
  Reflect.set(prisma.order, "aggregate", async (query: { where: unknown }) => {
    assert.deepEqual(query.where, {
      createdAt: { gte: new Date("2026-01-01T00:00:00Z"), lt: new Date("2027-01-01T00:00:00Z") },
      status: { notIn: ["CANCELLED", "REFUNDED"] },
    });
    return { _sum: { grandTotal: new Prisma.Decimal("123.45") } };
  });
  Reflect.set(prisma.order, "groupBy", async (query: { where: unknown }) => {
    assert.deepEqual(query.where, { createdAt: { gte: new Date("2026-01-01T00:00:00Z"), lt: new Date("2027-01-01T00:00:00Z") } });
    return [{ status: "PROCESSING", _count: { _all: 2 } }, { status: "SHIPPED", _count: { _all: 1 } }];
  });
  try {
    const token = await new SignJWT({ sid: userId })
      .setProtectedHeader({ alg: "HS256" }).setSubject(userId)
      .setIssuer("sheetal-api").setAudience("sheetal-client")
      .setIssuedAt().setExpirationTime("5m").sign(new TextEncoder().encode(secret));
    const headers = { cookie: `sheetal_access=${token}` };
    const url = `${baseUrl}/api/v1/orders/summary?from=2026-01-01T00%3A00%3A00Z&to=2027-01-01T00%3A00%3A00Z`;
    assert.equal((await fetch(url)).status, 401);
    canRead = false;
    assert.equal((await fetch(url, { headers })).status, 403);
    canRead = true;
    const response = await fetch(url, { headers });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { data: { revenue: "123.45", statuses: { PROCESSING: 2, SHIPPED: 1 } } });
    assert.equal((await fetch(`${baseUrl}/api/v1/orders/summary?from=2027-01-01&to=2026-01-01`, { headers })).status, 400);
  } finally {
    Reflect.set(prisma.user, "findFirst", originals.user);
    Reflect.set(prisma.order, "aggregate", originals.aggregate);
    Reflect.set(prisma.order, "groupBy", originals.groupBy);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("category navigation returns all active categories in a lightweight ordered list", async () => {
  const originalFindMany = prisma.category.findMany;
  const categories = [
    {
      id: "parent",
      name: "Parent",
      slug: "parent",
      parentId: null,
      tags: [{ id: "tag", groupName: "Fabric", label: "Cotton" }],
    },
    { id: "child", name: "Child", slug: "child", parentId: "parent", tags: [] },
  ];
  Reflect.set(prisma.category, "findMany", async (query: unknown) => {
    assert.deepEqual(query, {
      where: { isActive: true, deletedAt: null },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }, { id: "asc" }],
      select: {
        id: true,
        name: true,
        slug: true,
        parentId: true,
        tags: {
          orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
          select: { id: true, groupName: true, label: true },
        },
      },
    });
    return categories;
  });
  try {
    const response = await fetch(`${baseUrl}/api/v1/categories/navigation`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { data: categories });
  } finally {
    Reflect.set(prisma.category, "findMany", originalFindMany);
  }
});

test("size charts validate dimensions, enforce permissions and protect category assignments", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-size-chart-test-secret-123456789";
  process.env.JWT_SECRET = secret;
  const originals = {
    user: prisma.user.findFirst,
    findMany: prisma.sizeChart.findMany,
    findUnique: prisma.sizeChart.findUnique,
    findUniqueOrThrow: prisma.sizeChart.findUniqueOrThrow,
    findFirst: prisma.sizeChart.findFirst,
    create: prisma.sizeChart.create,
    update: prisma.sizeChart.update,
    deleteMany: prisma.sizeChart.deleteMany,
    categoryCreate: prisma.category.create,
  };
  const userId = "00000000-0000-4000-8000-000000000001";
  const chartId = "00000000-0000-4000-8000-000000000002";
  const image = "data:image/jpeg;base64,/9j/2Q==";
  let canWrite = true;
  let exists = true;
  let assigned = true;
  let hasImage = true;
  let saved: unknown;
  let savedCategoryId: string | undefined;
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: userId,
    email: "charts@example.invalid",
    roles: [
      {
        role: {
          key: "TEST",
          permissions: [
            { permission: { key: "catalog.read" } },
            ...(canWrite ? [{ permission: { key: "catalog.write" } }] : []),
          ],
        },
      },
    ],
  }));
  Reflect.set(prisma.sizeChart, "findMany", async ({ omit }: { omit: unknown }) => {
    assert.deepEqual(omit, { measurementImage: true });
    return [{ id: chartId, name: "Tops" }];
  });
  Reflect.set(prisma.sizeChart, "findUnique", async () =>
    exists ? { id: chartId } : null,
  );
  Reflect.set(prisma.sizeChart, "findUniqueOrThrow", async () => ({
    measurementImage: image,
  }));
  Reflect.set(prisma.sizeChart, "findFirst", async ({ where }: { where: unknown }) => {
    assert.deepEqual(where, {
      id: chartId,
      categories: { some: { isActive: true, deletedAt: null } },
    });
    return assigned ? { measurementImage: hasImage ? image : null } : null;
  });
  Reflect.set(prisma.sizeChart, "create", async ({ data }: { data: unknown }) => {
    saved = data;
    return { id: chartId };
  });
  Reflect.set(prisma.sizeChart, "update", async ({ data }: { data: unknown }) => {
    saved = data;
    return { id: chartId };
  });
  Reflect.set(prisma.sizeChart, "deleteMany", async () => ({
    count: exists && !assigned ? 1 : 0,
  }));
  Reflect.set(
    prisma.category,
    "create",
    async ({ data }: { data: { sizeChartId: string } }) => {
      savedCategoryId = data.sizeChartId;
      return { id: userId };
    },
  );
  try {
    const token = await new SignJWT({ sid: userId })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(userId)
      .setIssuer("sheetal-api")
      .setAudience("sheetal-client")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = {
      "content-type": "application/json",
      origin: "http://localhost:3001",
      cookie: `sheetal_access=${token}; sheetal_csrf=chart-test`,
      "x-csrf-token": "chart-test",
    };
    const chart = {
      name: " Tops ",
      columns: ["Size", "Waist"],
      rows: [
        ["S", "32-34"],
        ["M", "35.5"],
      ],
    };
    assert.equal((await fetch(`${baseUrl}/api/v1/size-charts`)).status, 401);
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/size-charts`, { headers })).status,
      200,
    );
    canWrite = false;
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/size-charts`, {
          method: "POST",
          headers,
          body: JSON.stringify(chart),
        })
      ).status,
      403,
    );
    canWrite = true;
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/size-charts`, {
          method: "POST",
          headers,
          body: JSON.stringify(chart),
        })
      ).status,
      201,
    );
    assert.deepEqual(saved, { ...chart, name: "Tops" });
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/size-charts`, {
          method: "POST",
          headers,
          body: JSON.stringify({ ...chart, measurementImage: image }),
        })
      ).status,
      201,
    );
    assert.deepEqual(saved, { ...chart, name: "Tops", measurementImage: image });
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/size-charts/manage/${chartId}/measurement-image`))
        .status,
      401,
    );
    const adminImage = await fetch(
      `${baseUrl}/api/v1/size-charts/manage/${chartId}/measurement-image`,
      { headers },
    );
    assert.deepEqual(await adminImage.json(), { data: { measurementImage: image } });
    const publicImage = await fetch(
      `${baseUrl}/api/v1/size-charts/${chartId}/measurement-image`,
    );
    assert.equal(publicImage.status, 200);
    assert.match(publicImage.headers.get("content-type") ?? "", /^image\/jpeg/);
    assert.equal(
      publicImage.headers.get("cross-origin-resource-policy"),
      "cross-origin",
    );
    assert.deepEqual(
      Buffer.from(await publicImage.arrayBuffer()),
      Buffer.from([255, 216, 255, 217]),
    );
    hasImage = false;
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/size-charts/${chartId}/measurement-image`))
        .status,
      404,
    );
    hasImage = true;
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/size-charts/${chartId}`, {
          method: "PUT",
          headers,
          body: JSON.stringify({ ...chart, measurementImage: image }),
        })
      ).status,
      200,
    );
    assert.deepEqual(saved, { ...chart, name: "Tops", measurementImage: image });
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/size-charts/${chartId}`, {
          method: "PUT",
          headers,
          body: JSON.stringify(chart),
        })
      ).status,
      200,
    );
    assert.deepEqual(saved, { ...chart, name: "Tops" });
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/size-charts/${chartId}`, {
          method: "PUT",
          headers,
          body: JSON.stringify({ ...chart, measurementImage: null }),
        })
      ).status,
      200,
    );
    assert.deepEqual(saved, { ...chart, name: "Tops", measurementImage: null });
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/size-charts/${chartId}`, {
          method: "PUT",
          headers,
          body: JSON.stringify({
            ...chart,
            measurementImage: "data:image/jpeg;base64,aGVsbG8=",
          }),
        })
      ).status,
      400,
    );
    for (const invalid of [
      { ...chart, columns: ["Size", "size"] },
      { ...chart, columns: Array(9).fill("a") },
      {
        ...chart,
        rows: [
          ["S", "32"],
          ["s", "34"],
        ],
      },
      { ...chart, rows: [["S", "34-32"]] },
      { ...chart, rows: [["S"]] },
      { ...chart, rows: [["S", "0"]] },
    ]) {
      assert.equal(
        (
          await fetch(`${baseUrl}/api/v1/size-charts`, {
            method: "POST",
            headers,
            body: JSON.stringify(invalid),
          })
        ).status,
        400,
      );
    }
    const category = { name: "Tops", slug: "tops", sizeChartId: chartId };
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/categories`, {
          method: "POST",
          headers,
          body: JSON.stringify(category),
        })
      ).status,
      201,
    );
    assert.equal(savedCategoryId, chartId);
    exists = false;
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/categories`, {
          method: "POST",
          headers,
          body: JSON.stringify(category),
        })
      ).status,
      400,
    );
    exists = true;
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/size-charts/${chartId}`, {
          method: "DELETE",
          headers,
        })
      ).status,
      409,
    );
    assigned = false;
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/size-charts/${chartId}/measurement-image`))
        .status,
      404,
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/size-charts/${chartId}`, {
          method: "DELETE",
          headers,
        })
      ).status,
      204,
    );
    exists = false;
    assert.equal(
      (
        await fetch(`${baseUrl}/api/v1/size-charts/${chartId}`, {
          method: "DELETE",
          headers,
        })
      ).status,
      404,
    );
  } finally {
    Reflect.set(prisma.user, "findFirst", originals.user);
    Reflect.set(prisma.sizeChart, "findMany", originals.findMany);
    Reflect.set(prisma.sizeChart, "findUnique", originals.findUnique);
    Reflect.set(prisma.sizeChart, "findUniqueOrThrow", originals.findUniqueOrThrow);
    Reflect.set(prisma.sizeChart, "findFirst", originals.findFirst);
    Reflect.set(prisma.sizeChart, "create", originals.create);
    Reflect.set(prisma.sizeChart, "update", originals.update);
    Reflect.set(prisma.sizeChart, "deleteMany", originals.deleteMany);
    Reflect.set(prisma.category, "create", originals.categoryCreate);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("product listings use featured order by default without changing explicit sorts", async () => {
  const originals = { findMany: prisma.product.findMany, count: prisma.product.count, transaction: prisma.$transaction };
  let actualOrder: unknown;
  Reflect.set(prisma.product, "findMany", async (query: { orderBy: unknown }) => { actualOrder = query.orderBy; return []; });
  Reflect.set(prisma.product, "count", async () => 0);
  Reflect.set(prisma, "$transaction", async (queries: Promise<unknown>[]) => Promise.all(queries));
  try {
    assert.equal((await fetch(`${baseUrl}/api/v1/products`)).status, 200);
    assert.deepEqual(actualOrder, [{ sortOrder: { sort: "asc", nulls: "first" } }, { publishedAt: "desc" }, { id: "asc" }]);
    assert.equal((await fetch(`${baseUrl}/api/v1/products?sort=newest`)).status, 200);
    assert.deepEqual(actualOrder, { publishedAt: "desc" });
    assert.equal((await fetch(`${baseUrl}/api/v1/products?sort=price_asc`)).status, 200);
    assert.deepEqual(actualOrder, { price: "asc" });
  } finally {
    Reflect.set(prisma.product, "findMany", originals.findMany);
    Reflect.set(prisma.product, "count", originals.count);
    Reflect.set(prisma, "$transaction", originals.transaction);
  }
});

test("category tag filters are constrained to the requested active category", async () => {
  const originalFindMany = prisma.product.findMany;
  const originalCount = prisma.product.count;
  const originalTransaction = prisma.$transaction;
  const originalReviews = prisma.review.groupBy;
  const tagId = "00000000-0000-4000-8000-000000000001";
  Reflect.set(prisma.product, "findMany", async (query: { where: unknown }) => {
    assert.deepEqual(query.where, {
      status: "ACTIVE",
      deletedAt: null,
      categories: {
        some: { category: { slug: "saree", isActive: true, deletedAt: null } },
      },
      categoryTags: {
        some: {
          tag: {
            id: tagId,
            category: { isActive: true, deletedAt: null, slug: "saree" },
          },
        },
      },
    });
    return [{ id: "matching-product" }];
  });
  Reflect.set(prisma.product, "count", async () => 1);
  Reflect.set(prisma.review, "groupBy", async () => []);
  Reflect.set(prisma, "$transaction", async (queries: Promise<unknown>[]) =>
    Promise.all(queries),
  );
  try {
    const response = await fetch(
      `${baseUrl}/api/v1/products?category=saree&categoryTag=${tagId}`,
    );
    assert.equal(response.status, 200);
    assert.deepEqual(((await response.json()) as { data: unknown }).data, [
      { id: "matching-product", reviewSummary: { averageRating: null, count: 0 } },
    ]);
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/products?categoryTag=invalid`)).status,
      400,
    );
  } finally {
    Reflect.set(prisma.product, "findMany", originalFindMany);
    Reflect.set(prisma.product, "count", originalCount);
    Reflect.set(prisma, "$transaction", originalTransaction);
    Reflect.set(prisma.review, "groupBy", originalReviews);
  }
});

test("category filters combine variant options, available stock and published review averages", async () => {
  const originals = {
    findMany: prisma.product.findMany,
    count: prisma.product.count,
    transaction: prisma.$transaction,
    reviews: prisma.review.groupBy,
  };
  const where: Prisma.ProductWhereInput[] = [];
  let reviewMatches = true;
  Reflect.set(
    prisma.product,
    "findMany",
    async (query: { where: Prisma.ProductWhereInput }) => {
      where.push(query.where);
      return [{ id: "matching-product" }];
    },
  );
  Reflect.set(prisma.product, "count", async () => 1);
  Reflect.set(prisma, "$transaction", async (queries: Promise<unknown>[]) =>
    Promise.all(queries),
  );
  Reflect.set(
    prisma.review,
    "groupBy",
    async (query: {
      where: { status: string; deletedAt: null };
      having?: unknown;
      _count?: unknown;
    }) => {
      assert.equal(query.where.status, "PUBLISHED");
      assert.equal(query.where.deletedAt, null);
      if (query._count)
        return [
          { productId: "matching-product", _avg: { rating: 4.2 }, _count: { _all: 2 } },
        ];
      assert.deepEqual(query.having, { rating: { _avg: { gte: 4 } } });
      return reviewMatches
        ? [{ productId: "matching-product", _avg: { rating: 4.2 } }]
        : [];
    },
  );
  try {
    const response = await fetch(
      `${baseUrl}/api/v1/products?category=saree&size=S&size=M&color=Red&availability=in_stock&minRating=4`,
    );
    assert.equal(response.status, 200);
    const body = (await response.json()) as { meta: { total: number } };
    assert.equal(body.meta.total, 1);
    assert.deepEqual(where[0].id, { in: ["matching-product"] });
    assert.deepEqual(where[0].variants, {
      some: {
        isActive: true,
        deletedAt: null,
        AND: [
          {
            attributeValues: {
              some: {
                value: { in: ["S", "M"], mode: "insensitive" },
                productAttribute: { key: "size", isVariantOption: true },
              },
            },
          },
          {
            attributeValues: {
              some: {
                value: { in: ["Red"], mode: "insensitive" },
                productAttribute: { key: "color", isVariantOption: true },
              },
            },
          },
        ],
        inventory: {
          some: {
            location: { isActive: true },
            quantityOnHand: { gt: prisma.inventory.fields.quantityReserved },
          },
        },
      },
    });
    const out = await fetch(
      `${baseUrl}/api/v1/products?category=saree&size=S&availability=out_of_stock`,
    );
    assert.equal(out.status, 200);
    assert.ok(Array.isArray(where[1].AND));
    assert.equal(where[1].AND.length, 2);
    assert.deepEqual(where[1].AND, [
      {
        variants: {
          none: {
            isActive: true,
            deletedAt: null,
            AND: [
              {
                attributeValues: {
                  some: {
                    value: { in: ["S"], mode: "insensitive" },
                    productAttribute: { key: "size", isVariantOption: true },
                  },
                },
              },
            ],
            inventory: {
              some: {
                location: { isActive: true },
                quantityOnHand: { gt: prisma.inventory.fields.quantityReserved },
              },
            },
          },
        },
      },
      {
        variants: {
          some: {
            isActive: true,
            deletedAt: null,
            AND: [
              {
                attributeValues: {
                  some: {
                    value: { in: ["S"], mode: "insensitive" },
                    productAttribute: { key: "size", isVariantOption: true },
                  },
                },
              },
            ],
          },
        },
      },
    ]);
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/products?availability=out_of_stock`)).status,
      200,
    );
    assert.ok(Array.isArray(where[2].AND));
    assert.equal(where[2].AND.length, 1);
    reviewMatches = false;
    assert.equal((await fetch(`${baseUrl}/api/v1/products?minRating=4`)).status, 200);
    assert.deepEqual(where[3].id, { in: [] });
    assert.equal((await fetch(`${baseUrl}/api/v1/products?minRating=6`)).status, 400);
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/products?availability=unknown`)).status,
      400,
    );
  } finally {
    Reflect.set(prisma.product, "findMany", originals.findMany);
    Reflect.set(prisma.product, "count", originals.count);
    Reflect.set(prisma, "$transaction", originals.transaction);
    Reflect.set(prisma.review, "groupBy", originals.reviews);
  }
});

test("product ID filters intersect with stock and ratings and reject invalid requests", async () => {
  const originals = {
    findMany: prisma.product.findMany,
    count: prisma.product.count,
    transaction: prisma.$transaction,
    reviews: prisma.review.groupBy,
  };
  const id = "00000000-0000-4000-8000-000000000001";
  const otherId = "00000000-0000-4000-8000-000000000002";
  let productWhere: Prisma.ProductWhereInput | undefined;
  let ratingConditions: Prisma.ProductWhereInput[] | undefined;
  Reflect.set(prisma.product, "findMany", async (query: { where: Prisma.ProductWhereInput }) => {
    productWhere = query.where;
    return [];
  });
  Reflect.set(prisma.product, "count", async () => 0);
  Reflect.set(prisma, "$transaction", async (queries: Promise<unknown>[]) => Promise.all(queries));
  Reflect.set(prisma.review, "groupBy", async (query: { where: { product: { is: Prisma.ProductWhereInput } } }) => {
    const conditions = query.where.product.is.AND;
    ratingConditions = Array.isArray(conditions) ? [...conditions] : undefined;
    return [{ productId: otherId, _avg: { rating: 5 } }];
  });
  try {
    const response = await fetch(
      `${baseUrl}/api/v1/products?ids=${id}&ids=${otherId}&availability=out_of_stock&rating=5`,
    );
    assert.equal(response.status, 200);
    assert.ok(Array.isArray(productWhere?.AND));
    assert.equal(productWhere.AND.length, 2);
    assert.deepEqual(productWhere.AND[1], { id: { in: [id, otherId] } });
    assert.deepEqual(productWhere.id, { in: [otherId] });
    assert.deepEqual(ratingConditions, productWhere.AND);
    assert.equal(productWhere.status, "ACTIVE");
    assert.equal(productWhere.deletedAt, null);
    assert.equal((await fetch(`${baseUrl}/api/v1/products?ids=invalid`)).status, 400);
    assert.equal((await fetch(`${baseUrl}/api/v1/products?${Array(9).fill(`ids=${id}`).join("&")}`)).status, 400);
  } finally {
    Reflect.set(prisma.product, "findMany", originals.findMany);
    Reflect.set(prisma.product, "count", originals.count);
    Reflect.set(prisma, "$transaction", originals.transaction);
    Reflect.set(prisma.review, "groupBy", originals.reviews);
  }
});

test("product list includes published review summaries for the current page", async () => {
  const originals = {
    findMany: prisma.product.findMany,
    count: prisma.product.count,
    transaction: prisma.$transaction,
    reviews: prisma.review.groupBy,
  };
  Reflect.set(prisma.product, "findMany", async () => [
    { id: "rated" },
    { id: "unrated" },
  ]);
  Reflect.set(prisma.product, "count", async () => 2);
  Reflect.set(prisma, "$transaction", async (queries: Promise<unknown>[]) =>
    Promise.all(queries),
  );
  Reflect.set(
    prisma.review,
    "groupBy",
    async (query: { where: unknown; _avg: unknown; _count: unknown }) => {
      assert.deepEqual(query.where, {
        productId: { in: ["rated", "unrated"] },
        status: "PUBLISHED",
        deletedAt: null,
      });
      assert.deepEqual(query._avg, { rating: true });
      assert.deepEqual(query._count, { _all: true });
      return [{ productId: "rated", _avg: { rating: 4.25 }, _count: { _all: 4 } }];
    },
  );
  try {
    const response = await fetch(`${baseUrl}/api/v1/products?category=saree`);
    assert.equal(response.status, 200);
    assert.deepEqual(((await response.json()) as { data: unknown }).data, [
      { id: "rated", reviewSummary: { averageRating: 4.25, count: 4 } },
      { id: "unrated", reviewSummary: { averageRating: null, count: 0 } },
    ]);
  } finally {
    Reflect.set(prisma.product, "findMany", originals.findMany);
    Reflect.set(prisma.product, "count", originals.count);
    Reflect.set(prisma, "$transaction", originals.transaction);
    Reflect.set(prisma.review, "groupBy", originals.reviews);
  }
});

test("color catalog validates permissions, updates product references and blocks used colors", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-color-catalog-test-secret-123456";
  process.env.JWT_SECRET = secret;
  const originals = {
    user: prisma.user.findFirst,
    findMany: prisma.catalogColor.findMany,
    create: prisma.catalogColor.create,
    transaction: prisma.$transaction,
    query: prisma.$queryRaw,
  };
  const userId = "00000000-0000-4000-8000-000000000001";
  const colorId = "00000000-0000-4000-8000-000000000002";
  let canRead = true;
  let canWrite = true;
  let used = true;
  let videoUsed = false;
  let renamedValues = "";
  let renamedImages = "";
  let renamedVideos = "";
  let generatedNamesUpdated = false;
  let removed = false;
  const current = { id: colorId, name: "Old Red", nameKey: "old red", hex: "#AA0000" };
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: userId,
    roles: [{ role: { key: "TEST", permissions: [
      ...(canRead ? [{ permission: { key: "catalog.read" } }] : []),
      ...(canWrite ? [{ permission: { key: "catalog.write" } }] : []),
    ] } }],
  }));
  Reflect.set(prisma.catalogColor, "findMany", async () => [{ id: colorId, name: current.name, hex: current.hex }]);
  Reflect.set(prisma, "$queryRaw", async (_query: TemplateStringsArray, value: string) => [{ key: value.toLowerCase() }]);
  Reflect.set(prisma.catalogColor, "create", async ({ data }: { data: { name: string; nameKey: string; hex: string } }) => {
    assert.deepEqual(data, { name: "Test Shade", nameKey: "test shade", hex: "#AABBCC" });
    return { id: colorId, name: data.name, hex: data.hex };
  });
  const tx = {
    catalogColor: {
      findUniqueOrThrow: async () => current,
      update: async ({ data }: { data: { name: string; nameKey: string; hex: string } }) => {
        assert.deepEqual(data, { name: "New Red", nameKey: "new red", hex: "#123ABC" });
        return { id: colorId, name: data.name, hex: data.hex };
      },
      delete: async () => { removed = true; },
    },
    attributeValue: {
      updateMany: async ({ data }: { data: { value: string } }) => { renamedValues = data.value; },
      count: async () => used ? 1 : 0,
    },
    productImage: {
      updateMany: async ({ data }: { data: { color: string } }) => { renamedImages = data.color; },
      count: async () => 0,
    },
    productVideo: {
      updateMany: async ({ data }: { data: { color: string } }) => { renamedVideos = data.color; },
      count: async () => videoUsed ? 1 : 0,
    },
    $executeRaw: async () => { generatedNamesUpdated = true; },
    $queryRaw: async (_query: TemplateStringsArray, value: string) => [{ key: value.toLowerCase() }],
  };
  Reflect.set(prisma, "$transaction", async (callback: (transaction: typeof tx) => Promise<unknown>, options: { isolationLevel: string }) => {
    assert.equal(options.isolationLevel, "Serializable");
    return callback(tx);
  });
  try {
    const token = await new SignJWT({ sid: userId }).setProtectedHeader({ alg: "HS256" }).setSubject(userId)
      .setIssuer("sheetal-api").setAudience("sheetal-client").setIssuedAt().setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = {
      "content-type": "application/json",
      origin: "http://localhost:3001",
      cookie: `sheetal_access=${token}; sheetal_csrf=color-catalog-test`,
      "x-csrf-token": "color-catalog-test",
    };
    const url = `${baseUrl}/api/v1/colors`;
    assert.equal((await fetch(url)).status, 401);
    canRead = false;
    assert.equal((await fetch(url, { headers })).status, 403);
    canRead = true;
    assert.equal((await fetch(url, { headers })).status, 200);
    canWrite = false;
    assert.equal((await fetch(url, { method: "POST", headers, body: JSON.stringify({ name: "Test Shade", hex: "#aabbcc" }) })).status, 403);
    canWrite = true;
    assert.equal((await fetch(url, { method: "POST", headers, body: JSON.stringify({ name: "Test Shade", hex: "red" }) })).status, 400);
    assert.equal((await fetch(url, { method: "POST", headers, body: JSON.stringify({ name: " Test Shade ", hex: "#aabbcc" }) })).status, 201);
    const update = await fetch(`${url}/${colorId}`, { method: "PUT", headers, body: JSON.stringify({ name: "New Red", hex: "#123abc" }) });
    assert.equal(update.status, 200);
    assert.equal(renamedValues, "New Red");
    assert.equal(renamedImages, "New Red");
    assert.equal(renamedVideos, "New Red");
    assert.equal(generatedNamesUpdated, true);
    assert.equal((await fetch(`${url}/${colorId}`, { method: "DELETE", headers })).status, 409);
    assert.equal(removed, false);
    used = false;
    videoUsed = true;
    assert.equal((await fetch(`${url}/${colorId}`, { method: "DELETE", headers })).status, 409);
    videoUsed = false;
    assert.equal((await fetch(`${url}/${colorId}`, { method: "DELETE", headers })).status, 204);
    assert.equal(removed, true);
  } finally {
    Reflect.set(prisma.user, "findFirst", originals.user);
    Reflect.set(prisma.catalogColor, "findMany", originals.findMany);
    Reflect.set(prisma.catalogColor, "create", originals.create);
    Reflect.set(prisma, "$transaction", originals.transaction);
    Reflect.set(prisma, "$queryRaw", originals.query);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("category filter options come from active variants and are deduplicated", async () => {
  const original = prisma.attributeValue.findMany;
  const originalReviews = prisma.review.groupBy;
  const originalColors = prisma.catalogColor.findMany;
  Reflect.set(prisma.catalogColor, "findMany", async () => [{ name: "Red", hex: "#FF0000" }]);
  Reflect.set(
    prisma.attributeValue,
    "findMany",
    async (query: { where: Prisma.AttributeValueWhereInput }) => {
      assert.deepEqual(query.where.productAttribute, {
        key: { in: ["size", "color"] },
        isVariantOption: true,
      });
      assert.deepEqual(query.where.variant, {
        isActive: true,
        deletedAt: null,
        product: {
          status: "ACTIVE",
          deletedAt: null,
          categories: {
            some: { category: { slug: "saree", isActive: true, deletedAt: null } },
          },
        },
      });
      return [
        { productId: "one", value: "M", productAttribute: { key: "size" } },
        { productId: "one", value: "S", productAttribute: { key: "size" } },
        { productId: "one", value: "Red", productAttribute: { key: "color" } },
        { productId: "one", value: "RED", productAttribute: { key: "color" } },
        { productId: "two", value: "red", productAttribute: { key: "color" } },
      ];
    },
  );
  Reflect.set(
    prisma.review,
    "groupBy",
    async (query: {
      where: {
        status: string;
        deletedAt: null;
        product: { is: Prisma.ProductWhereInput };
      };
    }) => {
      assert.equal(query.where.status, "PUBLISHED");
      assert.equal(query.where.deletedAt, null);
      assert.equal(query.where.product.is.status, "ACTIVE");
      return [
        { productId: "one", _avg: { rating: 4.5 } },
        { productId: "two", _avg: { rating: 4.49 } },
      ];
    },
  );
  try {
    const response = await fetch(`${baseUrl}/api/v1/products/facets?category=saree`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      data: {
        sizes: ["M", "S"],
        colors: ["Red"],
        colorCounts: [{ value: "Red", count: 2, hex: "#FF0000" }],
        ratingCounts: [
          { rating: 5, count: 1 },
          { rating: 4, count: 1 },
          { rating: 3, count: 0 },
          { rating: 2, count: 0 },
          { rating: 1, count: 0 },
        ],
      },
    });
    assert.equal((await fetch(`${baseUrl}/api/v1/products/facets`)).status, 400);
  } finally {
    Reflect.set(prisma.attributeValue, "findMany", original);
    Reflect.set(prisma.review, "groupBy", originalReviews);
    Reflect.set(prisma.catalogColor, "findMany", originalColors);
  }
});

test("rating selections match rounded published-review averages", async () => {
  const originals = {
    findMany: prisma.product.findMany,
    count: prisma.product.count,
    transaction: prisma.$transaction,
    reviews: prisma.review.groupBy,
  };
  let where: Prisma.ProductWhereInput | undefined;
  Reflect.set(
    prisma.product,
    "findMany",
    async (query: { where: Prisma.ProductWhereInput }) => {
      where = query.where;
      return [];
    },
  );
  Reflect.set(prisma.product, "count", async () => 0);
  Reflect.set(prisma, "$transaction", async (queries: Promise<unknown>[]) =>
    Promise.all(queries),
  );
  Reflect.set(prisma.review, "groupBy", async () => [
    { productId: "five", _avg: { rating: 4.5 } },
    { productId: "four", _avg: { rating: 4.49 } },
    { productId: "three", _avg: { rating: 3 } },
  ]);
  try {
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/products?rating=5&rating=3`)).status,
      200,
    );
    assert.deepEqual(where?.id, { in: ["five", "three"] });
    assert.equal((await fetch(`${baseUrl}/api/v1/products?rating=0`)).status, 400);
    assert.equal((await fetch(`${baseUrl}/api/v1/products?rating=2.5`)).status, 400);
  } finally {
    Reflect.set(prisma.product, "findMany", originals.findMany);
    Reflect.set(prisma.product, "count", originals.count);
    Reflect.set(prisma, "$transaction", originals.transaction);
    Reflect.set(prisma.review, "groupBy", originals.reviews);
  }
});

test("cart quantities are limited by unreserved stock at active locations", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-cart-stock-test-secret-123456789";
  process.env.JWT_SECRET = secret;
  const id = "11111111-1111-4111-8111-111111111111";
  const originals = {
    user: prisma.user.findFirst,
    cart: prisma.cart.findFirst,
    variant: prisma.productVariant.findFirst,
    aggregate: prisma.inventory.aggregate,
    upsert: prisma.cartItem.upsert,
    item: prisma.cartItem.findFirst,
    update: prisma.cartItem.update,
  };
  let quantity = 1;
  let onHand = 5;
  Reflect.set(prisma.user, "findFirst", async () => ({ id, email: "customer@example.invalid", roles: [] }));
  Reflect.set(prisma.cart, "findFirst", async () => ({ id, items: [{ variantId: id, quantity }] }));
  Reflect.set(prisma.productVariant, "findFirst", async () => ({ id }));
  Reflect.set(prisma.inventory, "aggregate", async (query: { where: unknown }) => {
    assert.deepEqual(query.where, { variantId: id, location: { isActive: true } });
    return { _sum: { quantityOnHand: onHand, quantityReserved: 2 } };
  });
  Reflect.set(prisma.cartItem, "upsert", async ({ update }: { update: { quantity: { increment: number } } }) => {
    quantity += update.quantity.increment;
    return { id, quantity };
  });
  Reflect.set(prisma.cartItem, "findFirst", async () => ({ id, variantId: id }));
  Reflect.set(prisma.cartItem, "update", async ({ data }: { data: { quantity: number } }) => {
    quantity = data.quantity;
    return { id, quantity };
  });
  try {
    const token = await new SignJWT({ sid: id }).setProtectedHeader({ alg: "HS256" }).setSubject(id)
      .setIssuer("sheetal-api").setAudience("sheetal-client").setIssuedAt().setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = { origin: "http://localhost:3000", "content-type": "application/json",
      cookie: `sheetal_access=${token}; sheetal_csrf=cart-test`, "x-csrf-token": "cart-test" };
    const add = (count: number) => fetch(`${baseUrl}/api/v1/cart/items`, { method: "POST", headers, body: JSON.stringify({ variantId: id, quantity: count }) });
    const update = (count: number) => fetch(`${baseUrl}/api/v1/cart/items/${id}`, { method: "PATCH", headers, body: JSON.stringify({ quantity: count }) });
    const rejected = await add(3);
    assert.equal(rejected.status, 409);
    assert.match(((await rejected.json()) as { error: { message: string } }).error.message, /maximum of 3/i);
    assert.equal(quantity, 1);
    assert.equal((await add(2)).status, 201);
    assert.equal(quantity, 3);
    assert.equal((await update(4)).status, 409);
    assert.equal((await update(2)).status, 200);
    onHand = 200;
    assert.equal((await add(99)).status, 409);
    assert.equal(quantity, 2);
  } finally {
    Reflect.set(prisma.user, "findFirst", originals.user);
    Reflect.set(prisma.cart, "findFirst", originals.cart);
    Reflect.set(prisma.productVariant, "findFirst", originals.variant);
    Reflect.set(prisma.inventory, "aggregate", originals.aggregate);
    Reflect.set(prisma.cartItem, "upsert", originals.upsert);
    Reflect.set(prisma.cartItem, "findFirst", originals.item);
    Reflect.set(prisma.cartItem, "update", originals.update);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("public product stock considers only active locations and unreserved units", async () => {
  const originalFindFirst = prisma.product.findFirst;
  const originalReviewAggregate = prisma.review.aggregate;
  const originalSetting = prisma.storeSetting.findUnique;
  let productThreshold: number | null = 5;
  let globalThreshold = 3;
  Reflect.set(prisma.storeSetting, "findUnique", async () => ({ value: { threshold: globalThreshold } }));
  let reviewCount = 12;
  let productWhere: unknown;
  Reflect.set(prisma.review, "aggregate", async (query: unknown) => {
    assert.deepEqual(query, {
      where: { productId: "product", status: "PUBLISHED", deletedAt: null },
      _avg: { rating: true },
      _count: { _all: true },
    });
    return {
      _avg: { rating: reviewCount ? 4.25 : null },
      _count: { _all: reviewCount },
    };
  });
  Reflect.set(
    prisma.product,
    "findFirst",
    async (query: {
      where: unknown;
      include: {
        variants: { include: { inventory: unknown } };
        similarProducts: { where: unknown };
        categories: { include: { category: { include: { sizeChart: unknown } } } };
      };
    }) => {
      productWhere = query.where;
      assert.deepEqual(query.include.variants.include.inventory, {
        where: { location: { isActive: true } },
      });
      assert.deepEqual(query.include.similarProducts.where, {
        similarProduct: { status: "ACTIVE", deletedAt: null },
      });
      assert.deepEqual(query.include.categories.include.category.include.sizeChart, {
        select: {
          id: true,
          name: true,
          columns: true,
          rows: true,
          measurementImage: true,
          updatedAt: true,
        },
      });
      return {
        id: "product",
        lowStockThreshold: productThreshold,
        similarProducts: [],
        categories: [
          {
            category: {
              name: "Tops",
              sizeChart: {
                id: "chart",
                columns: ["Size", "Waist"],
                rows: [["S", "32"]],
                measurementImage: "data:image/jpeg;base64,/9j/2Q==",
                updatedAt: "2026-12-12T00:00:00.000Z",
              },
            },
          },
          {
            category: {
              name: "Kurtas",
              sizeChart: {
                id: "chart2",
                columns: ["Size", "Length"],
                rows: [["S", "42"]],
                measurementImage: null,
                updatedAt: "2026-12-12T00:00:00.000Z",
              },
            },
          },
        ],
        variants: [
          { id: "available", lowStockThreshold: 4, inventory: [{ quantityOnHand: 3, quantityReserved: 2 }, { quantityOnHand: 4, quantityReserved: 1 }] },
          { id: "size-above", lowStockThreshold: 3, inventory: [{ quantityOnHand: 4, quantityReserved: 0 }] },
          { id: "product-fallback", lowStockThreshold: null, inventory: [{ quantityOnHand: 5, quantityReserved: 0 }] },
          { id: "zero-override", lowStockThreshold: 0, inventory: [{ quantityOnHand: 1, quantityReserved: 0 }] },
          { id: "reserved", lowStockThreshold: null, inventory: [{ quantityOnHand: 2, quantityReserved: 2 }] },
          { id: "none", lowStockThreshold: null, inventory: [] },
        ],
      };
    },
  );
  try {
    const response = await fetch(`${baseUrl}/api/v1/products/example`);
    assert.equal(response.status, 200);
    assert.deepEqual(productWhere, { slug: "example", status: "ACTIVE", deletedAt: null });
    const urlResponse = await fetch(`${baseUrl}/api/v1/products/name-slug?lookup=url`);
    assert.equal(urlResponse.status, 200);
    assert.deepEqual(productWhere, { urlSlug: "name-slug", status: "ACTIVE", deletedAt: null });
    const body = (await response.json()) as {
      data: {
        reviewSummary: { averageRating: number | null; count: number };
        variants: { id: string; inStock: boolean; availableQuantity: number; lowStockQuantity: number | null; inventory?: unknown; lowStockThreshold?: unknown }[];
        categories: {
          category: {
            sizeChart: {
              id: string;
              hasMeasurementImage: boolean;
              measurementImage?: string;
            };
          };
        }[];
      };
    };
    assert.deepEqual(body.data.variants, [
      { id: "available", inStock: true, availableQuantity: 4, lowStockQuantity: 4 },
      { id: "size-above", inStock: true, availableQuantity: 4, lowStockQuantity: null },
      { id: "product-fallback", inStock: true, availableQuantity: 5, lowStockQuantity: 5 },
      { id: "zero-override", inStock: true, availableQuantity: 1, lowStockQuantity: null },
      { id: "reserved", inStock: false, availableQuantity: 0, lowStockQuantity: null },
      { id: "none", inStock: false, availableQuantity: 0, lowStockQuantity: null },
    ]);
    assert.deepEqual(body.data.reviewSummary, { averageRating: 4.25, count: 12 });
    assert.deepEqual(
      body.data.categories.map(({ category }) => category.sizeChart.id),
      ["chart", "chart2"],
    );
    assert.deepEqual(
      body.data.categories.map(
        ({ category }) => category.sizeChart.hasMeasurementImage,
      ),
      [true, false],
    );
    assert.equal(
      body.data.categories[0].category.sizeChart.measurementImage,
      undefined,
    );
    reviewCount = 0;
    productThreshold = null;
    globalThreshold = 5;
    const unrated = await fetch(`${baseUrl}/api/v1/products/example`);
    const unratedBody = (await unrated.json()) as {
      data: { reviewSummary: { averageRating: number | null; count: number }; variants: { id: string; lowStockQuantity: number | null }[] };
    };
    assert.deepEqual(unratedBody.data.reviewSummary, { averageRating: null, count: 0 });
    assert.equal(unratedBody.data.variants.find((variant) => variant.id === "product-fallback")?.lowStockQuantity, 5);
    globalThreshold = 4;
    const updated = (await (await fetch(`${baseUrl}/api/v1/products/example`)).json()) as {
      data: { variants: { id: string; lowStockQuantity: number | null }[] };
    };
    assert.equal(updated.data.variants.find((variant) => variant.id === "product-fallback")?.lowStockQuantity, null);
  } finally {
    Reflect.set(prisma.product, "findFirst", originalFindFirst);
    Reflect.set(prisma.review, "aggregate", originalReviewAggregate);
    Reflect.set(prisma.storeSetting, "findUnique", originalSetting);
  }
});

test("product summary counts the full catalog and active available stock", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-product-summary-test-secret-123456";
  process.env.JWT_SECRET = secret;
  const originalUserLookup = prisma.user.findFirst;
  const originalProductLookup = prisma.product.findMany;
  const originalSettingLookup = prisma.storeSetting.findUnique;
  let globalThreshold = 10;
  const userId = "00000000-0000-4000-8000-000000000001";
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: userId,
    email: "summary@example.invalid",
    roles: [
      { role: { key: "TEST", permissions: [{ permission: { key: "catalog.read" } }] } },
    ],
  }));
  Reflect.set(prisma.product, "findMany", async (query: unknown) => {
    assert.deepEqual(query, {
      where: { deletedAt: null },
      select: {
        status: true,
        lowStockThreshold: true,
        variants: {
          where: { isActive: true, deletedAt: null },
          select: {
            inventory: {
              where: { location: { isActive: true } },
              select: { quantityOnHand: true, quantityReserved: true },
            },
          },
        },
      },
    });
    return [
      {
        status: "ACTIVE",
        lowStockThreshold: null,
        variants: [{ inventory: [{ quantityOnHand: 12, quantityReserved: 3 }] }],
      },
      {
        status: "ACTIVE",
        lowStockThreshold: null,
        variants: [{ inventory: [{ quantityOnHand: 10, quantityReserved: 0 }] }],
      },
      { status: "ACTIVE", lowStockThreshold: 0, variants: [] },
      { status: "ACTIVE", lowStockThreshold: 5, variants: [{ inventory: [{ quantityOnHand: 6, quantityReserved: 0 }] }] },
      { status: "DRAFT", variants: [] },
      { status: "ARCHIVED", variants: [] },
    ];
  });
  Reflect.set(prisma.storeSetting, "findUnique", async () => ({ value: { threshold: globalThreshold } }));
  try {
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/products/manage/summary`)).status,
      401,
    );
    const token = await new SignJWT({ sid: userId })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(userId)
      .setIssuer("sheetal-api")
      .setAudience("sheetal-client")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const response = await fetch(`${baseUrl}/api/v1/products/manage/summary`, {
      headers: { cookie: `sheetal_access=${token}` },
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      data: { total: 6, active: 4, draft: 1, lowStock: 3 },
    });
    globalThreshold = 5;
    const updated = await fetch(`${baseUrl}/api/v1/products/manage/summary`, {
      headers: { cookie: `sheetal_access=${token}` },
    });
    assert.deepEqual(await updated.json(), {
      data: { total: 6, active: 4, draft: 1, lowStock: 1 },
    });
  } finally {
    Reflect.set(prisma.user, "findFirst", originalUserLookup);
    Reflect.set(prisma.product, "findMany", originalProductLookup);
    Reflect.set(prisma.storeSetting, "findUnique", originalSettingLookup);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("category management, product classification, and GST settings require authentication", async () => {
  for (const [path, method] of [
    ["/api/v1/categories/manage", "GET"],
    ["/api/v1/categories", "POST"],
    ["/api/v1/products/00000000-0000-4000-8000-000000000001/classification", "PUT"],
    ["/api/v1/settings/tax/gst", "GET"],
    ["/api/v1/settings/tax/gst", "PUT"],
  ] as const) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { "content-type": "application/json" },
      body: method === "GET" ? undefined : "{}",
    });
    assert.equal(response.status, 401, `${method} ${path}`);
  }
});

test("product order covers the full catalog and rejects stale or incomplete saves", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-product-order-test-secret-123456";
  process.env.JWT_SECRET = secret;
  const originals = { user: prisma.user.findFirst, findMany: prisma.product.findMany, transaction: prisma.$transaction };
  const ids = [
    "00000000-0000-4000-8000-000000000001",
    "00000000-0000-4000-8000-000000000002",
    "00000000-0000-4000-8000-000000000003",
  ];
  let canRead = false;
  let canWrite = false;
  let writes = 0;
  let affected = 3;
  let current = ids.map((id) => ({ id, sortOrder: null as number | null }));
  const orderBy = [{ sortOrder: { sort: "asc", nulls: "first" } }, { createdAt: "desc" }, { id: "asc" }];
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: ids[0], roles: [{ role: { key: "TEST", permissions: [
      ...(canRead ? [{ permission: { key: "catalog.read" } }] : []),
      ...(canWrite ? [{ permission: { key: "catalog.write" } }] : []),
    ] } }],
  }));
  Reflect.set(prisma.product, "findMany", async (query: { take?: number; orderBy: unknown }) => {
    assert.equal(query.take, undefined);
    assert.deepEqual(query.orderBy, orderBy);
    return Array.from({ length: 501 }, (_, index) => ({ id: String(index), name: "Product", status: "ACTIVE", sortOrder: null }));
  });
  const tx = {
    product: { findMany: async (query: { orderBy: unknown }) => { assert.deepEqual(query.orderBy, orderBy); return current; } },
    $executeRaw: async (_query: TemplateStringsArray, json: string) => {
      writes++;
      assert.deepEqual(JSON.parse(json), [
        { id: ids[2], sort_order: 0 }, { id: ids[0], sort_order: 1 }, { id: ids[1], sort_order: 2 },
      ]);
      return affected;
    },
  };
  Reflect.set(prisma, "$transaction", async (callback: (transaction: typeof tx) => Promise<unknown>, options: unknown) => {
    assert.deepEqual(options, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return callback(tx);
  });
  try {
    const token = await new SignJWT({ sid: ids[0] }).setProtectedHeader({ alg: "HS256" }).setSubject(ids[0])
      .setIssuer("sheetal-api").setAudience("sheetal-client").setIssuedAt().setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = { "content-type": "application/json", origin: "http://localhost:3001",
      cookie: `sheetal_access=${token}; sheetal_csrf=order-test-token`, "x-csrf-token": "order-test-token" };
    const url = `${baseUrl}/api/v1/products/manage/order`;
    const request = (body: unknown) => fetch(url, { method: "PUT", headers, body: JSON.stringify(body) });
    const expected = [...current];
    const reordered = [ids[2], ids[0], ids[1]];
    assert.equal((await fetch(url, { headers })).status, 403);
    assert.equal((await request({ items: reordered, expected })).status, 403);
    canRead = true;
    const list = await fetch(url, { headers });
    assert.equal(list.status, 200);
    assert.equal(((await list.json()) as { data: unknown[] }).data.length, 501);
    canWrite = true;
    assert.equal((await request({ items: [ids[0], ids[0], ids[1]], expected })).status, 400);
    assert.equal((await request({ items: ids.slice(0, 2), expected: expected.slice(0, 2) })).status, 409);
    assert.equal(writes, 0);
    const saved = await request({ items: reordered, expected });
    assert.equal(saved.status, 200);
    assert.deepEqual(await saved.json(), { data: { updated: 3 } });
    assert.equal(writes, 1);
    current = [{ id: ids[0], sortOrder: 8 }, ...current.slice(1)];
    assert.equal((await request({ items: reordered, expected })).status, 409);
    assert.equal(writes, 1);
    current = expected;
    affected = 2;
    assert.equal((await request({ items: reordered, expected })).status, 409);
  } finally {
    Reflect.set(prisma.user, "findFirst", originals.user);
    Reflect.set(prisma.product, "findMany", originals.findMany);
    Reflect.set(prisma, "$transaction", originals.transaction);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("category order requires permission and rejects stale or incomplete lists atomically", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-category-order-test-secret-12345";
  process.env.JWT_SECRET = secret;
  const originalUser = prisma.user.findFirst;
  const originalTransaction = prisma.$transaction;
  const ids = [
    "00000000-0000-4000-8000-000000000001",
    "00000000-0000-4000-8000-000000000002",
    "00000000-0000-4000-8000-000000000003",
  ];
  let canWrite = false;
  let affected = 3;
  let writes = 0;
  let current = ids.map((id, sortOrder) => ({ id, sortOrder }));
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: ids[0], roles: [{ role: { key: "TEST", permissions: canWrite ? [{ permission: { key: "catalog.write" } }] : [] } }],
  }));
  const tx = {
    category: { findMany: async (query: unknown) => {
      assert.deepEqual(query, {
        where: { deletedAt: null },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }, { id: "asc" }],
        select: { id: true, sortOrder: true },
      });
      return current;
    } },
    $executeRaw: async () => { writes++; return affected; },
  };
  Reflect.set(prisma, "$transaction", async (callback: (transaction: typeof tx) => Promise<unknown>, options: unknown) => {
    assert.deepEqual(options, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return callback(tx);
  });
  try {
    const token = await new SignJWT({ sid: ids[0] }).setProtectedHeader({ alg: "HS256" }).setSubject(ids[0])
      .setIssuer("sheetal-api").setAudience("sheetal-client").setIssuedAt().setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = { "content-type": "application/json", origin: "http://localhost:3001",
      cookie: `sheetal_access=${token}; sheetal_csrf=order-test-token`, "x-csrf-token": "order-test-token" };
    const url = `${baseUrl}/api/v1/categories/order`;
    const request = (body: unknown) => fetch(url, { method: "PUT", headers, body: JSON.stringify(body) });
    const expected = [...current];
    const reordered = [ids[2], ids[0], ids[1]];
    assert.equal((await request({ items: reordered, expected })).status, 403);
    canWrite = true;
    assert.equal((await request({ items: [ids[0], ids[0], ids[1]], expected })).status, 400);
    assert.equal((await request({ items: ids.slice(0, 2), expected: expected.slice(0, 2) })).status, 409);
    assert.equal(writes, 0);
    const saved = await request({ items: reordered, expected });
    assert.equal(saved.status, 200);
    assert.deepEqual(await saved.json(), { data: { updated: 3 } });
    assert.equal(writes, 1);
    current = [{ id: ids[0], sortOrder: 8 }, ...current.slice(1)];
    assert.equal((await request({ items: reordered, expected })).status, 409);
    assert.equal(writes, 1);
    current = expected;
    affected = 2;
    assert.equal((await request({ items: reordered, expected })).status, 409);
  } finally {
    Reflect.set(prisma.user, "findFirst", originalUser);
    Reflect.set(prisma, "$transaction", originalTransaction);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("category edits preserve tag IDs, protect reserved slugs and reject unrelated classification tags", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-catalog-test-secret-1234567890";
  process.env.JWT_SECRET = secret;
  const originalUserLookup = prisma.user.findFirst;
  const originalTransaction = prisma.$transaction;
  const categoryId = "00000000-0000-4000-8000-000000000001";
  const tagId = "00000000-0000-4000-8000-000000000002";
  const productId = "00000000-0000-4000-8000-000000000003";
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: productId,
    email: "catalog-test@example.invalid",
    roles: [
      {
        role: { key: "TEST", permissions: [{ permission: { key: "catalog.write" } }] },
      },
    ],
  }));
  const actions: string[] = [];
  let currentSlug = "tops";
  const transaction = {
    category: {
      findFirstOrThrow: async () => ({ id: categoryId, slug: currentSlug, tags: [{ id: tagId }] }),
      findMany: async () => [{ id: categoryId }],
      update: async () => ({ id: categoryId, tags: [{ id: tagId }] }),
    },
    categoryTag: {
      findMany: async () => [],
      deleteMany: async () => {
        actions.push("delete");
      },
      update: async ({ where }: { where: { id: string } }) => {
        assert.equal(where.id, tagId);
        actions.push("update");
      },
      create: async () => {
        actions.push("create");
      },
    },
    product: { findFirstOrThrow: async () => ({ id: productId }) },
    productCategoryTag: {
      deleteMany: async () => {
        actions.push("product-tag-delete");
      },
    },
    productCategory: {
      deleteMany: async () => {
        actions.push("product-category-delete");
      },
    },
  };
  Reflect.set(
    prisma,
    "$transaction",
    async (callback: (tx: typeof transaction) => Promise<unknown>) =>
      callback(transaction),
  );
  try {
    const token = await new SignJWT({ sid: tagId })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(productId)
      .setIssuer("sheetal-api")
      .setAudience("sheetal-client")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = {
      "content-type": "application/json",
      origin: "http://localhost:3001",
      cookie: `sheetal_access=${token}; sheetal_csrf=catalog-test-token`,
      "x-csrf-token": "catalog-test-token",
    };
    const edit = await fetch(`${baseUrl}/api/v1/categories/${categoryId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({
        tags: [
          { id: tagId, groupName: "Fabric", label: "Cotton" },
          { groupName: "Style", label: "Classic" },
        ],
      }),
    });
    assert.equal(edit.status, 200);
    assert.deepEqual(actions, ["delete", "update", "create"]);
    actions.length = 0;
    const duplicate = await fetch(`${baseUrl}/api/v1/categories/${categoryId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({
        tags: [
          { id: tagId, groupName: "Fabric", label: "Cotton" },
          { id: tagId, groupName: "Fabric", label: "Silk" },
        ],
      }),
    });
    assert.equal(duplicate.status, 400);
    assert.deepEqual(actions, []);
    const createReserved = await fetch(`${baseUrl}/api/v1/categories`, {
      method: "POST",
      headers,
      body: JSON.stringify({ name: "Cart", slug: "cart" }),
    });
    assert.equal(createReserved.status, 400);
    assert.equal(((await createReserved.json()) as { error: { code: string } }).error.code, "RESERVED_CATEGORY_SLUG");
    const renameReserved = await fetch(`${baseUrl}/api/v1/categories/${categoryId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ slug: "checkout" }),
    });
    assert.equal(renameReserved.status, 400);
    currentSlug = "checkout";
    const preserveLegacy = await fetch(`${baseUrl}/api/v1/categories/${categoryId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ slug: "checkout", name: "Legacy category" }),
    });
    assert.equal(preserveLegacy.status, 200);
    const classification = await fetch(
      `${baseUrl}/api/v1/products/${productId}/classification`,
      {
        method: "PUT",
        headers,
        body: JSON.stringify({ categoryIds: [categoryId], tagIds: [tagId] }),
      },
    );
    assert.equal(classification.status, 400);
    assert.deepEqual(actions, []);
  } finally {
    Reflect.set(prisma.user, "findFirst", originalUserLookup);
    Reflect.set(prisma, "$transaction", originalTransaction);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("product category selection is saved and preserves deleted category history", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-product-category-test-secret-12345";
  process.env.JWT_SECRET = secret;
  const originals = {
    user: prisma.user.findFirst,
    count: prisma.category.count,
    create: prisma.product.create,
    transaction: prisma.$transaction,
  };
  const productId = "00000000-0000-4000-8000-000000000001";
  const categoryIds = [
    "00000000-0000-4000-8000-000000000002",
    "00000000-0000-4000-8000-000000000003",
  ];
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: productId,
    email: "product-test@example.invalid",
    roles: [
      {
        role: { key: "TEST", permissions: [{ permission: { key: "catalog.write" } }] },
      },
    ],
  }));
  let count = 2;
  Reflect.set(prisma.category, "count", async () => count);
  Reflect.set(
    prisma.product,
    "create",
    async ({ data }: { data: { categories: { create: unknown } } }) => {
      assert.deepEqual(
        data.categories.create,
        categoryIds.map((categoryId) => ({ categoryId })),
      );
      return { id: productId };
    },
  );
  let updated = false;
  const tx = {
    category: { count: async () => count },
    product: {
      findFirstOrThrow: async () => ({
        price: new Prisma.Decimal(100),
        compareAtPrice: null,
      }),
      update: async () => {
        updated = true;
      },
      findUniqueOrThrow: async () => ({ id: productId }),
    },
    productCategoryTag: {
      deleteMany: async ({ where }: { where: unknown }) => {
        assert.deepEqual(where, {
          productId,
          tag: { categoryId: { notIn: categoryIds }, category: { deletedAt: null } },
        });
      },
    },
    productCategory: {
      deleteMany: async ({ where }: { where: unknown }) => {
        assert.deepEqual(where, { productId, category: { deletedAt: null } });
      },
      createMany: async ({ data }: { data: unknown }) => {
        assert.deepEqual(
          data,
          categoryIds.map((categoryId) => ({ productId, categoryId })),
        );
      },
    },
  };
  Reflect.set(
    prisma,
    "$transaction",
    async (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx),
  );
  try {
    const token = await new SignJWT({ sid: productId })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(productId)
      .setIssuer("sheetal-api")
      .setAudience("sheetal-client")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = {
      "content-type": "application/json",
      origin: "http://localhost:3001",
      cookie: `sheetal_access=${token}; sheetal_csrf=product-test-token`,
      "x-csrf-token": "product-test-token",
    };
    const create = await fetch(`${baseUrl}/api/v1/products`, {
      method: "POST",
      headers,
      body: JSON.stringify({ name: "Test", slug: "test", price: 100, categoryIds }),
    });
    assert.equal(create.status, 201);
    const edit = await fetch(`${baseUrl}/api/v1/products/${productId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ categoryIds }),
    });
    assert.equal(edit.status, 200);
    assert.equal(updated, true);
    updated = false;
    count = 1;
    const invalid = await fetch(`${baseUrl}/api/v1/products/${productId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ categoryIds }),
    });
    assert.equal(invalid.status, 400);
    assert.equal(updated, false);
  } finally {
    Reflect.set(prisma.user, "findFirst", originals.user);
    Reflect.set(prisma.category, "count", originals.count);
    Reflect.set(prisma.product, "create", originals.create);
    Reflect.set(prisma, "$transaction", originals.transaction);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("product details sanitize rich content and map only attributes from selected categories", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-product-rich-details-test-secret-123";
  process.env.JWT_SECRET = secret;
  const originals = {
    user: prisma.user.findFirst,
    categoryCount: prisma.category.count,
    tagCount: prisma.categoryTag.count,
    create: prisma.product.create,
    findFirst: prisma.product.findFirst,
    reviewAggregate: prisma.review.aggregate,
    transaction: prisma.$transaction,
  };
  const userId = "00000000-0000-4000-8000-000000000001";
  const categoryId = "00000000-0000-4000-8000-000000000002";
  const tagId = "00000000-0000-4000-8000-000000000003";
  const wrongTagId = "00000000-0000-4000-8000-000000000004";
  const productId = "00000000-0000-4000-8000-000000000005";
  const ogImage = "data:image/png;base64,aGVsbG8=";
  const deliveryHtml =
    '<table><tbody><tr><th>Method</th><th>Charge</th></tr><tr><td>Pre-paid</td><td>Free</td></tr></tbody></table><p><a href="/shipping">Policy</a><a href="javascript:alert(1)" onclick="alert(1)">Unsafe</a><script>alert(1)</script></p>';
  const safeDeliveryHtml =
    '<table><tbody><tr><th>Method</th><th>Charge</th></tr><tr><td>Pre-paid</td><td>Free</td></tr></tbody></table><p><a href="/shipping">Policy</a><a>Unsafe</a></p>';
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: userId,
    email: "editor@example.invalid",
    roles: [
      {
        role: { key: "TEST", permissions: [{ permission: { key: "catalog.write" } }] },
      },
    ],
  }));
  const countTags = async ({
    where,
  }: {
    where: { id: { in: string[] }; categoryId: { in: string[] } };
  }) =>
    where.categoryId.in.includes(categoryId)
      ? where.id.in.filter((id) => id === tagId).length
      : 0;
  Reflect.set(prisma.category, "count", async () => 1);
  Reflect.set(prisma.categoryTag, "count", countTags);
  let created: Record<string, unknown> | undefined;
  let simulateUrlCollision = false;
  Reflect.set(
    prisma.product,
    "create",
    async ({ data }: { data: Record<string, unknown> }) => {
      if (simulateUrlCollision) {
        simulateUrlCollision = false;
        throw new Prisma.PrismaClientKnownRequestError("Duplicate URL slug", {
          code: "P2002",
          clientVersion: "test",
          meta: { target: ["url_slug"] },
        });
      }
      created = data;
      return { id: productId };
    },
  );
  let updated: Record<string, unknown> | undefined;
  let assigned: string[] = [];
  const tx = {
    category: { count: async () => 1 },
    categoryTag: { count: countTags },
    product: {
      findFirstOrThrow: async () => ({
        price: new Prisma.Decimal(100),
        compareAtPrice: null,
      }),
      update: async ({ data }: { data: Record<string, unknown> }) => {
        updated = data;
      },
      findUniqueOrThrow: async () => ({ id: productId }),
    },
    productCategoryTag: {
      deleteMany: async () => {},
      createMany: async ({ data }: { data: { tagId: string }[] }) => {
        assigned = data.map((item) => item.tagId);
      },
    },
    productCategory: {
      findMany: async () => [{ categoryId }],
      deleteMany: async () => {},
      createMany: async () => {},
    },
  };
  Reflect.set(
    prisma,
    "$transaction",
    async (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx),
  );
  Reflect.set(prisma.product, "findFirst", async () => ({
    id: productId,
    categories: [],
    similarProducts: [],
    shortDescription: "Short summary",
    descriptionHtml:
      '<p onclick="alert(1)">Safe <strong>bold</strong><script>alert(1)</script></p>',
    materialHtml: null,
    careInstructionsHtml: null,
    deliveryReturnsHtml: deliveryHtml,
    ogImage,
    specifications: [{ name: "Fabric", value: "Cotton" }],
    variants: [],
  }));
  Reflect.set(prisma.review, "aggregate", async () => ({
    _avg: { rating: null },
    _count: { _all: 0 },
  }));
  try {
    const token = await new SignJWT({ sid: userId })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(userId)
      .setIssuer("sheetal-api")
      .setAudience("sheetal-client")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = {
      "content-type": "application/json",
      origin: "http://localhost:3001",
      cookie: `sheetal_access=${token}; sheetal_csrf=editor-test-token`,
      "x-csrf-token": "editor-test-token",
    };
    const content = {
      description: "Safe bold",
      shortDescription: " Short summary ",
      descriptionHtml:
        '<p onclick="alert(1)">Safe <strong>bold</strong><script>alert(1)</script></p>',
      tags: ["Premium", "Trending"],
      deliveryReturnsHtml: deliveryHtml,
      seoKeywords: "silk, scarf",
      canonicalUrl: "https://shop.example/products/test",
      productSchemaEnabled: true,
      ogImage,
      specifications: [
        { name: " Fabric ", value: " Cotton " },
        { name: "Border", value: "Zari" },
      ],
      categoryIds: [categoryId],
      categoryTagIds: [tagId],
    };
    const create = await fetch(`${baseUrl}/api/v1/products`, {
      method: "POST",
      headers,
      body: JSON.stringify({ name: "Test", slug: "test", price: 100, ...content }),
    });
    assert.equal(create.status, 201);
    assert.equal(created?.urlSlug, "test");
    assert.equal(created?.shortDescription, "Short summary");
    assert.equal(created?.descriptionHtml, "<p>Safe <strong>bold</strong></p>");
    assert.equal(created?.deliveryReturnsHtml, safeDeliveryHtml);
    assert.equal(created?.seoKeywords, "silk, scarf");
    assert.equal(created?.canonicalUrl, "https://shop.example/products/test");
    assert.equal(created?.productSchemaEnabled, true);
    assert.equal(created?.ogImage, ogImage);
    assert.deepEqual(created?.tags, ["Premium", "Trending"]);
    assert.deepEqual(created?.specifications, [
      { name: "Fabric", value: "Cotton" },
      { name: "Border", value: "Zari" },
    ]);
    assert.deepEqual(created?.categoryTags, { create: [{ tagId }] });
    simulateUrlCollision = true;
    const duplicateName = await fetch(`${baseUrl}/api/v1/products`, {
      method: "POST",
      headers,
      body: JSON.stringify({ name: "Test", slug: "different-sku", price: 100 }),
    });
    assert.equal(duplicateName.status, 201);
    assert.equal(created?.urlSlug, `test--${created?.id}`);
    const edit = await fetch(`${baseUrl}/api/v1/products/${productId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify(content),
    });
    assert.equal(edit.status, 200);
    assert.equal(updated?.shortDescription, "Short summary");
    assert.equal(updated?.descriptionHtml, "<p>Safe <strong>bold</strong></p>");
    assert.equal(updated?.deliveryReturnsHtml, safeDeliveryHtml);
    assert.equal(updated?.ogImage, ogImage);
    assert.deepEqual(updated?.specifications, [
      { name: "Fabric", value: "Cotton" },
      { name: "Border", value: "Zari" },
    ]);
    assert.deepEqual(assigned, [tagId]);
    const shortOnly = await fetch(`${baseUrl}/api/v1/products/${productId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ shortDescription: " New summary " }),
    });
    assert.equal(shortOnly.status, 200);
    assert.equal(updated?.shortDescription, "New summary");
    assert.equal(updated?.description, undefined);
    assert.equal(updated?.descriptionHtml, undefined);
    const maxShort = await fetch(`${baseUrl}/api/v1/products/${productId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ shortDescription: "x".repeat(500) }),
    });
    assert.equal(maxShort.status, 200);
    assert.equal(updated?.shortDescription, "x".repeat(500));
    const clearShort = await fetch(`${baseUrl}/api/v1/products/${productId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ shortDescription: "   " }),
    });
    assert.equal(clearShort.status, 200);
    assert.equal(updated?.shortDescription, null);
    const nullShort = await fetch(`${baseUrl}/api/v1/products/${productId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ shortDescription: null }),
    });
    assert.equal(nullShort.status, 200);
    assert.equal(updated?.shortDescription, null);
    const invalidShort = await fetch(`${baseUrl}/api/v1/products/${productId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ shortDescription: "x".repeat(501) }),
    });
    assert.equal(invalidShort.status, 400);
    const clearDelivery = await fetch(`${baseUrl}/api/v1/products/${productId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ deliveryReturnsHtml: null }),
    });
    assert.equal(clearDelivery.status, 200);
    assert.equal(updated?.deliveryReturnsHtml, null);
    const clearSpecifications = await fetch(`${baseUrl}/api/v1/products/${productId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ specifications: [] }),
    });
    assert.equal(clearSpecifications.status, 200);
    assert.deepEqual(updated?.specifications, []);
    const invalidSpecification = await fetch(
      `${baseUrl}/api/v1/products/${productId}`,
      {
        method: "PATCH",
        headers,
        body: JSON.stringify({ specifications: [{ name: "  ", value: "Cotton" }] }),
      },
    );
    assert.equal(invalidSpecification.status, 400);
    for (const invalid of [
      { canonicalUrl: "not a url" },
      { canonicalUrl: "javascript:alert(1)" },
      { canonicalUrl: "https://user:pass@example.com/" },
      { ogImage: "data:image/svg+xml;base64,YQ==" },
    ]) {
      const invalidSeo = await fetch(`${baseUrl}/api/v1/products/${productId}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify(invalid),
      });
      assert.equal(invalidSeo.status, 400);
    }
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/products/manage/${productId}/og-image`)).status,
      401,
    );
    const tagOnly = await fetch(`${baseUrl}/api/v1/products/${productId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ categoryTagIds: [tagId] }),
    });
    assert.equal(tagOnly.status, 200);
    const plainEdit = await fetch(`${baseUrl}/api/v1/products/${productId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ description: "Plain update" }),
    });
    assert.equal(plainEdit.status, 200);
    assert.equal(updated?.descriptionHtml, null);
    assert.equal(updated?.deliveryReturnsHtml, undefined);
    updated = undefined;
    const invalid = await fetch(`${baseUrl}/api/v1/products/${productId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ categoryIds: [categoryId], categoryTagIds: [wrongTagId] }),
    });
    assert.equal(invalid.status, 400);
    assert.equal(updated, undefined);
    const duplicateTags = await fetch(`${baseUrl}/api/v1/products/${productId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ tags: ["Premium", "premium"] }),
    });
    assert.equal(duplicateTags.status, 400);
    const publicResponse = await fetch(`${baseUrl}/api/v1/products/test`);
    const publicProduct = (await publicResponse.json()) as {
      data: {
        shortDescription: string | null;
        descriptionHtml: string;
        deliveryReturnsHtml: string;
        hasOgImage: boolean;
        ogImage?: string;
        specifications: { name: string; value: string }[];
      };
    };
    assert.equal(publicProduct.data.shortDescription, "Short summary");
    assert.equal(
      publicProduct.data.descriptionHtml,
      "<p>Safe <strong>bold</strong></p>",
    );
    assert.equal(publicProduct.data.deliveryReturnsHtml, safeDeliveryHtml);
    assert.equal(publicProduct.data.hasOgImage, true);
    assert.equal(publicProduct.data.ogImage, undefined);
    assert.deepEqual(publicProduct.data.specifications, [
      { name: "Fabric", value: "Cotton" },
    ]);
    Reflect.set(
      prisma.product,
      "findFirst",
      async ({
        where,
      }: {
        where: { status: string; deletedAt: null; slug: string };
      }) => {
        assert.equal(where.status, "ACTIVE");
        assert.equal(where.deletedAt, null);
        return where.slug === "test" ? { ogImage } : null;
      },
    );
    const imageResponse = await fetch(`${baseUrl}/api/v1/products/test/og-image`);
    assert.equal(imageResponse.status, 200);
    assert.match(imageResponse.headers.get("content-type") ?? "", /^image\/png/);
    assert.equal(Buffer.from(await imageResponse.arrayBuffer()).toString(), "hello");
    assert.equal(
      (await fetch(`${baseUrl}/api/v1/products/missing/og-image`)).status,
      404,
    );
  } finally {
    Reflect.set(prisma.user, "findFirst", originals.user);
    Reflect.set(prisma.category, "count", originals.categoryCount);
    Reflect.set(prisma.categoryTag, "count", originals.tagCount);
    Reflect.set(prisma.product, "create", originals.create);
    Reflect.set(prisma.product, "findFirst", originals.findFirst);
    Reflect.set(prisma.review, "aggregate", originals.reviewAggregate);
    Reflect.set(prisma, "$transaction", originals.transaction);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("product editor saves images and available stock without disturbing reservations", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-product-stock-test-secret-123456";
  process.env.JWT_SECRET = secret;
  const originalUserLookup = prisma.user.findFirst;
  const originalTransaction = prisma.$transaction;
  const userId = "00000000-0000-4000-8000-000000000001";
  const productId = "00000000-0000-4000-8000-000000000002";
  const variantId = "00000000-0000-4000-8000-000000000003";
  const locationId = "00000000-0000-4000-8000-000000000004";
  let canWriteInventory = false;
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: userId,
    email: "inventory-test@example.invalid",
    roles: [
      {
        role: {
          key: "TEST",
          permissions: [
            { permission: { key: "catalog.write" } },
            ...(canWriteInventory ? [{ permission: { key: "inventory.write" } }] : []),
          ],
        },
      },
    ],
  }));
  let inventoryExists = true;
  let variantExists = true;
  let imageCreated = false;
  let changeLogged: number | undefined;
  const tx = {
    product: {
      findFirstOrThrow: async () => ({
        price: new Prisma.Decimal(100),
        compareAtPrice: null,
      }),
      update: async () => ({}),
      findUniqueOrThrow: async () => ({ id: productId }),
      create: async ({
        data,
      }: {
        data: {
          variants: { create: { sku: string }[] };
          images: { create: { url: string }[] };
        };
      }) => {
        assert.equal(data.variants.create[0].sku, "SKU-1");
        assert.match(data.images.create[0].url, /^data:image\/jpeg;base64,/);
        return { id: productId };
      },
    },
    productImage: {
      findMany: async () => [{ sortOrder: 3, isPrimary: true }],
      createMany: async ({
        data,
      }: {
        data: {
          productId: string;
          sortOrder: number;
          isPrimary: boolean;
          url: string;
        }[];
      }) => {
        assert.equal(data[0].productId, productId);
        assert.equal(data[0].sortOrder, 4);
        assert.equal(data[0].isPrimary, false);
        assert.match(data[0].url, /^data:image\/jpeg;base64,/);
        imageCreated = true;
      },
    },
    productVariant: {
      findFirst: async () => (variantExists ? { id: variantId } : null),
    },
    inventoryLocation: { findFirst: async () => ({ id: locationId }) },
    inventory: {
      findUnique: async () =>
        inventoryExists
          ? { id: "stock", quantityOnHand: 8, quantityReserved: 3 }
          : null,
      update: async ({ data }: { data: { quantityOnHand: { increment: number } } }) => {
        assert.equal(data.quantityOnHand.increment, 2);
        return { id: "stock" };
      },
      create: async ({ data }: { data: { quantityOnHand: number } }) => {
        assert.equal(data.quantityOnHand, 7);
        return { id: "stock" };
      },
    },
    inventoryTransaction: {
      create: async ({
        data,
      }: {
        data: { quantityChange: number; actorUserId: string };
      }) => {
        assert.equal(data.actorUserId, userId);
        changeLogged = data.quantityChange;
      },
    },
  };
  Reflect.set(
    prisma,
    "$transaction",
    async (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx),
  );
  try {
    const token = await new SignJWT({ sid: userId })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(userId)
      .setIssuer("sheetal-api")
      .setAudience("sheetal-client")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = {
      "content-type": "application/json",
      origin: "http://localhost:3001",
      cookie: `sheetal_access=${token}; sheetal_csrf=stock-test-token`,
      "x-csrf-token": "stock-test-token",
    };
    const image = {
      url: "data:image/jpeg;base64,YWJj",
      altText: "Product",
      sortOrder: 0,
      isPrimary: true,
    };
    const stockChanges = [
      { sku: "SKU-1", locationId, available: 7, expectedAvailable: 5 },
    ];
    const patch = (body: unknown) =>
      fetch(`${baseUrl}/api/v1/products/${productId}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify(body),
      });
    assert.equal((await patch({ stockChanges })).status, 403);
    canWriteInventory = true;
    assert.equal((await patch({ stockChanges, appendImages: [image] })).status, 200);
    assert.equal(imageCreated, true);
    assert.equal(changeLogged, 2);
    changeLogged = undefined;
    assert.equal(
      (await patch({ stockChanges: [{ ...stockChanges[0], expectedAvailable: 4 }] }))
        .status,
      409,
    );
    assert.equal(changeLogged, undefined);
    variantExists = false;
    assert.equal((await patch({ stockChanges })).status, 400);
    variantExists = true;
    assert.equal(
      (await patch({ stockChanges: [stockChanges[0], stockChanges[0]] })).status,
      400,
    );
    assert.equal(
      (await patch({ appendImages: [{ ...image, url: "data:text/html;base64,YWJj" }] }))
        .status,
      400,
    );
    inventoryExists = false;
    const created = await fetch(`${baseUrl}/api/v1/products`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "Test",
        slug: "test",
        price: 100,
        variants: [{ sku: "SKU-1", name: "Default" }],
        images: [image],
        stockChanges: [{ ...stockChanges[0], expectedAvailable: 0 }],
      }),
    });
    assert.equal(created.status, 201);
    assert.equal(changeLogged, 7);
  } finally {
    Reflect.set(prisma.user, "findFirst", originalUserLookup);
    Reflect.set(prisma, "$transaction", originalTransaction);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("product editor saves variant options, prices and similar products transactionally", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-product-detail-test-secret-123456";
  process.env.JWT_SECRET = secret;
  const originalUserLookup = prisma.user.findFirst;
  const originalTransaction = prisma.$transaction;
  const userId = "00000000-0000-4000-8000-000000000001";
  const productId = "00000000-0000-4000-8000-000000000002";
  const variantId = "00000000-0000-4000-8000-000000000003";
  const relatedId = "00000000-0000-4000-8000-000000000004";
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: userId,
    email: "editor@example.invalid",
    roles: [
      {
        role: { key: "TEST", permissions: [{ permission: { key: "catalog.write" } }] },
      },
    ],
  }));
  const savedOptions: string[] = [];
  let recommendations: string[] = [];
  let savedPrice = "";
  let updatedVariantData: Record<string, unknown> = {};
  const tx = {
    $queryRaw: async (_query: TemplateStringsArray, value: string) => [{ key: value.toLowerCase() }],
    catalogColor: {
      findUnique: async ({ where }: { where: { nameKey: string } }) =>
        new Map([["red", { name: "Red" }], ["blue", { name: "Blue" }]]).get(where.nameKey) ?? null,
    },
    product: {
      count: async ({ where }: { where: { id: { in: string[] } } }) =>
        where.id.in.length,
      create: async ({
        data,
      }: {
        data: {
          material: string;
          careInstructions: string;
          variants: { create: { priceOverride: Prisma.Decimal }[] };
        };
      }) => {
        assert.equal(data.material, "Cotton");
        assert.equal(data.careInstructions, "Hand wash");
        savedPrice = data.variants.create[0].priceOverride.toString();
        return { id: productId, variants: [{ id: variantId, sku: "SKU-1" }] };
      },
      findFirstOrThrow: async () => ({
        price: new Prisma.Decimal(100),
        compareAtPrice: null,
      }),
      update: async () => ({}),
      findUniqueOrThrow: async () => ({ id: productId }),
    },
    productVariant: {
      findFirst: async ({ where }: { where: { sku: string } }) =>
        where.sku === "SKU-1" ? { id: variantId } : null,
      update: async ({ data }: { data: Record<string, unknown> }) => {
        updatedVariantData = data;
        if (data.priceOverride instanceof Prisma.Decimal)
          savedPrice = data.priceOverride.toString();
        return { id: variantId };
      },
    },
    productAttribute: {
      upsert: async ({ create }: { create: { key: string } }) => ({ id: create.key }),
    },
    attributeValue: {
      upsert: async ({
        create,
      }: {
        create: { productAttributeId: string; value: string };
      }) => {
        savedOptions.push(`${create.productAttributeId}:${create.value}`);
      },
      deleteMany: async ({
        where,
      }: {
        where: { productAttribute: { key: string } };
      }) => {
        savedOptions.push(`removed:${where.productAttribute.key}`);
      },
    },
    productRecommendation: {
      deleteMany: async () => {
        recommendations = [];
      },
      createMany: async ({ data }: { data: { similarProductId: string }[] }) => {
        recommendations = data.map((item) => item.similarProductId);
      },
    },
  };
  Reflect.set(
    prisma,
    "$transaction",
    async (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx),
  );
  try {
    const token = await new SignJWT({ sid: userId })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(userId)
      .setIssuer("sheetal-api")
      .setAudience("sheetal-client")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = {
      "content-type": "application/json",
      origin: "http://localhost:3001",
      cookie: `sheetal_access=${token}; sheetal_csrf=editor-test-token`,
      "x-csrf-token": "editor-test-token",
    };
    const variant = {
      sku: "SKU-1",
      name: "Red M",
      priceOverride: 120.5,
      color: "Red",
      size: "M",
    };
    const create = await fetch(`${baseUrl}/api/v1/products`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        name: "Test",
        slug: "test",
        price: 100,
        material: "Cotton",
        careInstructions: "Hand wash",
        variants: [variant],
        similarProductIds: [relatedId],
      }),
    });
    assert.equal(create.status, 201);
    assert.equal(savedPrice, "120.5");
    assert.deepEqual(savedOptions, ["color:Red", "size:M"]);
    assert.deepEqual(recommendations, [relatedId]);
    savedOptions.length = 0;
    const edit = await fetch(`${baseUrl}/api/v1/products/${productId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({
        variants: [{ ...variant, priceOverride: 130, color: null }],
        similarProductIds: [],
      }),
    });
    assert.equal(edit.status, 200);
    assert.equal(savedPrice, "130");
    assert.deepEqual(savedOptions, ["removed:color", "size:M"]);
    assert.deepEqual(recommendations, []);
    savedOptions.length = 0;
    const partialEdit = await fetch(`${baseUrl}/api/v1/products/${productId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ variants: [{ sku: "SKU-1", color: "Blue" }] }),
    });
    assert.equal(partialEdit.status, 200);
    assert.equal(updatedVariantData.name, undefined);
    assert.equal(updatedVariantData.priceOverride, undefined);
    assert.deepEqual(savedOptions, ["color:Blue"]);
    assert.equal((await fetch(`${baseUrl}/api/v1/products/${productId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ variants: [{ sku: "SKU-1", color: "Not in catalog" }] }),
    })).status, 400);
    const missingVariantName = await fetch(`${baseUrl}/api/v1/products/${productId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ variants: [{ sku: "NEW", color: "Blue" }] }),
    });
    assert.equal(missingVariantName.status, 400);
    const invalid = await fetch(`${baseUrl}/api/v1/products/${productId}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ similarProductIds: [productId] }),
    });
    assert.equal(invalid.status, 400);
  } finally {
    Reflect.set(prisma.user, "findFirst", originalUserLookup);
    Reflect.set(prisma, "$transaction", originalTransaction);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("color images and size-specific prices and stock are saved together", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-color-size-test-secret-123456";
  process.env.JWT_SECRET = secret;
  const originalUserLookup = prisma.user.findFirst;
  const originalTransaction = prisma.$transaction;
  const userId = "00000000-0000-4000-8000-000000000001";
  const productId = "00000000-0000-4000-8000-000000000002";
  const locationId = "00000000-0000-4000-8000-000000000003";
  const createdVariants = [
    {
      id: "red-s",
      sku: "RED-S",
      priceOverride: new Prisma.Decimal(80),
      compareAtPriceOverride: new Prisma.Decimal(100),
    },
    { id: "red-m", sku: "RED-M" },
    { id: "blue-s", sku: "BLUE-S" },
  ];
  const stock: Record<string, number> = {};
  const options: string[] = [];
  const renamed: { ids: string[]; color: string }[] = [];
  const renamedVideos: { ids: string[]; color: string }[] = [];
  let createdImages: { color?: string | null }[] = [];
  let createdVideos: { color: string; content: Buffer }[] = [];
  let variantPrices: {
    priceOverride: Prisma.Decimal;
    compareAtPriceOverride: Prisma.Decimal;
  }[] = [];
  let appendedImages: { color?: string | null }[] = [];
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: userId,
    roles: [
      {
        role: {
          key: "TEST",
          permissions: [
            { permission: { key: "catalog.write" } },
            { permission: { key: "inventory.write" } },
          ],
        },
      },
    ],
  }));
  const tx = {
    $queryRaw: async (_query: TemplateStringsArray, value: string) => [{ key: value.toLowerCase() }],
    catalogColor: {
      findUnique: async ({ where }: { where: { nameKey: string } }) =>
        new Map([["red", { name: "Red" }], ["blue", { name: "Blue" }]]).get(where.nameKey) ?? null,
    },
    product: {
      create: async ({
        data,
      }: {
        data: {
          images: { create: typeof createdImages };
          videos: { create: typeof createdVideos };
          variants: { create: typeof variantPrices };
        };
      }) => {
        createdImages = data.images.create;
        createdVideos = data.videos.create;
        variantPrices = data.variants.create;
        return { id: productId, variants: createdVariants };
      },
      findFirstOrThrow: async () => ({
        price: new Prisma.Decimal(100),
        compareAtPrice: null,
      }),
      update: async () => ({}),
      findUniqueOrThrow: async () => ({ id: productId }),
    },
    productVariant: {
      findFirst: async ({ where }: { where: { sku: string } }) =>
        createdVariants.find((variant) => variant.sku === where.sku) ?? null,
    },
    productAttribute: {
      upsert: async ({ create }: { create: { key: string } }) => ({ id: create.key }),
    },
    attributeValue: {
      upsert: async ({
        create,
      }: {
        create: { variantId: string; productAttributeId: string; value: string };
      }) => {
        options.push(
          `${create.variantId}:${create.productAttributeId}:${create.value}`,
        );
      },
      findMany: async () => [{ value: "Green" }, { value: "Red" }],
    },
    inventoryLocation: { findFirst: async () => ({ id: locationId }) },
    inventory: {
      findUnique: async () => null,
      create: async ({
        data,
      }: {
        data: { variantId: string; quantityOnHand: number };
      }) => {
        stock[data.variantId] = data.quantityOnHand;
        return { id: `stock-${data.variantId}` };
      },
    },
    inventoryTransaction: { create: async () => ({}) },
    productImage: {
      findMany: async ({ select }: { select: { color?: boolean } }) =>
        select.color
          ? [
              { id: "red-image", color: "Red" },
              { id: "blue-image", color: "Blue" },
            ]
          : [
              { sortOrder: 0, isPrimary: true },
              { sortOrder: 1, isPrimary: false },
            ],
      updateMany: async ({
        where,
        data,
      }: {
        where: { id: { in: string[] } };
        data: { color: string };
      }) => {
        renamed.push({ ids: where.id.in, color: data.color });
      },
      createMany: async ({ data }: { data: typeof appendedImages }) => {
        appendedImages = data;
      },
    },
    productVideo: {
      findMany: async () => [
        { id: "red-video", color: "Red" },
        { id: "blue-video", color: "Blue" },
      ],
      updateMany: async ({ where, data }: { where: { id: { in: string[] } }; data: { color: string } }) => {
        renamedVideos.push({ ids: where.id.in, color: data.color });
      },
    },
  };
  Reflect.set(
    prisma,
    "$transaction",
    async (callback: (transaction: typeof tx) => Promise<unknown>) => callback(tx),
  );
  try {
    const token = await new SignJWT({ sid: userId })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(userId)
      .setIssuer("sheetal-api")
      .setAudience("sheetal-client")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = {
      "content-type": "application/json",
      origin: "http://localhost:3001",
      cookie: `sheetal_access=${token}; sheetal_csrf=color-test`,
      "x-csrf-token": "color-test",
    };
    const image = {
      url: "data:image/jpeg;base64,YWJj",
      altText: "Test",
      sortOrder: 0,
      isPrimary: false,
    };
    const variants = [
      {
        sku: "RED-S",
        name: "Red / S",
        color: "Red",
        size: "S",
        priceOverride: 80,
        compareAtPriceOverride: 100,
      },
      {
        sku: "RED-M",
        name: "Red / M",
        color: "Red",
        size: "M",
        priceOverride: 120,
        compareAtPriceOverride: 120,
      },
      {
        sku: "BLUE-S",
        name: "Blue / S",
        color: "Blue",
        size: "S",
        priceOverride: 90,
        compareAtPriceOverride: 110,
      },
    ];
    const create = (body: unknown) =>
      fetch(`${baseUrl}/api/v1/products`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      });
    const body = {
      name: "Test",
      slug: "color-test",
      price: 100,
      variants,
      images: [
        { ...image, color: "Red" },
        { ...image, color: "Red" },
        { ...image, color: "Blue" },
      ],
      videos: [{
        color: "Red",
        filename: "red.mp4",
        mimeType: "video/mp4",
        content: Buffer.concat([Buffer.from([0, 0, 0, 12]), Buffer.from("ftypisom")]).toString("base64"),
      }],
      stockChanges: variants.map((variant, index) => ({
        sku: variant.sku,
        locationId,
        available: index + 2,
        expectedAvailable: 0,
      })),
    };
    assert.equal((await create(body)).status, 201);
    assert.deepEqual(
      createdImages.map((item) => item.color),
      ["Red", "Red", "Blue"],
    );
    assert.equal(createdVideos[0].color, "Red");
    assert.equal(createdVideos[0].content.toString("ascii", 4, 8), "ftyp");
    assert.deepEqual(
      variantPrices.map((item) => [
        item.priceOverride.toString(),
        item.compareAtPriceOverride.toString(),
      ]),
      [
        ["80", "100"],
        ["120", "120"],
        ["90", "110"],
      ],
    );
    assert.deepEqual(stock, { "red-s": 2, "red-m": 3, "blue-s": 4 });
    assert.equal(options.length, 6);
    assert.equal(
      (await create({ ...body, images: [{ ...image, color: "Unknown" }] })).status,
      400,
    );
    assert.equal(
      (await create({ ...body, variants: [{ ...variants[0], priceOverride: 120 }] }))
        .status,
      400,
    );
    const patch = (value: unknown) =>
      fetch(`${baseUrl}/api/v1/products/${productId}`, {
        method: "PATCH",
        headers,
        body: JSON.stringify(value),
      });
    assert.equal(
      (
        await patch({
          imageColorRenames: [
            { from: "Red", to: "Green" },
            { from: "Blue", to: "Red" },
          ],
          appendImages: [
            { ...image, color: "Green" },
            { ...image, color: "Green" },
          ],
        })
      ).status,
      200,
    );
    assert.deepEqual(renamed, [
      { ids: ["red-image"], color: "Green" },
      { ids: ["blue-image"], color: "Red" },
    ]);
    assert.deepEqual(renamedVideos, [
      { ids: ["red-video"], color: "Green" },
      { ids: ["blue-video"], color: "Red" },
    ]);
    assert.deepEqual(
      appendedImages.map((item) => item.color),
      ["Green", "Green"],
    );
    assert.equal(
      (await patch({ appendImages: [{ ...image, color: "Unknown" }] })).status,
      400,
    );
    assert.equal(
      (
        await patch({
          variants: [{ sku: "RED-S", priceOverride: 150, compareAtPriceOverride: 100 }],
        })
      ).status,
      400,
    );
    assert.equal(
      (await patch({ variants: [{ sku: "RED-S", priceOverride: 150 }] })).status,
      400,
    );
  } finally {
    Reflect.set(prisma.user, "findFirst", originalUserLookup);
    Reflect.set(prisma, "$transaction", originalTransaction);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("authorized GST settings save and reload without exposing the setting publicly", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-gst-test-secret-1234567890";
  process.env.JWT_SECRET = secret;
  const originalUserLookup = prisma.user.findFirst;
  const originalFindSetting = prisma.storeSetting.findUnique;
  const originalUpsertSetting = prisma.storeSetting.upsert;
  const userId = "00000000-0000-4000-8000-000000000001";
  let stored: { rate: number } | undefined;
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: userId,
    email: "gst-test@example.invalid",
    roles: [
      {
        role: {
          key: "TEST",
          permissions: [
            { permission: { key: "settings.read" } },
            { permission: { key: "settings.write" } },
          ],
        },
      },
    ],
  }));
  Reflect.set(prisma.storeSetting, "findUnique", async () =>
    stored ? { value: stored } : null,
  );
  Reflect.set(
    prisma.storeSetting,
    "upsert",
    async ({
      create,
      update,
    }: {
      create: { value: { rate: number }; isPublic: boolean };
      update: { isPublic: boolean };
    }) => {
      assert.equal(create.isPublic, false);
      assert.equal(update.isPublic, false);
      stored = create.value;
      return { value: stored };
    },
  );
  try {
    const token = await new SignJWT({ sid: userId })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(userId)
      .setIssuer("sheetal-api")
      .setAudience("sheetal-client")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = {
      "content-type": "application/json",
      origin: "http://localhost:3001",
      cookie: `sheetal_access=${token}; sheetal_csrf=gst-test-token`,
      "x-csrf-token": "gst-test-token",
    };
    const save = await fetch(`${baseUrl}/api/v1/settings/tax/gst`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ rate: 5.5 }),
    });
    assert.equal(save.status, 200);
    const read = await fetch(`${baseUrl}/api/v1/settings/tax/gst`, { headers });
    assert.deepEqual(await read.json(), { data: { rate: 5.5 } });
    const invalid = await fetch(`${baseUrl}/api/v1/settings/tax/gst`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ rate: 101 }),
    });
    assert.equal(invalid.status, 400);
    assert.deepEqual(stored, { rate: 5.5 });
  } finally {
    Reflect.set(prisma.user, "findFirst", originalUserLookup);
    Reflect.set(prisma.storeSetting, "findUnique", originalFindSetting);
    Reflect.set(prisma.storeSetting, "upsert", originalUpsertSetting);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("checkout charge settings require permission and expose only public fees", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-charges-test-secret-1234567890";
  process.env.JWT_SECRET = secret;
  const originalUserLookup = prisma.user.findFirst;
  const originalFindSetting = prisma.storeSetting.findUnique;
  const originalUpsertSetting = prisma.storeSetting.upsert;
  const userId = "00000000-0000-4000-8000-000000000001";
  let stored:
    | {
        platformFee: string;
        shippingFee: string;
        codFee: string;
        freeShippingAbove: string | null;
        globalHsnCode: string | null;
      }
    | undefined;
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: userId,
    email: "charges@example.invalid",
    roles: [
      {
        role: {
          key: "TEST",
          permissions: [
            { permission: { key: "settings.read" } },
            { permission: { key: "settings.write" } },
          ],
        },
      },
    ],
  }));
  Reflect.set(prisma.storeSetting, "findUnique", async () =>
    stored ? { value: stored } : null,
  );
  Reflect.set(
    prisma.storeSetting,
    "upsert",
    async ({ create }: { create: { value: typeof stored; isPublic: boolean } }) => {
      assert.equal(create.isPublic, false);
      stored = create.value;
      return { value: stored };
    },
  );
  try {
    const token = await new SignJWT({ sid: userId })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(userId)
      .setIssuer("sheetal-api")
      .setAudience("sheetal-client")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = {
      "content-type": "application/json",
      origin: "http://localhost:3001",
      cookie: `sheetal_access=${token}; sheetal_csrf=charges-test`,
      "x-csrf-token": "charges-test",
    };
    const settings = {
      platformFee: "1.10",
      shippingFee: "5.20",
      codFee: "3.00",
      freeShippingAbove: "110",
      globalHsnCode: "9898",
    };
    const endpoint = `${baseUrl}/api/v1/settings/checkout/charges`;
    assert.equal((await fetch(endpoint)).status, 401);
    assert.equal(
      (
        await fetch(endpoint, {
          method: "PUT",
          headers,
          body: JSON.stringify(settings),
        })
      ).status,
      200,
    );
    assert.deepEqual(
      (await (await fetch(endpoint, { headers })).json()).data,
      settings,
    );
    assert.deepEqual((await (await fetch(`${endpoint}/public`)).json()).data, {
      platformFee: "1.10",
      shippingFee: "5.20",
      codFee: "3.00",
      freeShippingAbove: "110",
    });
    assert.equal(
      (
        await fetch(endpoint, {
          method: "PUT",
          headers,
          body: JSON.stringify({ ...settings, platformFee: "1.001" }),
        })
      ).status,
      400,
    );
    assert.deepEqual(stored, settings);
  } finally {
    Reflect.set(prisma.user, "findFirst", originalUserLookup);
    Reflect.set(prisma.storeSetting, "findUnique", originalFindSetting);
    Reflect.set(prisma.storeSetting, "upsert", originalUpsertSetting);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("COD payments confirm only COD-priced orders and retry idempotently", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-cod-test-secret-12345678901234";
  process.env.JWT_SECRET = secret;
  const originalUserLookup = prisma.user.findFirst;
  const originalOrderLookup = prisma.order.findUnique;
  const originalPaymentLookup = prisma.payment.findUnique;
  const originalTransaction = prisma.$transaction;
  const id = "00000000-0000-4000-8000-000000000001";
  let provider: "COD" | "RAZORPAY" = "RAZORPAY";
  let status = "PENDING";
  let confirmed = 0;
  let stored: { id: string; orderId: string; provider: string; status: string } | null =
    null;
  Reflect.set(prisma.user, "findFirst", async () => ({
    id,
    email: "cod@example.invalid",
    roles: [],
  }));
  const order = () => ({
    id,
    userId: id,
    checkoutProvider: provider,
    status,
    grandTotal: new Prisma.Decimal("121.00"),
    currency: "INR",
  });
  Reflect.set(prisma.order, "findUnique", async () => order());
  Reflect.set(prisma.payment, "findUnique", async () => stored);
  const transaction = {
    order: {
      findUniqueOrThrow: async () => order(),
      update: async () => {
        status = "CONFIRMED";
        confirmed++;
        return {};
      },
    },
    payment: {
      findFirst: async () => null,
      create: async () => {
        stored = { id, orderId: id, provider: "COD", status: "PENDING" };
        return stored;
      },
    },
    couponRedemption: { updateMany: async () => ({}) },
  };
  Reflect.set(
    prisma,
    "$transaction",
    async (callback: (tx: typeof transaction) => Promise<unknown>) =>
      callback(transaction),
  );
  try {
    const token = await new SignJWT({ sid: id })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(id)
      .setIssuer("sheetal-api")
      .setAudience("sheetal-client")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = {
      "content-type": "application/json",
      origin: "http://localhost:3001",
      cookie: `sheetal_access=${token}; sheetal_csrf=cod-test`,
      "x-csrf-token": "cod-test",
    };
    const post = (paymentProvider: string) =>
      fetch(`${baseUrl}/api/v1/payments/orders/${id}`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          provider: paymentProvider,
          idempotencyKey: "cod-payment-key-0001",
        }),
      });
    assert.equal((await post("COD")).status, 409);
    provider = "COD";
    assert.equal((await post("RAZORPAY")).status, 409);
    assert.equal((await post("COD")).status, 201);
    assert.equal(status, "CONFIRMED");
    assert.equal((await post("COD")).status, 200);
    assert.equal(confirmed, 1);
  } finally {
    Reflect.set(prisma.user, "findFirst", originalUserLookup);
    Reflect.set(prisma.order, "findUnique", originalOrderLookup);
    Reflect.set(prisma.payment, "findUnique", originalPaymentLookup);
    Reflect.set(prisma, "$transaction", originalTransaction);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("cancelling an order cancels its pending COD payment", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-cod-cancel-secret-123456789012";
  process.env.JWT_SECRET = secret;
  const originalUserLookup = prisma.user.findFirst;
  const originalTransaction = prisma.$transaction;
  const id = "00000000-0000-4000-8000-000000000001";
  let cancelled = false;
  Reflect.set(prisma.user, "findFirst", async () => ({
    id,
    email: "cod@example.invalid",
    roles: [],
  }));
  const transaction = {
    order: {
      findUnique: async () => ({
        id,
        userId: id,
        status: "CONFIRMED",
        couponRedemption: null,
      }),
      update: async () => ({ id, status: "CANCELLED" }),
    },
    inventoryTransaction: { findMany: async () => [] },
    payment: {
      updateMany: async ({
        where,
        data,
      }: {
        where: { orderId: string; provider: string; status: string };
        data: { status: string };
      }) => {
        assert.deepEqual(where, { orderId: id, provider: "COD", status: "PENDING" });
        assert.equal(data.status, "CANCELLED");
        cancelled = true;
        return { count: 1 };
      },
    },
  };
  Reflect.set(
    prisma,
    "$transaction",
    async (callback: (tx: typeof transaction) => Promise<unknown>) =>
      callback(transaction),
  );
  try {
    const token = await new SignJWT({ sid: id })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(id)
      .setIssuer("sheetal-api")
      .setAudience("sheetal-client")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const response = await fetch(`${baseUrl}/api/v1/orders/TEST-ORDER/cancel`, {
      method: "POST",
      headers: {
        origin: "http://localhost:3001",
        cookie: `sheetal_access=${token}; sheetal_csrf=cod-test`,
        "x-csrf-token": "cod-test",
      },
    });
    assert.equal(response.status, 200);
    assert.equal(cancelled, true);
  } finally {
    Reflect.set(prisma.user, "findFirst", originalUserLookup);
    Reflect.set(prisma, "$transaction", originalTransaction);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("cancelling one item of a multi-item order adjusts totals and releases only that stock", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-item-cancel-secret-1234567890";
  process.env.JWT_SECRET = secret;
  const originalUserLookup = prisma.user.findFirst;
  const originalTransaction = prisma.$transaction;
  const id = "00000000-0000-4000-8000-000000000001";
  const itemA = "00000000-0000-4000-8000-0000000000a1";
  const itemB = "00000000-0000-4000-8000-0000000000b2";
  const dec = (value: string) => new Prisma.Decimal(value);
  let shipments = 0;
  let otherProcessing = false;
  let orderUpdate: Record<string, unknown> | undefined;
  let itemUpdate: { where: { id: string }; data: { cancelledAt?: Date } } | undefined;
  let codAmount: unknown;
  const reservation = {
    id: "r1",
    type: "RESERVATION",
    quantityChange: 2,
    inventoryId: "inv-a",
  };
  Reflect.set(prisma.user, "findFirst", async () => ({
    id,
    email: "item@example.invalid",
    roles: [],
  }));
  const transaction = {
    order: {
      findUnique: async () => ({
        id,
        userId: id,
        status: "CONFIRMED",
        couponRedemption: null,
        itemsSubtotal: dec("1000"),
        discountTotal: dec("100"),
        taxTotal: dec("50"),
        grandTotal: dec("940"),
        payments: [],
        items: [
          {
            id: itemA,
            variantId: "var-a",
            quantity: 2,
            lineTotal: dec("400"),
            taxAmount: dec("20"),
            productNameSnapshot: "A",
            cancelledAt: null,
          },
          {
            id: itemB,
            variantId: "var-b",
            quantity: 1,
            lineTotal: dec("600"),
            taxAmount: dec("30"),
            productNameSnapshot: "B",
            cancelledAt: null,
            processingAt: otherProcessing ? new Date() : null,
          },
        ],
      }),
      update: async ({ data }: { data: Record<string, unknown> }) => {
        orderUpdate = data;
        return { id, status: "CONFIRMED" };
      },
    },
    shipment: { count: async () => shipments },
    orderItem: {
      update: async (args: NonNullable<typeof itemUpdate>) => {
        itemUpdate = args;
        return {};
      },
    },
    inventoryTransaction: {
      findMany: async () => [reservation],
      create: async () => ({}),
    },
    inventory: {
      findUniqueOrThrow: async () => ({
        id: "inv-a",
        variantId: "var-a",
        quantityReserved: 5,
      }),
      update: async () => ({}),
    },
    payment: {
      updateMany: async ({ data }: { data: { amount: unknown } }) => {
        codAmount = data.amount;
        return { count: 1 };
      },
    },
  };
  Reflect.set(
    prisma,
    "$transaction",
    async (callback: (tx: typeof transaction) => Promise<unknown>) =>
      callback(transaction),
  );
  try {
    const token = await new SignJWT({ sid: id })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(id)
      .setIssuer("sheetal-api")
      .setAudience("sheetal-client")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const call = () =>
      fetch(`${baseUrl}/api/v1/orders/TEST-ORDER/items/${itemA}/cancel`, {
        method: "POST",
        headers: {
          origin: "http://localhost:3001",
          cookie: `sheetal_access=${token}; sheetal_csrf=item-test`,
          "x-csrf-token": "item-test",
        },
      });
    const response = await call();
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal(itemUpdate?.where.id, itemA);
    assert.ok(itemUpdate?.data.cancelledAt);
    // Discount share is 100 * 400 / 1000 = 40, so the refund is 360.
    assert.equal(String(orderUpdate?.itemsSubtotal), "600");
    assert.equal(String(orderUpdate?.discountTotal), "60");
    assert.equal(String(orderUpdate?.taxTotal), "30");
    assert.equal(String(orderUpdate?.grandTotal), "580");
    assert.equal(String(codAmount), "580");
    assert.equal(orderUpdate?.status, undefined);

    otherProcessing = true;
    assert.equal((await call()).status, 200);
    assert.equal(orderUpdate?.status, "PROCESSING");

    shipments = 1;
    const shipped = await call();
    assert.equal(shipped.status, 409);
  } finally {
    Reflect.set(prisma.user, "findFirst", originalUserLookup);
    Reflect.set(prisma, "$transaction", originalTransaction);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("admin cancellation releases applied coupon redemptions", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-coupon-cancellation-secret-123456";
  process.env.JWT_SECRET = secret;
  const originalUserLookup = prisma.user.findFirst;
  const originalTransaction = prisma.$transaction;
  const id = "00000000-0000-4000-8000-000000000001";
  let couponReleased = false;
  Reflect.set(prisma.user, "findFirst", async () => ({
    id, email: null,
    roles: [{ role: { key: "TEST", permissions: [{ permission: { key: "orders.write" } }] } }],
  }));
  const transaction = {
    order: {
      findUniqueOrThrow: async () => ({ id, status: "CONFIRMED" }),
      update: async () => ({ id, status: "CANCELLED" }),
    },
    inventoryTransaction: { findMany: async () => [] },
    payment: { updateMany: async () => ({ count: 1 }) },
    couponRedemption: {
      updateMany: async ({ where, data }: { where: unknown; data: unknown }) => {
        assert.deepEqual(where, { orderId: id, status: { in: ["RESERVED", "APPLIED"] } });
        assert.deepEqual(data, { status: "RELEASED" });
        couponReleased = true;
        return { count: 1 };
      },
    },
  };
  Reflect.set(prisma, "$transaction", async (callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction));
  try {
    const token = await new SignJWT({ sid: id }).setProtectedHeader({ alg: "HS256" }).setSubject(id)
      .setIssuer("sheetal-api").setAudience("sheetal-client").setIssuedAt().setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const response = await fetch(`${baseUrl}/api/v1/orders/${id}/status`, {
      method: "PATCH",
      headers: { "content-type": "application/json", origin: "http://localhost:3001", cookie: `sheetal_access=${token}; sheetal_csrf=coupon-cancel`, "x-csrf-token": "coupon-cancel" },
      body: JSON.stringify({ status: "CANCELLED" }),
    });
    assert.equal(response.status, 200);
    assert.equal(couponReleased, true);
  } finally {
    Reflect.set(prisma.user, "findFirst", originalUserLookup);
    Reflect.set(prisma, "$transaction", originalTransaction);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("manual order product browsing returns images and enforces search validation", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-manual-product-secret-123456789";
  process.env.JWT_SECRET = secret;
  const originalUserLookup = prisma.user.findFirst;
  const originalProducts = prisma.productVariant.findMany;
  const id = "00000000-0000-4000-8000-000000000001";
  let canWrite = true;
  Reflect.set(prisma.user, "findFirst", async () => ({
    id, email: null,
    roles: [{ role: { key: "TEST", permissions: canWrite ? [{ permission: { key: "orders.write" } }] : [] } }],
  }));
  Reflect.set(prisma.productVariant, "findMany", async () => [{
    id, name: "Small", sku: "SKU", priceOverride: null, images: [],
    product: { name: "Dress", price: new Prisma.Decimal(100), images: [{ url: "/dress.jpg" }] },
    inventory: [{ quantityOnHand: 5, quantityReserved: 2 }],
  }]);
  try {
    const token = await new SignJWT({ sid: id }).setProtectedHeader({ alg: "HS256" }).setSubject(id)
      .setIssuer("sheetal-api").setAudience("sheetal-client").setIssuedAt().setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = { cookie: `sheetal_access=${token}` };
    canWrite = false;
    assert.equal((await fetch(`${baseUrl}/api/v1/orders/manual/products`, { headers })).status, 403);
    canWrite = true;
    assert.equal((await fetch(`${baseUrl}/api/v1/orders/manual/products?q=a`, { headers })).status, 400);
    const response = await fetch(`${baseUrl}/api/v1/orders/manual/products`, { headers });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { data: [{ id, name: "Small", sku: "SKU", productName: "Dress", price: "100", imageUrl: "/dress.jpg", available: 3 }] });
  } finally {
    Reflect.set(prisma.user, "findFirst", originalUserLookup);
    Reflect.set(prisma.productVariant, "findMany", originalProducts);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("manual order quotes and creation enforce permissions, stock, price and idempotency", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-manual-order-secret-123456789";
  process.env.JWT_SECRET = secret;
  const originalUserLookup = prisma.user.findFirst;
  const originalTransaction = prisma.$transaction;
  const actorId = "00000000-0000-4000-8000-000000000001";
  const variantId = "00000000-0000-4000-8000-000000000002";
  const customerId = "00000000-0000-4000-8000-000000000003";
  let canWrite = true;
  let canReadCustomers = false;
  let canRecordPayments = false;
  let price = "100";
  let reserved = 0;
  let createdCount = 0;
  let couponUses = 0;
  let couponMode = "BOTH";
  let couponScope = "ALL";
  let redeemed: { status: string; userId: string | null; amount: Prisma.Decimal } | undefined;
  const state: { saved: { id: string; idempotencyKey: string; note: string; data: Record<string, unknown> } | null } = { saved: null };
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: actorId, email: "admin@example.invalid",
    roles: [{ role: { key: "TEST", permissions: [
      ...(canWrite ? [{ permission: { key: "orders.write" } }] : []),
      ...(canReadCustomers ? [{ permission: { key: "customers.read" } }] : []),
      ...(canRecordPayments ? [{ permission: { key: "payments.record" } }] : []),
    ] } }],
  }));
  const transaction = {
    user: { findFirst: async () => ({ id: customerId }) },
    productVariant: { findMany: async () => [{
      id: variantId, productId: "product", name: "One size", sku: "SKU",
      priceOverride: null,
      product: { name: "Dress", price: new Prisma.Decimal(price), categories: [] },
      attributeValues: [], inventory: [{ quantityOnHand: 5, quantityReserved: reserved }],
    }] },
    storeSetting: { findUnique: async ({ where }: { where: { key: string } }) =>
      where.key === "tax.gst" ? { value: { rate: 10 } } : { value: { platformFee: "5", shippingFee: "10", codFee: "3", freeShippingAbove: null, globalHsnCode: null } } },
    coupon: { findFirst: async ({ where }: { where: { code: string } }) => where.code === "SAVE10" ? {
      id: "coupon", code: "SAVE10", type: "PERCENTAGE", value: new Prisma.Decimal(10),
      maximumDiscount: null, minimumSubtotal: null, scope: couponScope, categoryIds: ["category"], paymentMode: couponMode,
      totalLimit: 10, perUserLimit: 1,
    } : null },
    couponRedemption: {
      count: async () => couponUses,
      create: async ({ data }: { data: typeof redeemed }) => { redeemed = data; couponUses++; return {}; },
    },
    order: {
      findUnique: async ({ where, include }: { where: { idempotencyKey: string }; include: { statusHistory: { where: { note: string } } } }) => {
        if (!state.saved || state.saved.idempotencyKey !== where.idempotencyKey) return null;
        return { id: state.saved.id, statusHistory: state.saved.note === include.statusHistory.where.note ? [{ id: "history" }] : [] };
      },
      create: async ({ data }: { data: Record<string, unknown> & { idempotencyKey: string; statusHistory: { create: { note: string } } } }) => {
        createdCount++;
        state.saved = { id: "order-id", idempotencyKey: data.idempotencyKey, note: data.statusHistory.create.note, data };
        return { id: "order-id", orderNumber: "ST-TEST", items: [], payments: [] };
      },
    },
    inventory: {
      findMany: async () => [{ id: "inventory", quantityOnHand: 5, quantityReserved: reserved }],
      update: async ({ data }: { data: { quantityReserved: { increment: number } } }) => { reserved += data.quantityReserved.increment; },
    },
    inventoryTransaction: { create: async () => ({}) },
  };
  Reflect.set(prisma, "$transaction", async (callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction));
  try {
    const token = await new SignJWT({ sid: actorId }).setProtectedHeader({ alg: "HS256" }).setSubject(actorId)
      .setIssuer("sheetal-api").setAudience("sheetal-client").setIssuedAt().setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = { "content-type": "application/json", origin: "http://localhost:3001", cookie: `sheetal_access=${token}; sheetal_csrf=manual-test`, "x-csrf-token": "manual-test" };
    const call = (path: string, body: unknown) => fetch(`${baseUrl}/api/v1/orders/manual${path}`, { method: "POST", headers, body: JSON.stringify(body) });
    const items = [{ variantId, quantity: 2 }];
    canWrite = false;
    assert.equal((await call("/quote", { items, paymentMethod: "COD" })).status, 403);
    canWrite = true;
    const quoteResponse = await call("/quote", { items, paymentMethod: "COD" });
    assert.equal(quoteResponse.status, 200);
    const quote = (await quoteResponse.json() as { data: { total: string; tax: string; fingerprint: string } }).data;
    assert.equal(quote.total, "218");
    assert.equal(quote.tax, "18.18");
    const payload = {
      customerId: null, email: "customer@example.invalid",
      address: { recipientName: "Customer", phone: "1234567890", addressLine1: "Street", addressLine2: "", locality: "", city: "City", region: "State", postalCode: "123456", countryCode: "IN" },
      items, paymentMethod: "COD", paymentReference: "", customerNote: "",
      quoteFingerprint: quote.fingerprint, idempotencyKey: "00000000-0000-4000-8000-000000000004",
    };
    assert.equal((await call("", { ...payload, customerId })).status, 403);
    price = "101";
    assert.equal((await call("", payload)).status, 409);
    assert.equal(createdCount, 0);
    price = "100";
    const created = await call("", payload);
    assert.equal(created.status, 201, await created.clone().text());
    assert.equal(createdCount, 1);
    assert.equal(reserved, 2);
    assert.equal(String(state.saved?.data.grandTotal), "218");
    assert.equal((state.saved?.data.payments as { create: { status: string } }).create.status, "PENDING");
    assert.equal((await call("", payload)).status, 201);
    assert.equal(createdCount, 1);
    assert.equal(reserved, 2);
    assert.equal((await call("", { ...payload, email: "other@example.invalid" })).status, 409);
    assert.equal((await call("/quote", { items: [{ variantId, quantity: 4 }], paymentMethod: "COD" })).status, 409);
    const prepaidQuote = (await (await call("/quote", { items, paymentMethod: "MANUAL" })).json() as { data: { fingerprint: string } }).data;
    assert.equal((await call("", { ...payload, paymentMethod: "MANUAL", quoteFingerprint: prepaidQuote.fingerprint, idempotencyKey: "00000000-0000-4000-8000-000000000005" })).status, 400);
    assert.equal((await call("", { ...payload, paymentMethod: "MANUAL", paymentReference: "PAY-123", quoteFingerprint: prepaidQuote.fingerprint, idempotencyKey: "00000000-0000-4000-8000-000000000005" })).status, 403);
    canReadCustomers = true;
    canRecordPayments = true;
    const prepaid = await call("", { ...payload, customerId, paymentMethod: "MANUAL", paymentReference: "PAY-123", quoteFingerprint: prepaidQuote.fingerprint, idempotencyKey: "00000000-0000-4000-8000-000000000005" });
    assert.equal(prepaid.status, 201, await prepaid.clone().text());
    assert.equal(state.saved?.data.userId, customerId);
    assert.equal((state.saved?.data.payments as { create: { status: string; provider: string; providerPaymentId: string } }).create.status, "CAPTURED");
    assert.equal((state.saved?.data.payments as { create: { providerPaymentId: string } }).create.providerPaymentId, "manual:PAY-123");
    assert.equal(reserved, 4);
    const couponItems = [{ variantId, quantity: 1 }];
    assert.equal((await call("/quote", { items: couponItems, paymentMethod: "COD", couponCode: "SAVE10", customerId: null })).status, 400);
    couponMode = "COD";
    assert.equal((await call("/quote", { items: couponItems, paymentMethod: "MANUAL", couponCode: "SAVE10", customerId })).status, 400);
    couponMode = "BOTH";
    couponScope = "CATEGORY";
    assert.equal((await call("/quote", { items: couponItems, paymentMethod: "COD", couponCode: "SAVE10", customerId })).status, 400);
    couponScope = "ALL";
    const couponQuoteResponse = await call("/quote", { items: couponItems, paymentMethod: "COD", couponCode: "save10", customerId });
    assert.equal(couponQuoteResponse.status, 200);
    const couponQuote = (await couponQuoteResponse.json() as { data: { total: string; discount: string; couponCode: string; fingerprint: string } }).data;
    assert.equal(couponQuote.discount, "10");
    assert.equal(couponQuote.total, "108");
    assert.equal(couponQuote.couponCode, "SAVE10");
    const discounted = { ...payload, customerId, items: couponItems, couponCode: "save10", quoteFingerprint: couponQuote.fingerprint, idempotencyKey: "00000000-0000-4000-8000-000000000006" };
    const discountedOrder = await call("", discounted);
    assert.equal(discountedOrder.status, 201, await discountedOrder.clone().text());
    assert.equal(String(state.saved?.data.discountTotal), "10");
    assert.equal(state.saved?.data.couponId, "coupon");
    assert.equal(redeemed?.status, "APPLIED");
    assert.equal(redeemed?.userId, customerId);
    assert.equal(String(redeemed?.amount), "10");
    assert.equal((await call("", discounted)).status, 201);
    assert.equal(couponUses, 1);
    assert.equal((await call("/quote", { items: couponItems, paymentMethod: "COD", couponCode: "SAVE10", customerId })).status, 409);
  } finally {
    Reflect.set(prisma.user, "findFirst", originalUserLookup);
    Reflect.set(prisma, "$transaction", originalTransaction);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("item processing requires permission and advances the order only when all active items are processing", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-item-processing-secret-123456";
  process.env.JWT_SECRET = secret;
  const originalUserLookup = prisma.user.findFirst;
  const originalTransaction = prisma.$transaction;
  const id = "00000000-0000-4000-8000-000000000001";
  const items = [
    { id: "00000000-0000-4000-8000-0000000000a1", productNameSnapshot: "A", quantity: 1, processingAt: null as Date | null, cancelledAt: null as Date | null },
    { id: "00000000-0000-4000-8000-0000000000b2", productNameSnapshot: "B", quantity: 1, processingAt: null as Date | null, cancelledAt: null as Date | null },
  ];
  let status = "CONFIRMED";
  let allowed = true;
  let shipments = 0;
  Reflect.set(prisma.user, "findFirst", async () => ({
    id, email: "admin@example.invalid",
    roles: [{ role: { key: "TEST", permissions: allowed ? [{ permission: { key: "orders.write" } }] : [] } }],
  }));
  const transaction = {
    order: {
      findUnique: async () => ({ id, status, items }),
      findUniqueOrThrow: async () => ({ id, status, items }),
      update: async ({ data }: { data: { status?: string } }) => {
        status = data.status ?? status;
        return { id, status, items };
      },
    },
    orderItem: {
      update: async ({ where, data }: { where: { id: string }; data: { processingAt: Date } }) => {
        const item = items.find((entry) => entry.id === where.id);
        assert.ok(item);
        item.processingAt = data.processingAt;
      },
    },
    shipment: { count: async () => shipments },
  };
  Reflect.set(prisma, "$transaction", async (callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction));
  try {
    const token = await new SignJWT({ sid: id }).setProtectedHeader({ alg: "HS256" }).setSubject(id)
      .setIssuer("sheetal-api").setAudience("sheetal-client").setIssuedAt().setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const call = (itemId: string) => fetch(`${baseUrl}/api/v1/orders/TEST-ORDER/items/${itemId}/status`, {
      method: "PATCH",
      headers: { "content-type": "application/json", origin: "http://localhost:3001", cookie: `sheetal_access=${token}; sheetal_csrf=item-processing`, "x-csrf-token": "item-processing" },
      body: JSON.stringify({ status: "PROCESSING" }),
    });
    allowed = false;
    assert.equal((await call(items[0].id)).status, 403);
    allowed = true;
    shipments = 1;
    assert.equal((await call(items[0].id)).status, 409);
    shipments = 0;
    assert.equal((await call(items[0].id)).status, 200);
    assert.equal(status, "CONFIRMED");
    assert.ok(items[0].processingAt);
    assert.equal((await call(items[0].id)).status, 409);
    assert.equal((await call(items[1].id)).status, 200);
    assert.equal(status, "PROCESSING");
    status = "CONFIRMED";
    items[1].processingAt = null;
    const bulk = await fetch(`${baseUrl}/api/v1/orders/${id}/status`, {
      method: "PATCH",
      headers: { "content-type": "application/json", origin: "http://localhost:3001", cookie: `sheetal_access=${token}; sheetal_csrf=item-processing`, "x-csrf-token": "item-processing" },
      body: JSON.stringify({ status: "PROCESSING" }),
    });
    assert.equal(bulk.status, 200);
    assert.equal(status, "PROCESSING");
  } finally {
    Reflect.set(prisma.user, "findFirst", originalUserLookup);
    Reflect.set(prisma, "$transaction", originalTransaction);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("order list filters by status, date and search and attaches item images", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-order-list-test-secret-123456";
  process.env.JWT_SECRET = secret;
  const originalUserLookup = prisma.user.findFirst;
  const originalTransaction = prisma.$transaction;
  const originalImages = prisma.productImage.findMany;
  const originalProducts = prisma.product.findMany;
  const originalOrderFindMany = prisma.order.findMany;
  const originalOrderCount = prisma.order.count;
  const id = "00000000-0000-4000-8000-000000000001";
  const productId = "00000000-0000-4000-8000-000000000002";
  let where: Record<string, unknown> | undefined;
  Reflect.set(prisma.user, "findFirst", async () => ({
    id,
    email: "a@example.invalid",
    roles: [],
  }));
  Reflect.set(prisma, "$transaction", async (queries: unknown[]) => {
    void queries;
    return [
      [
        {
          id,
          userId: id,
          orderNumber: "ORD-1",
          status: "SHIPPED",
          items: [
            {
              id,
              productId,
              variantId: null,
              attributesSnapshot: [
                { key: "color", name: "Color", value: "Light Pink" },
              ],
            },
          ],
          payments: [],
        },
      ],
      1,
    ];
  });
  Reflect.set(prisma.order, "findMany", (args: { where: Record<string, unknown> }) => {
    where = args.where;
    return Promise.resolve([]);
  });
  Reflect.set(prisma.order, "count", () => Promise.resolve(1));
  Reflect.set(prisma.productImage, "findMany", async () => [
    { productId, variantId: null, color: "Black", url: "https://img.test/black.jpg" },
    {
      productId,
      variantId: null,
      color: "light pink",
      url: "https://img.test/pink.jpg",
    },
  ]);
  Reflect.set(prisma.product, "findMany", async () => [
    { id: productId, slug: "mini-dress" },
  ]);
  try {
    const token = await new SignJWT({ sid: id })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(id)
      .setIssuer("sheetal-api")
      .setAudience("sheetal-client")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const response = await fetch(
      `${baseUrl}/api/v1/orders?statuses=SHIPPED,DELIVERED&from=2026-01-01T00:00:00.000Z&q=dress`,
      { headers: { cookie: `sheetal_access=${token}` } },
    );
    assert.equal(response.status, 200);
    const body = (await response.json()) as {
      data: { items: { imageUrl: string | null; productSlug: string | null }[] }[];
    };
    assert.equal(body.data[0]?.items[0]?.imageUrl, "https://img.test/pink.jpg");
    assert.equal(body.data[0]?.items[0]?.productSlug, "mini-dress");
    assert.deepEqual(where?.status, { in: ["SHIPPED", "DELIVERED"] });
    assert.equal(where?.userId, id);
    assert.ok(where?.createdAt);
    assert.ok(where?.OR);
    const bad = await fetch(`${baseUrl}/api/v1/orders?statuses=NOPE`, {
      headers: { cookie: `sheetal_access=${token}` },
    });
    assert.equal(bad.status, 400);
  } finally {
    Reflect.set(prisma.user, "findFirst", originalUserLookup);
    Reflect.set(prisma, "$transaction", originalTransaction);
    Reflect.set(prisma.order, "findMany", originalOrderFindMany);
    Reflect.set(prisma.order, "count", originalOrderCount);
    Reflect.set(prisma.productImage, "findMany", originalImages);
    Reflect.set(prisma.product, "findMany", originalProducts);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("checkout snapshots inclusive category GST before discounts without adding it twice", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-checkout-gst-test-secret-123456";
  process.env.JWT_SECRET = secret;
  const originalUserLookup = prisma.user.findFirst;
  const originalOrderLookup = prisma.order.findUnique;
  const originalTransaction = prisma.$transaction;
  const id = "00000000-0000-4000-8000-000000000001";
  let accountEmail: string | null = "gst-test@example.invalid";
  Reflect.set(prisma.user, "findFirst", async () => ({
    id,
    email: accountEmail,
    roles: [],
  }));
  Reflect.set(prisma.order, "findUnique", async () => null);
  let orderData:
    | {
        email: string;
        itemsSubtotal: Prisma.Decimal;
        taxTotal: Prisma.Decimal;
        discountTotal: Prisma.Decimal;
        shippingTotal: Prisma.Decimal;
        platformTotal: Prisma.Decimal;
        codTotal: Prisma.Decimal;
        checkoutProvider: string | undefined;
        grandTotal: Prisma.Decimal;
        items: { create: { taxAmount: Prisma.Decimal }[] };
      }
    | undefined;
  let orderCreateCount = 0;
  const address = {
    id,
    recipientName: "Test",
    phone: "1234567890",
    addressLine1: "A",
    addressLine2: null,
    locality: "B",
    city: "C",
    region: "D",
    postalCode: "1",
    countryCode: "IN",
  };
  const transaction = {
    $queryRaw: async () => [],
    $executeRaw: async () => 1,
    address: {
      findMany: async ({
        where,
      }: {
        where: { userId: string; deletedAt: null; id: { in: string[] } };
      }) => {
        assert.equal(where.userId, id);
        assert.equal(where.deletedAt, null);
        return where.id.in.includes(id) ? [address] : [];
      },
    },
    cart: {
      findFirst: async () => ({
        id,
        currency: "INR",
        items: [
          {
            quantity: 1,
            variant: {
              id,
              productId: id,
              isActive: true,
              deletedAt: null,
              sku: "TEST",
              name: "One",
              priceOverride: null,
              attributeValues: [],
              product: {
                status: "ACTIVE",
                deletedAt: null,
                price: new Prisma.Decimal(118),
                name: "Test",
                categories: [
                  { categoryId: id, category: { gstRate: new Prisma.Decimal(5) } },
                ],
              },
            },
          },
        ],
      }),
      update: async () => ({}),
    },
    storeSetting: {
      findUnique: async ({ where }: { where: { key: string } }) =>
        where.key === "tax.gst"
          ? { value: { rate: 18 } }
          : {
              value: {
                platformFee: "1.10",
                shippingFee: "5.20",
                codFee: "3.00",
                freeShippingAbove: "110",
                globalHsnCode: null,
              },
            },
    },
    coupon: {
      findFirst: async () => ({
        id,
        code: "TEST",
        type: "FIXED_AMOUNT",
        value: new Prisma.Decimal(10),
        maximumDiscount: null,
        minimumSubtotal: null,
        scope: "ALL",
        categoryIds: [],
        paymentMode: "BOTH",
        startsAt: null,
        endsAt: null,
        totalLimit: null,
        perUserLimit: null,
      }),
    },
    couponRedemption: { count: async () => 0, create: async () => ({}) },
    order: {
      create: async ({ data }: { data: typeof orderData }) => {
        orderCreateCount += 1;
        orderData = data;
        return { id };
      },
    },
    inventory: {
      findMany: async () => [{ id, quantityOnHand: 1, quantityReserved: 0 }],
      update: async () => ({}),
    },
    inventoryTransaction: { create: async () => ({}) },
  };
  Reflect.set(
    prisma,
    "$transaction",
    async (callback: (tx: typeof transaction) => Promise<unknown>) =>
      callback(transaction),
  );
  try {
    const token = await new SignJWT({ sid: "00000000-0000-4000-8000-000000000002" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(id)
      .setIssuer("sheetal-api")
      .setAudience("sheetal-client")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const changedFee = await fetch(`${baseUrl}/api/v1/checkout`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3001",
        cookie: `sheetal_access=${token}; sheetal_csrf=gst-test-token`,
        "x-csrf-token": "gst-test-token",
      },
      body: JSON.stringify({
        shippingAddressId: id,
        billingAddressId: id,
        paymentMethod: "COD",
        expectedCodFee: "2.99",
        idempotencyKey: "gst-test-order-changed-fee",
      }),
    });
    assert.equal(changedFee.status, 409);
    assert.equal((await changedFee.json()).error.code, "COD_FEE_CHANGED");
    assert.equal(orderCreateCount, 0);
    const response = await fetch(`${baseUrl}/api/v1/checkout`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3001",
        cookie: `sheetal_access=${token}; sheetal_csrf=gst-test-token`,
        "x-csrf-token": "gst-test-token",
      },
      body: JSON.stringify({
        shippingAddressId: id,
        billingAddressId: id,
        couponCode: "TEST",
        paymentMethod: "COD",
        expectedCodFee: "3.00",
        idempotencyKey: "gst-test-order-0001",
      }),
    });
    assert.equal(response.status, 201);
    assert.ok(orderData);
    assert.equal(orderData.email, "gst-test@example.invalid");
    assert.equal(orderData.itemsSubtotal.toFixed(2), "118.00");
    assert.equal(orderData.discountTotal.toFixed(2), "10.00");
    assert.equal(orderData.taxTotal.toFixed(2), "5.62");
    assert.equal(orderData.items.create[0]?.taxAmount.toFixed(2), "5.62");
    assert.equal(orderData.shippingTotal.toFixed(2), "5.20");
    assert.equal(orderData.platformTotal.toFixed(2), "1.10");
    assert.equal(orderData.codTotal.toFixed(2), "3.00");
    assert.equal(orderData.checkoutProvider, "COD");
    assert.equal(orderData.grandTotal.toFixed(2), "117.30");
    const invalidAddress = await fetch(`${baseUrl}/api/v1/checkout`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3001",
        cookie: `sheetal_access=${token}; sheetal_csrf=gst-test-token`,
        "x-csrf-token": "gst-test-token",
      },
      body: JSON.stringify({
        shippingAddressId: id,
        billingAddressId: "00000000-0000-4000-8000-000000000003",
        paymentMethod: "COD",
        idempotencyKey: "gst-test-order-foreign",
      }),
    });
    assert.equal(invalidAddress.status, 400);
    assert.equal((await invalidAddress.json()).error.code, "INVALID_ADDRESS");
    accountEmail = null;
    const checkout = (contactEmail?: string) =>
      fetch(`${baseUrl}/api/v1/checkout`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:3001",
          cookie: `sheetal_access=${token}; sheetal_csrf=gst-test-token`,
          "x-csrf-token": "gst-test-token",
        },
        body: JSON.stringify({
          shippingAddressId: id,
          idempotencyKey: "gst-test-order-0002",
          ...(contactEmail === undefined ? {} : { contactEmail }),
        }),
      });
    assert.equal((await checkout()).status, 400);
    assert.equal((await checkout("invalid")).status, 400);
    assert.equal((await checkout("delivery@example.invalid")).status, 201);
    assert.equal(orderData.email, "delivery@example.invalid");
    assert.equal(orderData.codTotal.toFixed(2), "0.00");
  } finally {
    Reflect.set(prisma.user, "findFirst", originalUserLookup);
    Reflect.set(prisma.order, "findUnique", originalOrderLookup);
    Reflect.set(prisma, "$transaction", originalTransaction);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("collection filter rejects invalid values and product updates require authentication", async () => {
  const invalidFilter = await fetch(`${baseUrl}/api/v1/products?collection=false`);
  assert.equal(invalidFilter.status, 400);

  const update = await fetch(
    `${baseUrl}/api/v1/products/00000000-0000-4000-8000-000000000001`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ isCollection: true }),
    },
  );
  assert.equal(update.status, 401);
});

test("homepage promotion editing requires authentication", async () => {
  for (const [path, method] of [
    ["/api/v1/homepage-promotion/text", "PUT"],
    ["/api/v1/homepage-promotion/images/left", "POST"],
    [
      "/api/v1/homepage-promotion/images/00000000-0000-4000-8000-000000000001",
      "DELETE",
    ],
  ] as const) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { "content-type": "application/json" },
      body: method === "DELETE" ? undefined : "{}",
    });
    assert.equal(response.status, 401);
  }
});

test("Instagram Diaries mutations require authentication", async () => {
  for (const [path, method] of [
    ["/api/v1/instagram-diaries", "POST"],
    ["/api/v1/instagram-diaries/00000000-0000-4000-8000-000000000001", "PATCH"],
    ["/api/v1/instagram-diaries/00000000-0000-4000-8000-000000000001", "DELETE"],
  ] as const) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { "content-type": "application/json" },
      body: method === "DELETE" ? undefined : "{}",
    });

    assert.equal(response.status, 401);
  }
});

test("testimonial mutations require authentication", async () => {
  for (const [path, method] of [
    ["/api/v1/testimonials", "POST"],
    ["/api/v1/testimonials/00000000-0000-4000-8000-000000000001", "PATCH"],
    ["/api/v1/testimonials/00000000-0000-4000-8000-000000000001", "DELETE"],
  ] as const) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { "content-type": "application/json" },
      body: method === "DELETE" ? undefined : "{}",
    });
    assert.equal(response.status, 401);
  }
});

test("text page mutations and the admin list require authentication", async () => {
  for (const [path, method] of [
    ["/api/v1/text-pages", "POST"],
    ["/api/v1/text-pages/manage/all", "GET"],
    ["/api/v1/text-pages/00000000-0000-4000-8000-000000000001", "PATCH"],
    ["/api/v1/text-pages/00000000-0000-4000-8000-000000000001", "DELETE"],
  ] as const) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { "content-type": "application/json" },
      body: method === "POST" || method === "PATCH" ? "{}" : undefined,
    });
    assert.equal(response.status, 401, `${method} ${path}`);
  }
});

test("text page input is sanitized and slugs are validated", async () => {
  const { textPageSchema } = await import("./modules/settings/text-pages.routes.js");
  const parsed = textPageSchema.parse({
    title: " Shipping policy ",
    slug: "Shipping-Policy",
    contentHtml:
      '<h2>Hi</h2><script>alert(1)</script><a href="javascript:x">x</a><p onclick="x">ok</p>',
  });
  assert.equal(parsed.slug, "shipping-policy");
  assert.equal(parsed.isPublished, true);
  assert.ok(!/script|javascript|onclick/.test(parsed.contentHtml));
  assert.equal(
    textPageSchema.safeParse({ title: "A", slug: "bad slug", contentHtml: "<p>x</p>" })
      .success,
    false,
  );
  assert.equal(
    textPageSchema.safeParse({ title: "A", slug: "a", contentHtml: "<p> </p>" })
      .success,
    false,
  );
});

test("text-page colors and image-only content survive sanitization without unsafe markup", async () => {
  const { textPageSchema } = await import("./modules/settings/text-pages.routes.js");
  const { sanitizePageHtml } = await import("./modules/settings/sanitize-page-html.js");
  const image = `data:image/jpeg;base64,${Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    Buffer.alloc(100_000),
    Buffer.from([0xff, 0xd9]),
  ]).toString("base64")}`;
  const html = `<img src="${image}" alt="Studio &amp; collection" onerror="alert(1)">`;
  const parsed = textPageSchema.parse({ title: "Image page", slug: "image-page", contentHtml: html });
  assert.ok(parsed.contentHtml.includes(image));
  assert.ok(parsed.contentHtml.includes('alt="Studio &amp; collection"'));
  assert.doesNotMatch(parsed.contentHtml, /onerror/);
  const colors = sanitizePageHtml('<p><span style="color:rgb(189, 153, 81);position:fixed;background-image:url(https://example.invalid)">Gold</span></p><span style="color:#123abc">Hex</span><span style="color:expression(alert(1))">Bad</span>');
  assert.match(colors, /color:rgb\(189, 153, 81\)/);
  assert.match(colors, /color:#123abc/);
  assert.doesNotMatch(colors, /position|background|url\(|expression/);
  for (const src of ["javascript:alert(1)", "data:image/svg+xml;base64,PHN2Zz4=", "https://example.invalid/image.jpg", "data:image/jpeg;base64,bm90YW5pbWFnZQ=="]) {
    const result = textPageSchema.safeParse({ title: "Bad", slug: "bad", contentHtml: `<img src="${src}">` });
    assert.equal(result.success, false, src);
  }
  assert.equal(textPageSchema.safeParse({ title: "Too large", slug: "too-large", contentHtml: "x".repeat(2_000_001) }).success, false);
});

test("About Us layout is editable, sanitized, published and deleted with its page", async () => {
  const { defaultAboutPageLayout, defaultHomepageAbout, aboutPageLayoutSchema, aboutPageKey } = await import("./modules/settings/about-page.js");
  const secret = "isolated-about-page-test-secret-123456789";
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = secret;
  const id = "00000000-0000-4000-8000-000000000001";
  const originals = {
    user: prisma.user.findFirst,
    findFirst: prisma.textPage.findFirst,
    findMany: prisma.textPage.findMany,
    setting: prisma.storeSetting.findUnique,
    transaction: prisma.$transaction,
  };
  let page = { id, slug: "about-us", title: "About us", contentHtml: "<p>Existing content</p>", isPublished: true, updatedAt: new Date() };
  let exists = true;
  let stored: unknown = null;
  let canWrite = true;
  Reflect.set(prisma.user, "findFirst", async () => ({
    id, email: "editor@example.invalid",
    roles: [{ role: { key: "TEST", permissions: canWrite ? [{ permission: { key: "banners.write" } }] : [] } }],
  }));
  Reflect.set(prisma.textPage, "findMany", async () => exists ? [page] : []);
  Reflect.set(prisma.textPage, "findFirst", async ({ where }: { where: { slug: string; isPublished?: boolean } }) =>
    exists && (!where.isPublished || page.isPublished) && where.slug === page.slug
      ? { id, slug: page.slug, title: page.title, contentHtml: page.contentHtml, updatedAt: page.updatedAt }
      : null,
  );
  Reflect.set(prisma.storeSetting, "findUnique", async ({ where }: { where: { key: string } }) => {
    assert.equal(where.key, aboutPageKey(id));
    return stored ? { value: stored } : null;
  });
  const tx = {
    textPage: {
      update: async ({ data }: { data: typeof page }) => {
        page = { ...page, ...data };
        return page;
      },
      deleteMany: async () => {
        const count = exists ? 1 : 0;
        exists = false;
        return { count };
      },
    },
    storeSetting: {
      findUnique: async ({ where }: { where: { key: string } }) => {
        assert.equal(where.key, aboutPageKey(id));
        return stored ? { value: stored } : null;
      },
      upsert: async ({ where, update }: { where: { key: string }; update: { value: unknown } }) => {
        assert.equal(where.key, aboutPageKey(id));
        stored = update.value;
      },
      deleteMany: async ({ where }: { where: { key: string } }) => {
        assert.equal(where.key, aboutPageKey(id));
        stored = null;
      },
    },
  };
  Reflect.set(prisma, "$transaction", async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx));
  try {
    const token = await new SignJWT({ sid: id }).setProtectedHeader({ alg: "HS256" }).setSubject(id)
      .setIssuer("sheetal-api").setAudience("sheetal-client").setIssuedAt().setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = {
      "content-type": "application/json",
      origin: "http://localhost:3001",
      cookie: `sheetal_access=${token}; sheetal_csrf=about-test`,
      "x-csrf-token": "about-test",
    };
    const url = `${baseUrl}/api/v1/text-pages/slug/about-us`;
    const initial = await (await fetch(url)).json();
    assert.equal(initial.data.contentHtml, "<p>Existing content</p>");
    assert.deepEqual(initial.data.aboutLayout, defaultAboutPageLayout);
    const homepageUrl = `${baseUrl}/api/v1/text-pages/homepage-about`;
    assert.deepEqual((await (await fetch(homepageUrl)).json()).data, defaultHomepageAbout);
    const { homepage: originalHomepage, ...legacyLayout } = defaultAboutPageLayout;
    assert.deepEqual(aboutPageLayoutSchema.parse(legacyLayout).homepage, originalHomepage);
    const layout = {
      ...defaultAboutPageLayout,
      homepage: {
        ...defaultHomepageAbout,
        heading: "Our homepage story",
        description: "Updated homepage description",
        image: { src: "data:image/jpeg;base64,/9j/2Q==", alt: "Homepage upload" },
        buttonLabel: "Read our story",
      },
      hero: { src: "data:image/jpeg;base64,/9j/2Q==", alt: "New banner" },
      storyHeading: "Edited story",
      storyHtml: '<p><span style="color: #bd9951">Updated</span></p><img src="data:image/jpeg;base64,/9j/2Q==" alt="Inserted image"><script>alert(1)</script><a href="javascript:x">Link</a>',
    };
    const body = { title: "Our story", slug: "about-us", contentHtml: "<p>Journey updated</p>", isPublished: true, aboutLayout: layout };
    canWrite = false;
    assert.equal((await fetch(`${baseUrl}/api/v1/text-pages/${id}`, { method: "PATCH", headers, body: JSON.stringify(body) })).status, 403);
    canWrite = true;
    assert.equal((await fetch(`${baseUrl}/api/v1/text-pages/${id}`, { method: "PATCH", headers, body: JSON.stringify({ ...body, aboutLayout: { ...layout, hero: { src: "javascript:alert(1)", alt: "" } } }) })).status, 400);
    assert.equal(stored, null);
    assert.equal((await fetch(`${baseUrl}/api/v1/text-pages/${id}`, { method: "PATCH", headers, body: JSON.stringify({ ...body, aboutLayout: { ...layout, homepage: { ...layout.homepage, heading: "" } } }) })).status, 400);
    assert.equal((await fetch(`${baseUrl}/api/v1/text-pages/${id}`, { method: "PATCH", headers, body: JSON.stringify(body) })).status, 200);
    assert.deepEqual((await (await fetch(homepageUrl)).json()).data, layout.homepage);
    const published = await (await fetch(url)).json();
    assert.equal(published.data.title, "Our story");
    assert.equal(published.data.contentHtml, "<p>Journey updated</p>");
    assert.equal(published.data.aboutLayout.storyHeading, "Edited story");
    assert.equal(published.data.aboutLayout.hero.src, layout.hero.src);
    assert.doesNotMatch(published.data.aboutLayout.storyHtml, /script|javascript/);
    assert.match(published.data.aboutLayout.storyHtml, /color:\s*#bd9951/);
    assert.match(published.data.aboutLayout.storyHtml, /alt="Inserted image"/);
    const managed = await (await fetch(`${baseUrl}/api/v1/text-pages/manage/all`, { headers })).json();
    assert.equal(managed.data[0].aboutLayout.storyHeading, "Edited story");
    const withoutLayout = { title: body.title, slug: body.slug, contentHtml: body.contentHtml, isPublished: body.isPublished };
    const savedWithoutLayout = await (await fetch(`${baseUrl}/api/v1/text-pages/${id}`, { method: "PATCH", headers, body: JSON.stringify(withoutLayout) })).json();
    assert.equal(savedWithoutLayout.data.aboutLayout.storyHeading, "Edited story");
    const pixels = Buffer.alloc(640 * 640 * 3);
    let random = 1;
    for (let i = 0; i < pixels.length; i++) {
      random = (Math.imul(random, 1664525) + 1013904223) | 0;
      pixels[i] = random >>> 24;
    }
    const jpeg = await sharp(pixels, { raw: { width: 640, height: 640, channels: 3 } }).jpeg({ quality: 85 }).toBuffer();
    const largeImage = { src: `data:image/jpeg;base64,${jpeg.toString("base64")}`, alt: "Test" };
    const largeBody = JSON.stringify({ ...body, aboutLayout: { ...layout, homepage: { ...layout.homepage, image: largeImage }, hero: largeImage, journeyImage: largeImage, storyImage: largeImage, craftImage: largeImage } });
    assert.ok(Buffer.byteLength(largeBody) > 1024 * 1024);
    assert.equal((await fetch(`${baseUrl}/api/v1/text-pages/${id}`, { method: "PATCH", headers, body: largeBody })).status, 200);
    assert.equal((await fetch(`${baseUrl}/api/v1/text-pages/${id}`, { method: "PATCH", headers, body: JSON.stringify({ ...body, isPublished: false }) })).status, 200);
    assert.equal((await fetch(url)).status, 404);
    assert.deepEqual((await (await fetch(homepageUrl)).json()).data, layout.homepage);
    assert.equal((await fetch(`${baseUrl}/api/v1/text-pages/${id}`, { method: "DELETE", headers })).status, 204);
    assert.equal(stored, null);
    assert.deepEqual((await (await fetch(homepageUrl)).json()).data, defaultHomepageAbout);
  } finally {
    process.env.JWT_SECRET = previousSecret;
    Reflect.set(prisma.user, "findFirst", originals.user);
    Reflect.set(prisma.textPage, "findFirst", originals.findFirst);
    Reflect.set(prisma.textPage, "findMany", originals.findMany);
    Reflect.set(prisma.storeSetting, "findUnique", originals.setting);
    Reflect.set(prisma, "$transaction", originals.transaction);
  }
});

test("article mutations require authentication", async () => {
  for (const [path, method] of [
    ["/api/v1/articles", "POST"],
    ["/api/v1/articles/00000000-0000-4000-8000-000000000001", "PATCH"],
    ["/api/v1/articles/00000000-0000-4000-8000-000000000001", "DELETE"],
  ] as const) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: { "content-type": "application/json" },
      body: method === "DELETE" ? undefined : "{}",
    });
    assert.equal(response.status, 401);
  }
});

test("article list rejects invalid limits", async () => {
  const response = await fetch(`${baseUrl}/api/v1/articles?limit=0`);
  assert.equal(response.status, 400);
});

test("banner destination search is permission-protected, paginated and limited to published destinations", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-banner-destinations-secret-123456";
  process.env.JWT_SECRET = secret;
  const originals = {
    user: prisma.user.findFirst, transaction: prisma.$transaction,
    categoryFind: prisma.category.findMany, categoryCount: prisma.category.count,
    productFind: prisma.product.findMany, productCount: prisma.product.count,
    pageFind: prisma.textPage.findMany, pageCount: prisma.textPage.count,
  };
  const userId = "00000000-0000-4000-8000-000000000001";
  let canRead = false;
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: userId, email: "banner-test@example.invalid",
    roles: [{ role: { key: "TEST", permissions: canRead ? [{ permission: { key: "banners.read" } }] : [] } }],
  }));
  Reflect.set(prisma, "$transaction", async (queries: Promise<unknown>[]) => Promise.all(queries));
  const expectedMatch = { contains: "dress", mode: "insensitive" };
  Reflect.set(prisma.category, "findMany", async (input: {
    where: { isActive: boolean; deletedAt: null; OR: unknown[] }; skip: number; take: number;
  }) => {
    assert.equal(input.where.isActive, true);
    assert.equal(input.where.deletedAt, null);
    assert.deepEqual(input.where.OR, [{ name: expectedMatch }, { slug: expectedMatch }]);
    assert.equal(input.skip, 2);
    assert.equal(input.take, 2);
    return [{ name: "Dresses", slug: "dresses" }];
  });
  Reflect.set(prisma.product, "findMany", async (input: { where: { status: string; deletedAt: null; OR: unknown[] } }) => {
    assert.equal(input.where.status, "ACTIVE");
    assert.equal(input.where.deletedAt, null);
    assert.deepEqual(input.where.OR, [{ name: expectedMatch }, { slug: expectedMatch }]);
    return [{ name: "Dress", slug: "dress" }];
  });
  Reflect.set(prisma.textPage, "findMany", async (input: { where: { isPublished: boolean; OR: unknown[] } }) => {
    assert.equal(input.where.isPublished, true);
    assert.deepEqual(input.where.OR, [{ title: expectedMatch }, { slug: expectedMatch }]);
    return [{ title: "Dress care", slug: "dress-care" }];
  });
  Reflect.set(prisma.category, "count", async () => 3);
  Reflect.set(prisma.product, "count", async () => 1);
  Reflect.set(prisma.textPage, "count", async () => 1);
  try {
    const url = `${baseUrl}/api/v1/banners/redirect-options`;
    assert.equal((await fetch(`${url}?type=category`)).status, 401);
    const token = await new SignJWT({ sid: userId }).setProtectedHeader({ alg: "HS256" }).setSubject(userId)
      .setIssuer("sheetal-api").setAudience("sheetal-client").setIssuedAt().setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = { cookie: `sheetal_access=${token}` };
    assert.equal((await fetch(`${url}?type=category`, { headers })).status, 403);
    canRead = true;
    assert.equal((await fetch(`${url}?type=unknown`, { headers })).status, 400);
    for (const [type, expected] of [
      ["category", { label: "Dresses", slug: "dresses" }],
      ["product", { label: "Dress", slug: "dress" }],
      ["page", { label: "Dress care", slug: "dress-care" }],
    ] as const) {
      const response = await fetch(`${url}?type=${type}&q=dress&page=2&limit=2`, { headers });
      assert.equal(response.status, 200);
      const result = await response.json() as { data: unknown[]; meta: { page: number; total: number } };
      assert.deepEqual(result.data, [expected]);
      assert.equal(result.meta.page, 2);
      assert.equal(result.meta.total, type === "category" ? 3 : 1);
    }
  } finally {
    Reflect.set(prisma.user, "findFirst", originals.user);
    Reflect.set(prisma, "$transaction", originals.transaction);
    Reflect.set(prisma.category, "findMany", originals.categoryFind);
    Reflect.set(prisma.category, "count", originals.categoryCount);
    Reflect.set(prisma.product, "findMany", originals.productFind);
    Reflect.set(prisma.product, "count", originals.productCount);
    Reflect.set(prisma.textPage, "findMany", originals.pageFind);
    Reflect.set(prisma.textPage, "count", originals.pageCount);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("hero banners validate uploads, permissions and merged scheduling without changing legacy banners", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-hero-banner-test-secret-123456789";
  process.env.JWT_SECRET = secret;
  const originals = {
    user: prisma.user.findFirst, transaction: prisma.$transaction,
    create: prisma.banner.create, update: prisma.banner.update,
    findUnique: prisma.banner.findUnique, findMany: prisma.banner.findMany,
    count: prisma.banner.count, executeRaw: prisma.$executeRaw, queryRaw: prisma.$queryRaw,
  };
  type Row = {
    id: string; name: string; placement: string; imageUrl: string;
    mobileImageUrl: string | null; status: string; sortOrder: number;
    startsAt: Date | null; endsAt: Date | null;
  };
  const id = "00000000-0000-4000-8000-000000000033";
  let stored: Row | null = null;
  let canWrite = false;
  Reflect.set(prisma.user, "findFirst", async () => ({
    id, email: "hero-test@example.invalid",
    roles: [{ role: { key: "TEST", permissions: canWrite ? [{ permission: { key: "banners.write" } }] : [] } }],
  }));
  Reflect.set(prisma, "$transaction", async (input: ((client: typeof prisma) => Promise<unknown>) | Promise<unknown>[]) =>
    typeof input === "function" ? input(prisma) : Promise.all(input));
  Reflect.set(prisma, "$executeRaw", async () => 1);
  Reflect.set(prisma, "$queryRaw", async () => [{ id }]);
  Reflect.set(prisma.banner, "count", async () => stored ? 1 : 0);
  Reflect.set(prisma.banner, "create", async ({ data }: { data: Omit<Row, "id"> }) => {
    stored = { id, ...data };
    return stored;
  });
  Reflect.set(prisma.banner, "findUnique", async () => stored);
  Reflect.set(prisma.banner, "update", async ({ data }: { data: Partial<Row> }) => {
    assert.ok(stored);
    stored = { ...stored, ...data };
    return stored;
  });
  Reflect.set(prisma.banner, "findMany", async ({ where }: {
    where: { status: string; AND: [{ OR: [unknown, { startsAt: { lte: Date } }] }, { OR: [unknown, { endsAt: { gte: Date } }] }] };
  }) => {
    if (!stored || stored.status !== where.status ||
      (stored.startsAt && stored.startsAt > where.AND[0].OR[1].startsAt.lte) ||
      (stored.endsAt && stored.endsAt < where.AND[1].OR[1].endsAt.gte)) return [];
    return [stored];
  });
  try {
    const makeImage = async (width: number, height: number) => {
      const jpeg = await sharp({ create: { width, height, channels: 3, background: "#abcdef" } }).jpeg().toBuffer();
      const comment = Buffer.alloc(50_002);
      comment[0] = 0xff; comment[1] = 0xfe; comment.writeUInt16BE(50_000, 2);
      const padded = Buffer.concat([jpeg.subarray(0, 2), ...Array.from({ length: 8 }, () => comment), jpeg.subarray(2)]);
      return `data:image/jpeg;base64,${padded.toString("base64")}`;
    };
    const desktop = await makeImage(80, 80);
    const mobile = await makeImage(100, 40);
    const input = {
      name: "Test", placement: "homepage-hero", imageUrl: desktop, mobileImageUrl: mobile,
      destinationUrl: "/products", status: "ACTIVE", sortOrder: 3,
      startsAt: "2020-01-01T00:00:00.000Z", endsAt: "2099-12-31T23:59:59.999Z",
    };
    assert.ok(JSON.stringify(input).length > 1_000_000);
    const url = `${baseUrl}/api/v1/banners`;
    assert.equal((await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) })).status, 401);
    const token = await new SignJWT({ sid: id }).setProtectedHeader({ alg: "HS256" }).setSubject(id)
      .setIssuer("sheetal-api").setAudience("sheetal-client").setIssuedAt().setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = {
      "content-type": "application/json", origin: "http://localhost:3001",
      cookie: `sheetal_access=${token}; sheetal_csrf=hero-test`, "x-csrf-token": "hero-test",
    };
    const post = (body: unknown) => fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
    const patch = (body: unknown) => fetch(`${url}/${id}`, { method: "PATCH", headers, body: JSON.stringify(body) });
    assert.equal((await post(input)).status, 403);
    canWrite = true;
    assert.equal((await post({ ...input, mobileImageUrl: null })).status, 400);
    assert.equal((await post({ ...input, imageUrl: "data:image/jpeg;base64,/9j/2Q==" })).status, 400);
    assert.equal((await post({ ...input, destinationUrl: "javascript:alert(1)" })).status, 400);
    assert.equal((await post({ ...input, startsAt: "2100-01-01T00:00:00Z" })).status, 400);
    const created = await post(input);
    assert.equal(created.status, 201);
    const result = ((await created.json()) as { data: Row }).data;
    assert.equal(result.mobileImageUrl, mobile);
    assert.equal(result.endsAt, input.endsAt);
    assert.equal((await patch({ mobileImageUrl: desktop })).status, 200);
    assert.equal((await patch({ mobileImageUrl: mobile })).status, 200);
    assert.equal(((await (await fetch(url)).json()) as { data: Row[] }).data.length, 1);
    assert.equal((await patch({ endsAt: "2019-12-31T23:59:59Z" })).status, 400);
    assert.equal((await patch({ name: "Updated" })).status, 200);
    assert.ok(stored);
    const updated: Row = stored;
    assert.equal(updated.status, "ACTIVE");
    assert.equal(updated.sortOrder, 3);
    assert.equal(updated.mobileImageUrl, mobile);
    assert.equal((await patch({ startsAt: "2100-01-01T00:00:00Z", endsAt: null })).status, 200);
    assert.equal(((await (await fetch(url)).json()) as { data: Row[] }).data.length, 0);
    stored = { ...updated, mobileImageUrl: null, startsAt: new Date("2020-01-01T12:34:56Z") };
    assert.equal((await patch({ name: "Legacy edit" })).status, 200);
    assert.ok(stored);
    assert.equal((stored as Row).mobileImageUrl, null);
    assert.equal((stored as Row).startsAt?.toISOString(), "2020-01-01T12:34:56.000Z");
  } finally {
    Reflect.set(prisma.user, "findFirst", originals.user);
    Reflect.set(prisma, "$transaction", originals.transaction);
    Reflect.set(prisma, "$executeRaw", originals.executeRaw);
    Reflect.set(prisma, "$queryRaw", originals.queryRaw);
    Reflect.set(prisma.banner, "create", originals.create);
    Reflect.set(prisma.banner, "update", originals.update);
    Reflect.set(prisma.banner, "findUnique", originals.findUnique);
    Reflect.set(prisma.banner, "findMany", originals.findMany);
    Reflect.set(prisma.banner, "count", originals.count);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("top info banner editing requires permission and persists validated settings", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-top-info-banner-test-secret-12345";
  process.env.JWT_SECRET = secret;
  const originalUserLookup = prisma.user.findFirst;
  const originalSettingLookup = prisma.storeSetting.findUnique;
  const originalUpsert = prisma.storeSetting.upsert;
  const originalTransaction = prisma.$transaction;
  const originalExecuteRaw = prisma.$executeRaw;
  let stored: unknown = null;
  let canWrite = false;
  let locks = 0;
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: "00000000-0000-4000-8000-000000000001",
    email: "banner-test@example.invalid",
    roles: [{ role: { key: "TEST", permissions: canWrite ? [{ permission: { key: "banners.write" } }] : [] } }],
  }));
  Reflect.set(prisma.storeSetting, "findUnique", async () =>
    stored === null ? null : { value: stored },
  );
  Reflect.set(prisma.storeSetting, "upsert", async (input: {
    create: { key: string; value: unknown; isPublic: boolean };
    update: { value: unknown; isPublic: boolean };
  }) => {
    assert.equal(input.create.key, "homepage.top-info-banner");
    assert.equal(input.create.isPublic, false);
    assert.equal(input.update.isPublic, false);
    stored = input.update.value;
    return { value: stored };
  });
  Reflect.set(prisma, "$transaction", async (callback: (client: typeof prisma) => Promise<unknown>) => callback(prisma));
  Reflect.set(prisma, "$executeRaw", async (query: TemplateStringsArray, key: string) => {
    assert.match(query.join("?"), /pg_advisory_xact_lock/);
    assert.equal(key, "homepage.top-info-banner");
    locks++;
    return 1;
  });
  try {
    const url = `${baseUrl}/api/v1/top-info-banner`;
    const initial = await fetch(url);
    assert.equal(initial.status, 200);
    assert.deepEqual(((await initial.json()) as { data: unknown }).data, defaultTopInfoBanner);
    assert.equal((await fetch(url, { method: "PUT", headers: { "content-type": "application/json" }, body: "{}" })).status, 401);
    const token = await new SignJWT({ sid: "00000000-0000-4000-8000-000000000002" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("00000000-0000-4000-8000-000000000001")
      .setIssuer("sheetal-api")
      .setAudience("sheetal-client")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = {
      "content-type": "application/json",
      origin: "http://localhost:3001",
      cookie: `sheetal_access=${token}; sheetal_csrf=banner-test-token`,
      "x-csrf-token": "banner-test-token",
    };
    const input = {
      enabled: false,
      message: "New arrivals",
      linkLabel: "Explore",
      linkHref: "/products?sort=new",
    };
    assert.equal((await fetch(url, { method: "PUT", headers, body: JSON.stringify(input) })).status, 403);
    assert.equal(stored, null);
    canWrite = true;
    assert.equal((await fetch(url, {
      method: "PUT", headers, body: JSON.stringify({ ...input, linkHref: "//example.com" }),
    })).status, 400);
    assert.equal(stored, null);
    const update = await fetch(url, { method: "PUT", headers, body: JSON.stringify(input) });
    assert.equal(update.status, 200);
    assert.deepEqual(((await update.json()) as { data: unknown }).data, input);
    const read = await fetch(url);
    assert.deepEqual(((await read.json()) as { data: unknown }).data, input);
    assert.equal((await fetch(url, { method: "PATCH", headers, body: "{}" })).status, 400);
    assert.equal((await fetch(url, { method: "PATCH", headers, body: JSON.stringify({ enabled: true }) })).status, 200);
    const textUpdate = await fetch(url, {
      method: "PATCH", headers, body: JSON.stringify({ message: "Fresh styles" }),
    });
    assert.equal(textUpdate.status, 200);
    assert.deepEqual(((await textUpdate.json()) as { data: unknown }).data, {
      ...input, enabled: true, message: "Fresh styles",
    });
    assert.equal((await fetch(url, {
      method: "PATCH", headers, body: JSON.stringify({ linkHref: "//example.com" }),
    })).status, 400);
    stored = { message: "Invalid stored setting" };
    assert.equal((await fetch(url)).status, 400);
    assert.equal((await fetch(url, { method: "PUT", headers, body: JSON.stringify(input) })).status, 200);
    assert.deepEqual(stored, input);
    assert.equal(locks, 4);
  } finally {
    Reflect.set(prisma.user, "findFirst", originalUserLookup);
    Reflect.set(prisma.storeSetting, "findUnique", originalSettingLookup);
    Reflect.set(prisma.storeSetting, "upsert", originalUpsert);
    Reflect.set(prisma, "$transaction", originalTransaction);
    Reflect.set(prisma, "$executeRaw", originalExecuteRaw);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("homepage visibility defaults on and individual authorized changes persist", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-homepage-visibility-secret-123456";
  process.env.JWT_SECRET = secret;
  const originalUserLookup = prisma.user.findFirst;
  const originalFindMany = prisma.storeSetting.findMany;
  const originalUpsert = prisma.storeSetting.upsert;
  const stored = new Map<string, boolean>();
  let canWrite = false;
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: "00000000-0000-4000-8000-000000000001",
    email: "homepage-test@example.invalid",
    roles: [{ role: { key: "TEST", permissions: canWrite ? [{ permission: { key: "banners.write" } }] : [] } }],
  }));
  Reflect.set(prisma.storeSetting, "findMany", async () =>
    [...stored].map(([key, value]) => ({ key, value })),
  );
  Reflect.set(prisma.storeSetting, "upsert", async (input: {
    create: { key: string; value: boolean; isPublic: boolean };
    update: { value: boolean; isPublic: boolean };
  }) => {
    assert.equal(input.create.isPublic, false);
    assert.equal(input.update.isPublic, false);
    stored.set(input.create.key, input.update.value);
    return { value: input.update.value };
  });
  try {
    const url = `${baseUrl}/api/v1/homepage-visibility`;
    const expected = {
      heroBanner: true, aboutSbs: true, hiddenBeauty: true, trending: true,
      newArrivals: true, collections: true, collectionPromotion: true,
      instagramDiaries: true, testimonials: true, articles: true,
    };
    assert.deepEqual(((await (await fetch(url)).json()) as { data: unknown }).data, expected);
    assert.equal((await fetch(`${url}/heroBanner`, {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: false }),
    })).status, 401);
    const token = await new SignJWT({ sid: "00000000-0000-4000-8000-000000000002" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("00000000-0000-4000-8000-000000000001")
      .setIssuer("sheetal-api")
      .setAudience("sheetal-client")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = {
      "content-type": "application/json",
      origin: "http://localhost:3001",
      cookie: `sheetal_access=${token}; sheetal_csrf=homepage-test-token`,
      "x-csrf-token": "homepage-test-token",
    };
    const patch = (key: string, value: unknown) =>
      fetch(`${url}/${key}`, { method: "PATCH", headers, body: JSON.stringify({ enabled: value }) });
    assert.equal((await patch("heroBanner", false)).status, 403);
    canWrite = true;
    assert.equal((await patch("unknown", false)).status, 400);
    assert.equal((await patch("heroBanner", "false")).status, 400);
    for (const key of Object.keys(expected)) {
      const response = await patch(key, false);
      assert.equal(response.status, 200);
      assert.deepEqual(((await response.json()) as { data: unknown }).data, { section: key, enabled: false });
    }
    const disabled = ((await (await fetch(url)).json()) as { data: Record<string, boolean> }).data;
    assert.ok(Object.values(disabled).every((value) => value === false));
    assert.equal((await patch("heroBanner", true)).status, 200);
    const reloaded = ((await (await fetch(url)).json()) as { data: Record<string, boolean> }).data;
    assert.equal(reloaded.heroBanner, true);
    assert.equal(reloaded.aboutSbs, false);
  } finally {
    Reflect.set(prisma.user, "findFirst", originalUserLookup);
    Reflect.set(prisma.storeSetting, "findMany", originalFindMany);
    Reflect.set(prisma.storeSetting, "upsert", originalUpsert);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("footer editing requires authentication", async () => {
  const response = await fetch(`${baseUrl}/api/v1/footer`, {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  assert.equal(response.status, 401);
});

test("authorized footer edits persist and unauthorized roles cannot edit", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-footer-test-secret-1234567890";
  process.env.JWT_SECRET = secret;
  const userDelegate = prisma.user;
  const settingDelegate = prisma.storeSetting;
  const originalUserLookup = userDelegate.findFirst;
  const originalSettingLookup = settingDelegate.findUnique;
  const originalUpsert = settingDelegate.upsert;
  let stored: unknown = null;
  let canWrite = false;
  Reflect.set(userDelegate, "findFirst", async () => ({
    id: "00000000-0000-4000-8000-000000000001",
    email: "footer-test@example.invalid",
    roles: [
      {
        role: {
          key: "TEST",
          permissions: canWrite ? [{ permission: { key: "settings.write" } }] : [],
        },
      },
    ],
  }));
  Reflect.set(settingDelegate, "findUnique", async () =>
    stored === null ? null : { value: stored },
  );
  Reflect.set(
    settingDelegate,
    "upsert",
    async (input: {
      create: { key: string; value: unknown; isPublic: boolean };
      update: { value: unknown; isPublic: boolean };
    }) => {
      assert.equal(input.create.key, "storefront.footer");
      assert.equal(input.create.isPublic, false);
      assert.equal(input.update.isPublic, false);
      stored = input.update.value;
      return { value: stored };
    },
  );
  try {
    const token = await new SignJWT({ sid: "00000000-0000-4000-8000-000000000002" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject("00000000-0000-4000-8000-000000000001")
      .setIssuer("sheetal-api")
      .setAudience("sheetal-client")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const input = {
      ...defaultFooter,
      brandName: "Updated brand",
      quickLinks: [{ label: "Contact", href: "/contact" }],
    };
    const options = {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3001",
        cookie: `sheetal_access=${token}; sheetal_csrf=footer-test-token`,
        "x-csrf-token": "footer-test-token",
      },
      body: JSON.stringify(input),
    };
    assert.equal((await fetch(`${baseUrl}/api/v1/footer`, options)).status, 403);
    assert.equal(stored, null);
    canWrite = true;
    const update = await fetch(`${baseUrl}/api/v1/footer`, options);
    assert.equal(update.status, 200);
    assert.deepEqual(((await update.json()) as { data: unknown }).data, input);
    const read = await fetch(`${baseUrl}/api/v1/footer`);
    assert.equal(read.status, 200);
    assert.deepEqual(((await read.json()) as { data: unknown }).data, input);
  } finally {
    Reflect.set(userDelegate, "findFirst", originalUserLookup);
    Reflect.set(settingDelegate, "findUnique", originalSettingLookup);
    Reflect.set(settingDelegate, "upsert", originalUpsert);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test("inline scripts are permitted only on the interactive API documentation", async () => {
  const apiResponse = await fetch(`${baseUrl}/health/live`);
  const apiCsp = apiResponse.headers.get("content-security-policy") ?? "";
  assert.doesNotMatch(apiCsp, /'unsafe-inline'/);

  const docsResponse = await fetch(`${baseUrl}/api-docs/`);
  assert.equal(docsResponse.status, 200);
  const docsCsp = docsResponse.headers.get("content-security-policy") ?? "";
  assert.match(docsCsp, /script-src[^;]*'unsafe-inline'/);
  assert.match(docsCsp, /style-src[^;]*'unsafe-inline'/);
});

test("readiness reports an unavailable database without leaking connection details", async () => {
  const response = await fetch(`${baseUrl}/health/ready`);
  assert.ok(response.status === 200 || response.status === 503);
  const body = (await response.json()) as {
    status: string;
    service: string;
    dependencies: { database: string };
  };
  assert.equal(body.service, "api");
  if (response.status === 503) {
    assert.deepEqual(body, {
      status: "not_ready",
      service: "api",
      dependencies: { database: "unavailable" },
    });
  } else {
    assert.equal(body.dependencies.database, "ok");
  }
});

test("OpenAPI document publishes the domain modules", async () => {
  const response = await fetch(`${baseUrl}/openapi.json`);
  assert.equal(response.status, 200);
  const document = (await response.json()) as {
    openapi: string;
    paths: Record<string, unknown>;
  };
  assert.equal(document.openapi, "3.0.3");
  for (const path of [
    "/products",
    "/inventory/adjustments",
    "/checkout",
    "/payments/config",
    "/payments/webhook/razorpay",
    "/shipping/webhook/shiprocket",
    "/shipping/serviceability",
    "/shipping/orders/{orderId}",
    "/shipping/returns/{returnRequestId}/order",
    "/dashboard/overview",
    "/dashboard/analytics",
    "/categories/order",
    "/products/manage/order",
    "/settings/{key}",
  ]) {
    assert.ok(path in document.paths, `Missing OpenAPI path ${path}`);
  }
});

test("Shiprocket tracking webhook rejects invalid tokens before database access", async () => {
  const previousToken = process.env.SHIPROCKET_WEBHOOK_TOKEN;
  process.env.SHIPROCKET_WEBHOOK_TOKEN = "shiprocket-test-webhook-token";
  try {
    const response = await fetch(`${baseUrl}/api/v1/shipping/webhook/shiprocket`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": "not-the-configured-token",
      },
      body: JSON.stringify({ awb: "awb_test", current_status: "IN TRANSIT" }),
    });
    assert.equal(response.status, 401);
    const body = (await response.json()) as { error: { code: string } };
    assert.equal(body.error.code, "INVALID_SHIPPING_WEBHOOK_TOKEN");
  } finally {
    if (previousToken === undefined) delete process.env.SHIPROCKET_WEBHOOK_TOKEN;
    else process.env.SHIPROCKET_WEBHOOK_TOKEN = previousToken;
  }
});

test("payment config exposes only the public Razorpay key ID", async () => {
  const previousKeyId = process.env.RAZORPAY_KEY_ID;
  const previousKeySecret = process.env.RAZORPAY_KEY_SECRET;
  const previousWebhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  try {
    delete process.env.RAZORPAY_KEY_ID;
    const unavailableResponse = await fetch(`${baseUrl}/api/v1/payments/config`);
    assert.equal(unavailableResponse.status, 503);

    process.env.RAZORPAY_KEY_ID = "rzp_test_public";
    process.env.RAZORPAY_KEY_SECRET = "test-secret-must-not-leak";
    process.env.RAZORPAY_WEBHOOK_SECRET = "webhook-secret-must-not-leak";
    const response = await fetch(`${baseUrl}/api/v1/payments/config`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const body = (await response.json()) as { data: Record<string, unknown> };
    assert.deepEqual(body.data, { keyId: "rzp_test_public", mode: "test" });
    assert.equal(JSON.stringify(body).includes("test-secret-must-not-leak"), false);
    assert.equal(JSON.stringify(body).includes("webhook-secret-must-not-leak"), false);
  } finally {
    if (previousKeyId === undefined) delete process.env.RAZORPAY_KEY_ID;
    else process.env.RAZORPAY_KEY_ID = previousKeyId;
    if (previousKeySecret === undefined) delete process.env.RAZORPAY_KEY_SECRET;
    else process.env.RAZORPAY_KEY_SECRET = previousKeySecret;
    if (previousWebhookSecret === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET;
    else process.env.RAZORPAY_WEBHOOK_SECRET = previousWebhookSecret;
  }
});

test("webhook requests with invalid signatures are rejected before database access", async () => {
  const previousSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  process.env.RAZORPAY_WEBHOOK_SECRET = "webhook-test-secret";
  try {
    const response = await fetch(`${baseUrl}/api/v1/payments/webhook/razorpay`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-razorpay-signature": "0".repeat(64),
      },
      body: JSON.stringify({
        event: "payment.captured",
        payload: { payment: { entity: { id: "pay_test", order_id: "order_test" } } },
      }),
    });
    assert.equal(response.status, 401);
    const body = (await response.json()) as { error: { code: string } };
    assert.equal(body.error.code, "INVALID_WEBHOOK_SIGNATURE");
  } finally {
    if (previousSecret === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET;
    else process.env.RAZORPAY_WEBHOOK_SECRET = previousSecret;
  }
});

test("invalid registration is rejected before database access", async () => {
  const response = await fetch(`${baseUrl}/api/v1/auth/register`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "not-an-email", password: "short" }),
  });
  assert.equal(response.status, 400);
  const body = (await response.json()) as {
    error: { code: string; requestId: string };
  };
  assert.equal(body.error.code, "VALIDATION_ERROR");
  assert.ok(body.error.requestId);
});

test("CSRF bootstrap responses set a readable token without being cacheable", async () => {
  const response = await fetch(`${baseUrl}/api/v1/auth/csrf`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.match(response.headers.get("set-cookie") ?? "", /sheetal_csrf=/);
  const body = (await response.json()) as { data: { csrfToken: string } };
  assert.match(body.data.csrfToken, /^[A-Za-z0-9_-]{43}$/);
});

test("protected API routes reject missing session cookies", async () => {
  const response = await fetch(`${baseUrl}/api/v1/users`);
  assert.equal(response.status, 401);
  const body = (await response.json()) as { error: { code: string } };
  assert.equal(body.error.code, "UNAUTHENTICATED");
});

test("protected API routes do not accept legacy bearer tokens", async () => {
  const response = await fetch(`${baseUrl}/api/v1/users`, {
    headers: { authorization: "Bearer legacy-token" },
  });
  assert.equal(response.status, 401);
  const body = (await response.json()) as { error: { code: string } };
  assert.equal(body.error.code, "UNAUTHENTICATED");
});

test("cookie-authenticated mutations reject invalid CSRF tokens", async () => {
  const response = await fetch(`${baseUrl}/api/v1/auth/logout`, {
    method: "POST",
    headers: {
      cookie: "sheetal_refresh=opaque-session; sheetal_csrf=expected-token",
      origin: "http://localhost:3000",
      "x-csrf-token": "different-token",
    },
  });
  assert.equal(response.status, 403);
  const body = (await response.json()) as { error: { code: string } };
  assert.equal(body.error.code, "CSRF_TOKEN_INVALID");
});

test("logout revokes the session family and clears authentication cookies", async () => {
  const originalFindUnique = prisma.authSession.findUnique;
  const originalTransaction = prisma.$transaction;
  let revoked = false;
  let audited = false;
  Reflect.set(prisma.authSession, "findUnique", async () => ({
    id: "session",
    familyId: "family",
    userId: "user",
  }));
  Reflect.set(
    prisma,
    "$transaction",
    async (run: (transaction: unknown) => Promise<void>) =>
      run({
        authSession: {
          updateMany: async (query: { where: unknown; data: { revokedAt: Date } }) => {
            assert.deepEqual(query.where, { familyId: "family", revokedAt: null });
            assert.ok(query.data.revokedAt instanceof Date);
            revoked = true;
          },
        },
        auditLog: {
          create: async (query: { data: { action: string } }) => {
            assert.equal(query.data.action, "auth.session.logout");
            audited = true;
          },
        },
      }),
  );
  try {
    const response = await fetch(`${baseUrl}/api/v1/auth/logout`, {
      method: "POST",
      headers: {
        cookie: "sheetal_refresh=opaque-session; sheetal_csrf=valid-token",
        origin: "http://localhost:3000",
        "x-csrf-token": "valid-token",
      },
    });
    assert.equal(response.status, 204);
    assert.equal(revoked, true);
    assert.equal(audited, true);
    const cookies = response.headers.getSetCookie().join(";");
    assert.match(cookies, /sheetal_refresh=;/);
    assert.match(cookies, /sheetal_access=;/);
  } finally {
    Reflect.set(prisma.authSession, "findUnique", originalFindUnique);
    Reflect.set(prisma, "$transaction", originalTransaction);
  }
});

test("inventory locations are not available to unauthenticated customers", async () => {
  const response = await fetch(`${baseUrl}/api/v1/inventory/locations`);
  assert.equal(response.status, 401);
  const body = (await response.json()) as { error: { code: string } };
  assert.equal(body.error.code, "UNAUTHENTICATED");
});

test("unknown routes use the common error envelope", async () => {
  const response = await fetch(`${baseUrl}/not-a-route`);
  assert.equal(response.status, 404);
  const body = (await response.json()) as { error: { code: string } };
  assert.equal(body.error.code, "NOT_FOUND");
});

test("authentication rate limits return the standard error envelope", async () => {
  const key = ipKeyGenerator("127.0.0.1");
  await authRateLimit.resetKey(key);
  await apiRateLimit.resetKey(key);
  try {
    let finalStatus = 0;
    let finalBody: { error?: { code?: string; requestId?: string } } = {};
    for (let attempt = 0; attempt < 11; attempt += 1) {
      const response = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: `bad-${attempt}@`, password: "short" }),
      });
      finalStatus = response.status;
      finalBody = (await response.json()) as typeof finalBody;
      if (attempt < 10) assert.equal(finalStatus, 400);
    }
    assert.equal(finalStatus, 429);
    assert.equal(finalBody.error?.code, "RATE_LIMITED");
    assert.ok(finalBody.error?.requestId);
  } finally {
    await authRateLimit.resetKey(key);
    await apiRateLimit.resetKey(key);
  }
});
