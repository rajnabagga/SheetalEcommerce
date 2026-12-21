import assert from "node:assert/strict";
import { test } from "node:test";
import nodemailer from "nodemailer";
import { loadRuntimeConfig } from "../config/env.js";
import { assertEmailProviderConfigured, sendTransactionalEmail } from "./email.js";
import { brandedEmail, emailActionHtml, emailTextHtml } from "./email-template.js";
import { HttpError } from "./http-error.js";

test("shared email layout escapes text and action links and attaches the newsletter logo", async () => {
  const body = emailTextHtml("Hello <customer>\nSecond line") +
    emailActionHtml("View & confirm", "https://example.invalid/?a=1&b=2");
  const template = await brandedEmail({ title: "Test <title>", eyebrow: "An & update", bodyHtml: body });
  assert.match(template.html, /background-color:#f5f1e8/);
  assert.match(template.html, /src="cid:sheetal-newsletter-logo"/);
  assert.match(template.html, /Test &lt;title&gt;/);
  assert.match(template.html, /An &amp; update/);
  assert.match(template.html, /Hello &lt;customer&gt;<br>Second line/);
  assert.match(template.html, /href="https:\/\/example\.invalid\/\?a=1&amp;b=2"/);
  assert.match(template.html, /View &amp; confirm/);
  assert.equal(template.inlineImages[0].contentId, "sheetal-newsletter-logo");
  assert.equal(template.inlineImages[0].content.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
});

test("Gmail uses TLS, validates configuration and reports uncertain delivery without exposing secrets", async () => {
  const keys = [
    "EMAIL_PROVIDER",
    "GMAIL_USER",
    "GMAIL_APP_PASSWORD",
    "NODE_ENV",
    "DATABASE_URL",
    "JWT_SECRET",
    "EMAIL_FROM",
    "RESEND_API_KEY",
  ] as const;
  const originals = new Map(keys.map((key) => [key, process.env[key]]));
  const createTransport = nodemailer.createTransport;
  const originalFetch = globalThis.fetch;
  const options: unknown[] = [];
  const messages: unknown[] = [];
  let outcome: "success" | "auth" | "timeout" = "success";
  let closes = 0;
  try {
    Object.assign(process.env, {
      EMAIL_PROVIDER: "gmail",
      GMAIL_USER: "store@example.invalid",
      GMAIL_APP_PASSWORD: "test app password",
      NODE_ENV: "development",
      DATABASE_URL: "postgresql://test:test@localhost/test",
      JWT_SECRET: "a-test-secret-longer-than-thirty-two-characters",
      EMAIL_FROM: "",
      RESEND_API_KEY: "",
    });
    assert.equal(loadRuntimeConfig().EMAIL_PROVIDER, "gmail");
    delete process.env.GMAIL_APP_PASSWORD;
    assert.throws(() => loadRuntimeConfig(), { code: "CONFIGURATION_ERROR" });
    assert.throws(() => assertEmailProviderConfigured(), {
      code: "EMAIL_PROVIDER_NOT_CONFIGURED",
    });
    process.env.GMAIL_APP_PASSWORD = "test app password";
    Reflect.set(nodemailer, "createTransport", (config: unknown) => {
      options.push(config);
      return {
        async sendMail(message: unknown) {
          messages.push(message);
          if (outcome === "auth")
            throw Object.assign(new Error("secret should not escape"), {
              code: "EAUTH",
            });
          if (outcome === "timeout")
            throw Object.assign(new Error("secret should not escape"), {
              code: "ETIMEDOUT",
            });
          return { accepted: ["customer@example.invalid"], rejected: [] };
        },
        close() {
          closes++;
        },
      };
    });
    const message = {
      to: "customer@example.invalid",
      subject: "Appointment",
      text: "Hello",
      html: "<p>Hello</p>",
      idempotencyKey: "appointment/test",
    };
    await sendTransactionalEmail(message);
    assert.deepEqual(options[0], {
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: { user: "store@example.invalid", pass: "testapppassword" },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 30_000,
    });
    assert.deepEqual(messages[0], {
      from: "store@example.invalid",
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
    const inlineImages = [{ filename: "logo.png", content: Buffer.from("logo"), contentId: "logo" }];
    await sendTransactionalEmail({ ...message, inlineImages });
    assert.deepEqual(messages[1], {
      from: "store@example.invalid",
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
      attachments: [{ filename: "logo.png", content: Buffer.from("logo"), cid: "logo" }],
    });
    outcome = "auth";
    await assert.rejects(
      sendTransactionalEmail(message),
      (error: unknown) =>
        error instanceof HttpError &&
        error.code === "EMAIL_PROVIDER_ERROR" &&
        !error.message.includes("secret"),
    );
    outcome = "timeout";
    await assert.rejects(
      sendTransactionalEmail(message),
      (error: unknown) =>
        error instanceof HttpError &&
        error.code === "EMAIL_DELIVERY_UNKNOWN" &&
        !error.message.includes("secret"),
    );
    assert.equal(closes, 4);

    process.env.EMAIL_PROVIDER = "resend";
    process.env.RESEND_API_KEY = "re_test";
    process.env.EMAIL_FROM = "sender@example.invalid";
    let resendKey: string | null = null;
    let resendBody: unknown;
    globalThis.fetch = async (_url, init) => {
      resendKey = new Headers(init?.headers).get("Idempotency-Key");
      resendBody = JSON.parse(String(init?.body)) as unknown;
      return Response.json({ id: "provider-id" });
    };
    await sendTransactionalEmail({ ...message, inlineImages });
    assert.equal(resendKey, "appointment/test");
    assert.deepEqual(resendBody, {
      from: "sender@example.invalid",
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
      attachments: [{ filename: "logo.png", content: Buffer.from("logo").toString("base64"), content_id: "logo" }],
    });
  } finally {
    Reflect.set(nodemailer, "createTransport", createTransport);
    globalThis.fetch = originalFetch;
    for (const [key, value] of originals) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
