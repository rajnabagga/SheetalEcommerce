import { timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";
import { ACCESS_COOKIE, CSRF_COOKIE, REFRESH_COOKIE } from "../lib/auth-cookies.js";
import { HttpError } from "../lib/http-error.js";

const allowedOrigins = (
  process.env.CORS_ORIGINS ?? "http://localhost:3000,http://localhost:3001"
)
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

function tokensMatch(cookieToken: string | undefined, headerToken: string | undefined) {
  if (!cookieToken || !headerToken) return false;
  const cookieBuffer = Buffer.from(cookieToken);
  const headerBuffer = Buffer.from(headerToken);
  return (
    cookieBuffer.length === headerBuffer.length &&
    timingSafeEqual(cookieBuffer, headerBuffer)
  );
}

export const csrfProtection: RequestHandler = (request, _response, next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(request.method)) {
    next();
    return;
  }
  const cookies = request.cookies as Record<string, string> | undefined;
  const hasSessionCookie = Boolean(
    cookies?.[ACCESS_COOKIE] || cookies?.[REFRESH_COOKIE],
  );
  if (!hasSessionCookie) {
    next();
    return;
  }

  const origin = request.get("origin");
  if (!origin || !allowedOrigins.includes(origin)) {
    next(
      new HttpError(403, "CSRF_ORIGIN_DENIED", "The request origin is not allowed."),
    );
    return;
  }
  if (!tokensMatch(cookies?.[CSRF_COOKIE], request.get("x-csrf-token"))) {
    next(new HttpError(403, "CSRF_TOKEN_INVALID", "A valid CSRF token is required."));
    return;
  }
  next();
};
