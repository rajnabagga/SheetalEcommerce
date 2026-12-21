import assert from "node:assert/strict";
import { test } from "node:test";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { resolveSocialProfile, socialAuthorizationUrl } from "./social-provider.js";

test("Google and Facebook identities require valid provider responses", async () => {
  const previous = { ...process.env };
  const originalFetch = globalThis.fetch;
  process.env.GOOGLE_CLIENT_ID = "google-test-client";
  process.env.GOOGLE_CLIENT_SECRET = "google-test-secret";
  process.env.FACEBOOK_CLIENT_ID = "facebook-test-client";
  process.env.FACEBOOK_CLIENT_SECRET = "facebook-test-secret";
  process.env.API_PUBLIC_URL = "http://localhost:4000";
  const state = "s".repeat(43);
  const verifier = "v".repeat(43);
  const nonce = "n".repeat(43);
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const { privateKey: wrongKey } = await generateKeyPair("RS256");
  const jwk = { ...await exportJWK(publicKey), kid: "test-key", alg: "RS256", use: "sig" };
  let tokenNonce = nonce;
  let signingKey = privateKey;
  let facebookAppId = "facebook-test-client";
  let facebookUserId = "facebook-user";
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname === "oauth2.googleapis.com") {
      assert.equal(init?.method, "POST");
      const token = await new SignJWT({
        nonce: tokenNonce,
        email: "customer@example.invalid",
        email_verified: true,
        given_name: "Test",
      })
        .setProtectedHeader({ alg: "RS256", kid: "test-key" })
        .setIssuer("https://accounts.google.com")
        .setAudience("google-test-client")
        .setSubject("google-user")
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(signingKey);
      return Response.json({ access_token: "google-access", token_type: "Bearer", id_token: token });
    }
    if (url.hostname === "www.googleapis.com") return Response.json({ keys: [jwk] });
    if (url.hostname === "graph.facebook.com" && url.pathname.endsWith("/oauth/access_token")) {
      assert.equal(init?.method, "POST");
      return Response.json({ access_token: "facebook-access", token_type: "bearer" });
    }
    if (url.pathname.endsWith("/debug_token")) {
      return Response.json({ data: {
        app_id: facebookAppId,
        user_id: facebookUserId,
        type: "USER",
        is_valid: true,
        expires_at: Math.floor(Date.now() / 1000) + 60,
      } });
    }
    if (url.pathname.endsWith("/me")) {
      assert.ok(url.searchParams.get("appsecret_proof"));
      return Response.json({ id: "facebook-user", first_name: "Test" });
    }
    throw new Error("Unexpected provider endpoint.");
  };
  try {
    const googleUrl = new URL(await socialAuthorizationUrl("google", state, verifier, nonce));
    assert.equal(googleUrl.searchParams.get("code_challenge_method"), "S256");
    assert.equal(googleUrl.searchParams.get("nonce"), nonce);
    assert.equal(googleUrl.searchParams.get("redirect_uri"), "http://localhost:4000/api/v1/auth/social/google/callback");
    const params = new URLSearchParams({ state, code: "authorization-code" });
    assert.deepEqual(await resolveSocialProfile("google", params, state, verifier, nonce), {
      id: "google-user",
      email: "customer@example.invalid",
      firstName: "Test",
      lastName: undefined,
    });
    tokenNonce = "wrong-nonce";
    await assert.rejects(resolveSocialProfile("google", params, state, verifier, nonce));
    tokenNonce = nonce;
    signingKey = wrongKey;
    await assert.rejects(resolveSocialProfile("google", params, state, verifier, nonce));
    await assert.rejects(resolveSocialProfile("google", params, "incorrect-state", verifier, nonce));
    const facebookUrl = new URL(await socialAuthorizationUrl("facebook", state, verifier, nonce));
    assert.equal(facebookUrl.hostname, "www.facebook.com");
    assert.deepEqual(await resolveSocialProfile("facebook", params, state, verifier, nonce), {
      id: "facebook-user",
      email: undefined,
      firstName: "Test",
      lastName: undefined,
    });
    facebookAppId = "another-app";
    await assert.rejects(resolveSocialProfile("facebook", params, state, verifier, nonce));
    facebookAppId = "facebook-test-client";
    facebookUserId = "another-user";
    await assert.rejects(resolveSocialProfile("facebook", params, state, verifier, nonce));
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "FACEBOOK_CLIENT_ID", "FACEBOOK_CLIENT_SECRET", "API_PUBLIC_URL"]) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
});
