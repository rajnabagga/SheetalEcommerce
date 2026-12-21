import assert from "node:assert/strict";
import { test } from "node:test";
import {
  apiDelete,
  apiGet,
  apiGetPage,
  apiPost,
  StorefrontApiError,
} from "./storefront-api";

test("API helpers retain data, pagination and explicit invalid-page errors", async () => {
  const originalFetch = globalThis.fetch;
  const responses = [
    new Response(JSON.stringify({ data: { name: "test" } }), { status: 200 }),
    new Response(
      JSON.stringify({
        data: [1],
        meta: { page: 1, limit: 24, total: 1, totalPages: 1 },
      }),
      { status: 200 },
    ),
    new Response(JSON.stringify({ data: [1] }), { status: 200 }),
    new Response(JSON.stringify({ data: { csrfToken: "token" } }), { status: 200 }),
    new Response(null, { status: 204 }),
  ];
  globalThis.fetch = async () => {
    const response = responses.shift();
    assert.ok(response);
    return response;
  };
  try {
    assert.deepEqual(await apiGet("/test"), { name: "test" });
    assert.deepEqual(await apiGetPage("/test"), {
      data: [1],
      meta: { page: 1, limit: 24, total: 1, totalPages: 1 },
    });
    await assert.rejects(apiGetPage("/test"), StorefrontApiError);
    assert.equal(await apiDelete("/test"), undefined);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("API mutations send the CSRF token and session refresh retries once", async () => {
  const originalFetch = globalThis.fetch;
  const calls: { url: string; init?: RequestInit }[] = [];
  const responses = [
    new Response(JSON.stringify({ data: { csrfToken: "mutation-token" } }), {
      status: 200,
    }),
    new Response(JSON.stringify({ data: { ok: true } }), { status: 200 }),
    new Response(JSON.stringify({ error: { message: "Unauthorized" } }), {
      status: 401,
    }),
    new Response(JSON.stringify({ data: { csrfToken: "refresh-token" } }), {
      status: 200,
    }),
    new Response(JSON.stringify({ data: {} }), { status: 200 }),
    new Response(JSON.stringify({ data: "retried" }), { status: 200 }),
  ];
  globalThis.fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    const response = responses.shift();
    assert.ok(response);
    return response;
  };
  try {
    assert.deepEqual(await apiPost("/test", { value: 1 }), { ok: true });
    assert.equal(
      new Headers(calls[1].init?.headers).get("x-csrf-token"),
      "mutation-token",
    );
    assert.equal(await apiGet("/test"), "retried");
    assert.ok(calls[4].url.endsWith("/auth/refresh"));
    assert.equal(
      new Headers(calls[4].init?.headers).get("x-csrf-token"),
      "refresh-token",
    );
    assert.ok(calls.every(({ init }) => init?.credentials === "include"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("logout sends CSRF credentials and reports server failure", async () => {
  const originalFetch = globalThis.fetch;
  const calls: { url: string; init?: RequestInit }[] = [];
  const responses = [
    new Response(JSON.stringify({ data: { csrfToken: "logout-token" } }), {
      status: 200,
    }),
    new Response(null, { status: 204 }),
    new Response(JSON.stringify({ data: { csrfToken: "logout-token" } }), {
      status: 200,
    }),
    new Response(JSON.stringify({ error: { message: "Logout failed." } }), {
      status: 500,
    }),
  ];
  globalThis.fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    const response = responses.shift();
    assert.ok(response);
    return response;
  };
  try {
    assert.equal(await apiPost<void>("/auth/logout", {}), undefined);
    assert.ok(calls[1].url.endsWith("/auth/logout"));
    assert.equal(calls[1].init?.method, "POST");
    assert.equal(calls[1].init?.credentials, "include");
    assert.equal(
      new Headers(calls[1].init?.headers).get("x-csrf-token"),
      "logout-token",
    );
    await assert.rejects(apiPost("/auth/logout", {}), /Logout failed/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
