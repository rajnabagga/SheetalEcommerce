import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import express from "express";
import { createOpaqueToken, hashOpaqueToken } from "./auth-tokens.js";
import { hasAllPermissions } from "../middleware/auth.js";
import { loadRuntimeConfig, trustedProxyCidrs } from "../config/env.js";
import { HttpError } from "./http-error.js";

test("refresh tokens are opaque, unpredictable-format values stored as irreversible hashes", () => {
  const first = createOpaqueToken();
  const second = createOpaqueToken();
  assert.match(first, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(first, second);
  assert.notEqual(hashOpaqueToken(first), first);
  assert.equal(hashOpaqueToken(first), hashOpaqueToken(first));
});

test("customer permissions do not satisfy administrative permission checks", () => {
  const customerPermissions = ["orders.read", "reviews.write"];
  assert.equal(hasAllPermissions(customerPermissions, ["orders.read"]), true);
  assert.equal(hasAllPermissions(customerPermissions, ["access.manage"]), false);
  assert.equal(
    hasAllPermissions(customerPermissions, ["orders.read", "inventory.write"]),
    false,
  );
});

test("production configuration requires HTTPS links, explicit origins, and email delivery", () => {
  const keys = [
    "NODE_ENV",
    "DATABASE_URL",
    "JWT_SECRET",
    "STOREFRONT_URL",
    "CORS_ORIGINS",
    "RESEND_API_KEY",
    "EMAIL_FROM",
  ] as const;
  const original = new Map(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, {
    NODE_ENV: "production",
    DATABASE_URL: "postgresql://user:password@localhost:5432/sheetal",
    JWT_SECRET: "a-production-test-secret-that-is-long-enough",
    STOREFRONT_URL: "http://localhost:3000",
    CORS_ORIGINS: "http://localhost:3000",
  });
  delete process.env.RESEND_API_KEY;
  delete process.env.EMAIL_FROM;

  try {
    assert.throws(
      () => loadRuntimeConfig(),
      (error: unknown) =>
        error instanceof HttpError && error.code === "CONFIGURATION_ERROR",
    );

    process.env.STOREFRONT_URL = "https://shop.example.com";
    process.env.CORS_ORIGINS = "https://shop.example.com,https://admin.example.com";
    process.env.RESEND_API_KEY = "re_test";
    process.env.EMAIL_FROM = "accounts@example.com";
    assert.equal(loadRuntimeConfig().STOREFRONT_URL, "https://shop.example.com");

    for (const origins of [
      "",
      "*",
      "http://shop.example.com",
      "https://shop.example.com/path",
      "https://admin.example.com",
      "https://shop.example.com,https://localhost",
    ]) {
      process.env.CORS_ORIGINS = origins;
      assert.throws(() => loadRuntimeConfig(), { code: "CONFIGURATION_ERROR" });
    }
    process.env.CORS_ORIGINS = "https://shop.example.com";
    process.env.STOREFRONT_URL = "https://shop.example.com/path";
    assert.throws(() => loadRuntimeConfig(), { code: "CONFIGURATION_ERROR" });
  } finally {
    for (const [key, value] of original) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("trusted proxies require specific IP addresses or CIDR ranges", () => {
  assert.equal(trustedProxyCidrs(""), false);
  assert.deepEqual(trustedProxyCidrs("192.0.2.1, 2001:db8::/32"), [
    "192.0.2.1",
    "2001:db8::/32",
  ]);
  const app = express();
  app.set("trust proxy", trustedProxyCidrs("192.0.2.1,2001:db8::/32"));
  const trust = app.get("trust proxy fn") as (address: string, index: number) => boolean;
  assert.equal(trust("192.0.2.1", 0), true);
  assert.equal(trust("192.0.2.2", 0), false);
  for (const value of ["*", "true", "0.0.0.0/0", "192.0.2.0/33", "192.0.2.1,", "not-an-ip"]) {
    assert.throws(() => trustedProxyCidrs(value), { code: "CONFIGURATION_ERROR" });
  }
});

test("request logging redacts webhook and CSRF credentials", () => {
  const loggerUrl = new URL("./logger.ts", import.meta.url).href;
  const script = `
    import { logger } from ${JSON.stringify(loggerUrl)};
    logger.info({ req: { headers: {
      "x-api-key": "private-webhook-token",
      "x-csrf-token": "private-csrf-token",
      "content-type": "application/json"
    } } }, "request completed");
  `;
  const result = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "--eval", script], {
    encoding: "utf8",
    env: { ...process.env, LOG_LEVEL: "info" },
  });
  assert.equal(result.status, 0, result.stderr);
  const entry = JSON.parse(result.stdout) as { req: { headers: Record<string, string> } };
  assert.equal(entry.req.headers["x-api-key"], "[REDACTED]");
  assert.equal(entry.req.headers["x-csrf-token"], "[REDACTED]");
  assert.equal(entry.req.headers["content-type"], "application/json");
});
