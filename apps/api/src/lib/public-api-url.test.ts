import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveApiBaseUrl } from "@sheetal/shared";

test("API URLs preserve local development and normalize configured URLs", () => {
  assert.equal(resolveApiBaseUrl(undefined, "development"), "http://localhost:4000/api/v1");
  assert.equal(resolveApiBaseUrl("https://api.example.com/api/v1/", "production"), "https://api.example.com/api/v1");
});

test("production API URLs must be explicitly configured and safe to use", () => {
  for (const value of [
    undefined,
    "",
    "http://api.example.com/api/v1",
    "https://localhost/api/v1",
    "https://127.0.0.1/api/v1",
    "https://api.example.com/",
    "https://user:password@api.example.com/api/v1",
    "https://api.example.com/api/v1?token=value",
    "not a URL",
  ]) {
    assert.throws(() => resolveApiBaseUrl(value, "production"), /NEXT_PUBLIC_API_BASE_URL/);
  }
});
