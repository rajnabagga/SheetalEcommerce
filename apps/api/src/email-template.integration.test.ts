import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { SignJWT } from "jose";
import { prisma } from "./lib/prisma.js";

test("authentication and notifications use the newsletter layout without changing email content", async () => {
  const keys = ["EMAIL_PROVIDER", "RESEND_API_KEY", "EMAIL_FROM", "JWT_SECRET", "STOREFRONT_URL", "LOG_LEVEL"] as const;
  const env = new Map(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, {
    EMAIL_PROVIDER: "resend", RESEND_API_KEY: "test", EMAIL_FROM: "sender@example.invalid",
    JWT_SECRET: "email-template-test-secret-longer-than-thirty-two-characters",
    STOREFRONT_URL: "https://shop.example.invalid", LOG_LEVEL: "silent",
  });
  const id = "11111111-1111-4111-8111-111111111111";
  const original = {
    findUnique: prisma.user.findUnique, findFirst: prisma.user.findFirst,
    transaction: prisma.$transaction, create: prisma.notification.create,
    update: prisma.notification.update, fetch: globalThis.fetch,
  };
  const emails: { subject: string; text?: string; html: string; attachments: { content_id: string }[] }[] = [];
  const tokenStore = { count: async () => 0, updateMany: async () => ({ count: 0 }), create: async () => ({}) };
  Reflect.set(prisma.user, "findUnique", async () => ({
    id, email: "customer@example.invalid", status: "ACTIVE", emailVerifiedAt: null, deletedAt: null,
    passwordHash: "hash", roles: [{ role: { key: "CUSTOMER" } }],
  }));
  Reflect.set(prisma.user, "findFirst", async ({ where }: { where: { email?: string } }) =>
    where.email ? { id, email: "customer@example.invalid" } : {
      id, email: "admin@example.invalid",
      roles: [{ role: { key: "ADMIN", permissions: [{ permission: { key: "notifications.write" } }] } }],
    });
  Reflect.set(prisma, "$transaction", async (operation: (value: unknown) => Promise<unknown>) =>
    operation({ emailVerificationToken: tokenStore, passwordResetToken: tokenStore }));
  Reflect.set(prisma.notification, "create", async ({ data }: { data: Record<string, unknown> }) => ({ id, ...data }));
  Reflect.set(prisma.notification, "update", async ({ data }: { data: Record<string, unknown> }) => ({ id, ...data }));
  globalThis.fetch = async (input, init) => {
    if (input === "https://api.resend.com/emails") {
      emails.push(JSON.parse(String(init?.body)) as (typeof emails)[number]);
      return Response.json({ id: "provider-id" });
    }
    return original.fetch(input, init);
  };
  const { app } = await import("./app.js");
  const server = app.listen(0);
  await once(server, "listening");
  const root = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  const jwt = await new SignJWT({ sid: id }).setProtectedHeader({ alg: "HS256" }).setSubject(id)
    .setIssuer("sheetal-api").setAudience("sheetal-client").setIssuedAt().setExpirationTime("5m")
    .sign(new TextEncoder().encode(process.env.JWT_SECRET));
  const headers = { origin: "http://localhost:3001", cookie: `sheetal_access=${jwt}; sheetal_csrf=test`, "x-csrf-token": "test", "content-type": "application/json" };
  const post = (path: string, body: unknown) => fetch(`${root}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
  const waitForEmails = async (count: number) => {
    const deadline = Date.now() + 3000;
    while (emails.length < count) {
      if (Date.now() > deadline) throw new Error("Timed out waiting for mocked email.");
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  };
  try {
    assert.equal((await post("/auth/email/verification/resend", { email: "customer@example.invalid" })).status, 202);
    await waitForEmails(1);
    assert.match(emails[0].html, />Verify email<\/a>/);
    assert.match(emails[0].html, /https:\/\/shop\.example\.invalid\/verify-email#token=/);
    assert.match(emails[0].text!, /expires in one hour/);

    assert.equal((await post("/auth/password/forgot", { email: "customer@example.invalid" })).status, 202);
    await waitForEmails(2);
    assert.match(emails[1].html, />Reset password<\/a>/);
    assert.match(emails[1].html, /https:\/\/shop\.example\.invalid\/reset-password#token=/);

    const base = { channel: "EMAIL", recipient: "buyer@example.invalid", templateKey: "test" };
    const text = await post("/notifications", {
      ...base, idempotencyKey: "text-notification-1",
      payload: { subject: "Hello <buyer>", text: "First <line>\nSecond line", html: "" },
    });
    assert.equal(text.status, 201);
    assert.equal((await text.json() as { data: { providerId: string } }).data.providerId, "provider-id");
    assert.equal(emails[2].text, "First <line>\nSecond line");
    assert.match(emails[2].html, /Hello &lt;buyer&gt;/);
    assert.match(emails[2].html, /First &lt;line&gt;<br>Second line/);

    const html = await post("/notifications", {
      ...base, idempotencyKey: "html-notification-1",
      payload: { subject: "Custom message", html: "<p><strong>Important</strong> update</p>" },
    });
    assert.equal(html.status, 201);
    assert.match(emails[3].html, /<p><strong>Important<\/strong> update<\/p>/);
    for (const email of emails) {
      assert.match(email.html, /background-color:#f5f1e8/);
      assert.match(email.html, /src="cid:sheetal-newsletter-logo"/);
      assert.equal(email.attachments[0].content_id, "sheetal-newsletter-logo");
    }
  } finally {
    server.close(); server.closeAllConnections();
    Reflect.set(prisma.user, "findUnique", original.findUnique);
    Reflect.set(prisma.user, "findFirst", original.findFirst);
    Reflect.set(prisma, "$transaction", original.transaction);
    Reflect.set(prisma.notification, "create", original.create);
    Reflect.set(prisma.notification, "update", original.update);
    globalThis.fetch = original.fetch;
    for (const [key, value] of env) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
});
