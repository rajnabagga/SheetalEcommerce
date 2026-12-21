import { createHmac } from "node:crypto";
import * as oauth from "oauth4webapi";
import { z } from "zod";
import { HttpError } from "../../lib/http-error.js";

export const socialProviderSchema = z.enum(["google", "facebook"]);
export type SocialProvider = z.infer<typeof socialProviderSchema>;

const servers: Record<SocialProvider, oauth.AuthorizationServer> = {
  google: {
    issuer: "https://accounts.google.com",
    authorization_endpoint: "https://accounts.google.com/o/oauth2/v2/auth",
    token_endpoint: "https://oauth2.googleapis.com/token",
    jwks_uri: "https://www.googleapis.com/oauth2/v3/certs",
  },
  facebook: {
    issuer: "https://www.facebook.com",
    authorization_endpoint: "https://www.facebook.com/v27.0/dialog/oauth",
    token_endpoint: "https://graph.facebook.com/v27.0/oauth/access_token",
  },
};

function config(provider: SocialProvider) {
  const prefix = provider === "google" ? "GOOGLE" : "FACEBOOK";
  const clientId = process.env[`${prefix}_CLIENT_ID`]?.trim();
  const clientSecret = process.env[`${prefix}_CLIENT_SECRET`]?.trim();
  const apiUrl = process.env.API_PUBLIC_URL ?? (
    process.env.NODE_ENV === "production" ? "" : "http://localhost:4000"
  );
  const parsedUrl = z.url().safeParse(apiUrl);
  if (!clientId || !clientSecret || !parsedUrl.success) {
    throw new HttpError(503, "SOCIAL_NOT_CONFIGURED", `${provider === "google" ? "Google" : "Facebook"} sign-in is not configured.`);
  }
  const api = new URL(parsedUrl.data);
  if (
    api.origin !== api.href.replace(/\/$/, "") ||
    (api.protocol !== "https:" && !(process.env.NODE_ENV !== "production" && api.protocol === "http:" && ["localhost", "127.0.0.1"].includes(api.hostname)))
  ) {
    throw new HttpError(503, "SOCIAL_NOT_CONFIGURED", "Social sign-in is not configured.");
  }
  return {
    clientId,
    clientSecret,
    redirectUri: `${api.origin}/api/v1/auth/social/${provider}/callback`,
    client: { client_id: clientId } satisfies oauth.Client,
    server: servers[provider],
  };
}

export async function socialAuthorizationUrl(
  provider: SocialProvider,
  state: string,
  verifier: string,
  nonce: string,
) {
  const { clientId, redirectUri, server } = config(provider);
  const url = new URL(server.authorization_endpoint!);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", state);
  if (provider === "google") {
    url.searchParams.set("scope", "openid email profile");
    url.searchParams.set("nonce", nonce);
    url.searchParams.set("code_challenge", await oauth.calculatePKCECodeChallenge(verifier));
    url.searchParams.set("code_challenge_method", "S256");
  } else {
    url.searchParams.set("scope", "public_profile,email");
  }
  return url.toString();
}

const profileSchema = z.object({
  id: z.string().min(1).max(255),
  email: z.email().max(320).optional(),
  firstName: z.string().trim().max(100).optional(),
  lastName: z.string().trim().max(100).optional(),
});

async function graphJson(url: URL, accessToken: string) {
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${accessToken}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error("Facebook identity request failed.");
  return response.json() as Promise<unknown>;
}

export async function resolveSocialProfile(
  provider: SocialProvider,
  parameters: URLSearchParams,
  state: string,
  verifier: string,
  nonce: string,
) {
  const { clientId, clientSecret, redirectUri, client, server } = config(provider);
  const callback = oauth.validateAuthResponse(server, client, parameters, state);
  const tokenResponse = await oauth.authorizationCodeGrantRequest(
    server,
    client,
    oauth.ClientSecretPost(clientSecret),
    callback,
    redirectUri,
    provider === "google" ? verifier : oauth.nopkce,
    { signal: AbortSignal.timeout(10_000) },
  );
  const tokens = await oauth.processAuthorizationCodeResponse(
    server,
    client,
    tokenResponse,
    provider === "google" ? { expectedNonce: nonce, requireIdToken: true } : {},
  );
  if (provider === "google") {
    await oauth.validateApplicationLevelSignature(server, tokenResponse, {
      signal: AbortSignal.timeout(10_000),
    });
    const claims = oauth.getValidatedIdTokenClaims(tokens);
    return profileSchema.parse({
      id: claims?.sub,
      email: claims?.email_verified === true ? claims.email : undefined,
      firstName: claims?.given_name,
      lastName: claims?.family_name,
    });
  }

  const debugUrl = new URL("https://graph.facebook.com/v27.0/debug_token");
  debugUrl.searchParams.set("input_token", tokens.access_token);
  const appToken = `${clientId}|${clientSecret}`;
  debugUrl.searchParams.set("appsecret_proof", createHmac("sha256", clientSecret).update(appToken).digest("hex"));
  const debug = z.object({
    data: z.object({
      app_id: z.union([z.string(), z.number()]),
      user_id: z.string(),
      type: z.literal("USER"),
      is_valid: z.literal(true),
      expires_at: z.number().optional(),
    }),
  }).parse(await graphJson(debugUrl, appToken)).data;
  if (String(debug.app_id) !== clientId || (debug.expires_at && debug.expires_at <= Date.now() / 1000)) {
    throw new Error("Facebook token is invalid.");
  }
  const profileUrl = new URL("https://graph.facebook.com/v27.0/me");
  profileUrl.searchParams.set("fields", "id,email,first_name,last_name");
  profileUrl.searchParams.set("appsecret_proof", createHmac("sha256", clientSecret).update(tokens.access_token).digest("hex"));
  const profile = z.object({
    id: z.string(),
    email: z.email().optional(),
    first_name: z.string().optional(),
    last_name: z.string().optional(),
  }).parse(await graphJson(profileUrl, tokens.access_token));
  if (profile.id !== debug.user_id) throw new Error("Facebook identity mismatch.");
  return profileSchema.parse({
    id: profile.id,
    email: profile.email,
    firstName: profile.first_name,
    lastName: profile.last_name,
  });
}
