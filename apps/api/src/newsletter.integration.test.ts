import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import type { NewsletterSubscription } from "@prisma/client";
import { SignJWT } from "jose";
import { ipKeyGenerator } from "express-rate-limit";
import { prisma } from "./lib/prisma.js";
import { createOpaqueToken, hashOpaqueToken } from "./lib/auth-tokens.js";
import { apiRateLimit, newsletterRateLimit } from "./middleware/rate-limit.js";

test("newsletter subscribes immediately, sends a welcome email and protects subscriber data", async () => {
  const keys = ["EMAIL_PROVIDER", "RESEND_API_KEY", "EMAIL_FROM", "JWT_SECRET", "STOREFRONT_URL", "LOG_LEVEL"] as const;
  const env = new Map(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, {
    EMAIL_PROVIDER: "resend",
    RESEND_API_KEY: "test-key",
    EMAIL_FROM: "sender@example.invalid",
    JWT_SECRET: "newsletter-isolated-test-secret-longer-than-thirty-two",
    STOREFRONT_URL: "https://shop.example.invalid",
    LOG_LEVEL: "silent",
  });
  const { logger } = await import("./lib/logger.js");
  const original = {
    query: prisma.$queryRaw,
    transaction: prisma.$transaction,
    updateMany: prisma.newsletterSubscription.updateMany,
    findUnique: prisma.newsletterSubscription.findUnique,
    findFirst: prisma.newsletterSubscription.findFirst,
    findDelivery: prisma.abandonedCartDelivery.findUnique,
    findMany: prisma.newsletterSubscription.findMany,
    count: prisma.newsletterSubscription.count,
    auth: prisma.user.findFirst,
    fetch: globalThis.fetch,
    logError: logger.error,
  };
  const records = new Map<string, NewsletterSubscription>();
  const deliveryTokens = new Map<string, { subscriptionId: string; subscriptionRequestedAt: Date }>();
  const emails: {
    to: string;
    subject: string;
    text: string;
    html: string;
    attachments: { filename: string; content: string; content_id: string }[];
  }[] = [];
  let welcomeErrors = 0;
  Reflect.set(logger, "error", (_data: unknown, message: string) => {
    if (message === "Newsletter welcome email could not be sent.") welcomeErrors++;
  });
  const waitFor = async (check: () => boolean) => {
    const deadline = Date.now() + 3000;
    while (!check()) {
      if (Date.now() > deadline) throw new Error("Timed out waiting for welcome email");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  };
  let canRead = false;
  let holdDelivery = true;
  let failDelivery = false;
  let failDatabase = false;
  let releaseDelivery: (() => void) | undefined;
  Reflect.set(prisma, "$queryRaw", async (
    _query: TemplateStringsArray,
    id: string,
    email: string,
    unsubscribeHash: string,
    now: Date,
  ) => {
    if (failDatabase) throw new Error("Database unavailable");
    const old = records.get(email);
    if (old?.status === "SUBSCRIBED") return [];
    const item: NewsletterSubscription = {
      id: old?.id ?? id,
      email,
      status: "SUBSCRIBED",
      confirmationTokenHash: old?.confirmationTokenHash ?? null,
      confirmationExpiresAt: null,
      unsubscribeTokenHash: unsubscribeHash,
      requestedAt: now,
      subscribedAt: now,
      unsubscribedAt: null,
      createdAt: old?.createdAt ?? now,
      updatedAt: now,
    };
    records.set(email, item);
    return [{ id: item.id }];
  });
  Reflect.set(prisma.newsletterSubscription, "updateMany", async ({
    where,
    data,
  }: {
    where: {
      confirmationTokenHash?: string;
      unsubscribeTokenHash?: string;
      id?: string;
      requestedAt?: Date;
      status: string | { in: string[] };
      confirmationExpiresAt?: { gt: Date };
    };
    data: Partial<NewsletterSubscription>;
  }) => {
    const item = [...records.values()].find((value) =>
      (!where.confirmationTokenHash || value.confirmationTokenHash === where.confirmationTokenHash) &&
      (!where.unsubscribeTokenHash || value.unsubscribeTokenHash === where.unsubscribeTokenHash) &&
      (!where.id || value.id === where.id) &&
      (!where.requestedAt || value.requestedAt.getTime() === where.requestedAt.getTime()) &&
      (typeof where.status === "string" ? value.status === where.status : where.status.in.includes(value.status)) &&
      (!where.confirmationExpiresAt || (value.confirmationExpiresAt && value.confirmationExpiresAt > where.confirmationExpiresAt.gt)),
    );
    if (!item) return { count: 0 };
    records.set(item.email, { ...item, ...data, updatedAt: new Date() });
    return { count: 1 };
  });
  Reflect.set(prisma.newsletterSubscription, "findUnique", async ({
    where,
  }: {
    where: { confirmationTokenHash?: string; unsubscribeTokenHash?: string };
  }) => {
    const item = [...records.values()].find((value) =>
      (where.confirmationTokenHash && value.confirmationTokenHash === where.confirmationTokenHash) ||
      (where.unsubscribeTokenHash && value.unsubscribeTokenHash === where.unsubscribeTokenHash),
    );
    return item ? { status: item.status } : null;
  });
  Reflect.set(prisma.abandonedCartDelivery, "findUnique", async ({ where }: { where: { unsubscribeTokenHash: string } }) =>
    deliveryTokens.get(where.unsubscribeTokenHash) ?? null,
  );
  Reflect.set(prisma.newsletterSubscription, "findFirst", async ({ where }: { where: { id: string; requestedAt: Date } }) => {
    const item = [...records.values()].find((value) =>
      value.id === where.id && value.requestedAt.getTime() === where.requestedAt.getTime(),
    );
    return item ? { status: item.status } : null;
  });
  Reflect.set(prisma.newsletterSubscription, "findMany", async ({ select }: { select: Record<string, unknown> }) => {
    assert.equal("confirmationTokenHash" in select, false);
    assert.equal("unsubscribeTokenHash" in select, false);
    return [...records.values()].map(({ id, email, status, requestedAt, subscribedAt, unsubscribedAt }) => ({
      id, email, status, requestedAt, subscribedAt, unsubscribedAt,
    }));
  });
  Reflect.set(prisma.newsletterSubscription, "count", async () => records.size);
  Reflect.set(prisma, "$transaction", async (queries: Promise<unknown>[]) => Promise.all(queries));
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: "00000000-0000-4000-8000-000000000001",
    email: "admin@example.invalid",
    roles: [{ role: { key: "TEST", permissions: canRead ? [{ permission: { key: "newsletter.read" } }] : [] } }],
  }));
  globalThis.fetch = async (input, init) => {
    if (input === "https://api.resend.com/emails") {
      emails.push(JSON.parse(String(init?.body)) as (typeof emails)[number]);
      if (holdDelivery) await new Promise<void>((resolve) => { releaseDelivery = resolve; });
      return Response.json({}, { status: failDelivery ? 503 : 200 });
    }
    return original.fetch(input, init);
  };
  const { app } = await import("./app.js");
  const server = app.listen(0);
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/newsletter`;
  const post = (path: string, body: unknown) =>
    fetch(`${base}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(3000),
    });
  try {
    assert.equal((await post("/subscribe", { email: "invalid" })).status, 400);
    assert.equal(records.size, 0);
    const response = await post("/subscribe", { email: "  Buyer@Example.invalid  " });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      data: { message: "You have been subscribed to our newsletter successfully." },
    });
    const item = records.get("buyer@example.invalid");
    assert.ok(item);
    assert.equal(item.status, "SUBSCRIBED");
    assert.ok(item.subscribedAt);
    await waitFor(() => emails.length === 1);
    assert.equal(emails.length, 1);
    assert.ok(releaseDelivery, "The response must not wait for email delivery.");
    releaseDelivery();
    holdDelivery = false;
    assert.equal(emails[0].to, item.email);
    assert.doesNotMatch(emails[0].text, /confirm/i);
    assert.doesNotMatch(emails[0].html, /confirm/i);
    assert.doesNotMatch(emails[0].text, /unsubscribe/i);
    assert.doesNotMatch(emails[0].html, /unsubscribe/i);
    assert.match(emails[0].html, /<table\b/);
    assert.match(emails[0].html, /src="cid:sheetal-newsletter-logo"/);
    assert.equal(emails[0].attachments[0].content_id, "sheetal-newsletter-logo");
    assert.equal(Buffer.from(emails[0].attachments[0].content, "base64").subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.equal((await post("/subscribe", { email: item.email })).status, 200);
    assert.equal(emails.length, 1);
    assert.equal(records.get(item.email)?.unsubscribeTokenHash, item.unsubscribeTokenHash);
    const unsubscribeToken = createOpaqueToken();
    records.set(item.email, { ...item, unsubscribeTokenHash: hashOpaqueToken(unsubscribeToken) });
    assert.equal((await post("/unsubscribe", { token: unsubscribeToken })).status, 200);
    assert.equal(records.get(item.email)?.status, "UNSUBSCRIBED");
    assert.equal((await post("/unsubscribe", { token: unsubscribeToken })).status, 200);
    assert.equal((await post("/subscribe", { email: item.email })).status, 200);
    assert.equal(records.get(item.email)?.status, "SUBSCRIBED");
    assert.equal(records.get(item.email)?.unsubscribedAt, null);
    await waitFor(() => emails.length === 2);
    assert.equal((await post("/unsubscribe", { token: unsubscribeToken })).status, 400);
    assert.notEqual(records.get(item.email)?.unsubscribeTokenHash, hashOpaqueToken(unsubscribeToken));
    const reminderToken = createOpaqueToken();
    const currentSubscription = records.get(item.email)!;
    deliveryTokens.set(hashOpaqueToken(reminderToken), {
      subscriptionId: currentSubscription.id,
      subscriptionRequestedAt: currentSubscription.requestedAt,
    });
    assert.equal((await post("/unsubscribe", { token: reminderToken })).status, 200);
    assert.equal(records.get(item.email)?.status, "UNSUBSCRIBED");
    assert.equal((await post("/unsubscribe", { token: reminderToken })).status, 200);
    records.set(item.email, {
      ...records.get(item.email)!, status: "SUBSCRIBED",
      requestedAt: new Date(currentSubscription.requestedAt.getTime() + 1000),
    });
    assert.equal((await post("/unsubscribe", { token: reminderToken })).status, 400);
    assert.equal(records.get(item.email)?.status, "SUBSCRIBED");

    const legacyConfirm = createOpaqueToken();
    const legacyUnsubscribe = createOpaqueToken();
    records.set("legacy@example.invalid", {
      ...item,
      id: "00000000-0000-4000-8000-000000000002",
      email: "legacy@example.invalid",
      status: "PENDING",
      confirmationTokenHash: hashOpaqueToken(legacyConfirm),
      confirmationExpiresAt: new Date(Date.now() + 60000),
      unsubscribeTokenHash: hashOpaqueToken(legacyUnsubscribe),
      subscribedAt: null,
    });
    assert.equal((await post("/confirm", { token: legacyConfirm })).status, 200);
    assert.equal(records.get("legacy@example.invalid")?.status, "SUBSCRIBED");
    assert.equal((await post("/unsubscribe", { token: legacyUnsubscribe })).status, 200);

    const pendingUnsubscribe = createOpaqueToken();
    records.set("pending@example.invalid", {
      ...item,
      id: "00000000-0000-4000-8000-000000000003",
      email: "pending@example.invalid",
      status: "PENDING",
      confirmationTokenHash: hashOpaqueToken(legacyConfirm),
      confirmationExpiresAt: new Date(Date.now() + 60000),
      unsubscribeTokenHash: hashOpaqueToken(pendingUnsubscribe),
      subscribedAt: null,
    });
    assert.equal((await post("/subscribe", { email: "pending@example.invalid" })).status, 200);
    assert.equal(records.get("pending@example.invalid")?.status, "SUBSCRIBED");
    assert.ok(records.get("pending@example.invalid")?.subscribedAt);
    await waitFor(() => emails.length === 3);
    assert.equal((await post("/confirm", { token: legacyConfirm })).status, 200);
    assert.equal((await post("/unsubscribe", { token: pendingUnsubscribe })).status, 400);

    assert.equal((await fetch(`${base}/subscribers`)).status, 401);
    const userId = "00000000-0000-4000-8000-000000000001";
    const token = await new SignJWT({ sid: userId })
      .setProtectedHeader({ alg: "HS256" }).setSubject(userId)
      .setIssuer("sheetal-api").setAudience("sheetal-client")
      .setIssuedAt().setExpirationTime("5m")
      .sign(new TextEncoder().encode(process.env.JWT_SECRET));
    const headers = { cookie: `sheetal_access=${token}` };
    assert.equal((await fetch(`${base}/subscribers`, { headers })).status, 403);
    canRead = true;
    const list = await fetch(`${base}/subscribers?status=UNSUBSCRIBED`, { headers });
    assert.equal(list.status, 200);
    assert.equal(list.headers.get("cache-control"), "no-store");
    const listBody = (await list.json()) as { data: Record<string, unknown>[]; meta: { total: number } };
    assert.equal(listBody.meta.total, 3);
    assert.equal("confirmationTokenHash" in listBody.data[0], false);
    assert.equal("unsubscribeTokenHash" in listBody.data[0], false);
    assert.equal((await fetch(`${base}/subscribers?status=invalid`, { headers })).status, 400);

    for (const address of ["127.0.0.1", "::ffff:127.0.0.1"])
      newsletterRateLimit.resetKey(ipKeyGenerator(address));
    failDatabase = true;
    assert.equal((await post("/subscribe", { email: "database-error@example.invalid" })).status, 500);
    assert.equal(records.has("database-error@example.invalid"), false);
    failDatabase = false;
    failDelivery = true;
    assert.equal((await post("/subscribe", { email: "delivery-error@example.invalid" })).status, 200);
    assert.equal(records.get("delivery-error@example.invalid")?.status, "SUBSCRIBED");
    await waitFor(() => welcomeErrors === 1);
    delete process.env.RESEND_API_KEY;
    assert.equal((await post("/subscribe", { email: "no-provider@example.invalid" })).status, 200);
    assert.equal(records.get("no-provider@example.invalid")?.status, "SUBSCRIBED");
    await waitFor(() => welcomeErrors === 2);
    for (const address of ["127.0.0.1", "::ffff:127.0.0.1"])
      newsletterRateLimit.resetKey(ipKeyGenerator(address));
    for (let index = 0; index < 5; index++) {
      assert.equal((await post("/subscribe", { email: "invalid" })).status, 400);
    }
    assert.equal((await post("/subscribe", { email: "invalid" })).status, 429);
  } finally {
    releaseDelivery?.();
    server.close();
    server.closeAllConnections();
    Reflect.set(prisma, "$queryRaw", original.query);
    Reflect.set(prisma, "$transaction", original.transaction);
    Reflect.set(prisma.newsletterSubscription, "updateMany", original.updateMany);
    Reflect.set(prisma.newsletterSubscription, "findUnique", original.findUnique);
    Reflect.set(prisma.newsletterSubscription, "findFirst", original.findFirst);
    Reflect.set(prisma.abandonedCartDelivery, "findUnique", original.findDelivery);
    Reflect.set(prisma.newsletterSubscription, "findMany", original.findMany);
    Reflect.set(prisma.newsletterSubscription, "count", original.count);
    Reflect.set(prisma.user, "findFirst", original.auth);
    Reflect.set(logger, "error", original.logError);
    globalThis.fetch = original.fetch;
    for (const address of ["127.0.0.1", "::ffff:127.0.0.1"]) {
      newsletterRateLimit.resetKey(ipKeyGenerator(address));
      apiRateLimit.resetKey(ipKeyGenerator(address));
    }
    for (const [key, value] of env) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
