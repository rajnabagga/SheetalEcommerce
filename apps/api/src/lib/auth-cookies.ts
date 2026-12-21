import { randomBytes } from "node:crypto";
import type { Response } from "express";

export const ACCESS_COOKIE = "sheetal_access";
export const REFRESH_COOKIE = "sheetal_refresh";
export const CSRF_COOKIE = "sheetal_csrf";

const isProduction = process.env.NODE_ENV === "production";
const cookieDomain = process.env.COOKIE_DOMAIN;
const commonOptions = {
  secure: isProduction,
  sameSite: "lax" as const,
  ...(cookieDomain ? { domain: cookieDomain } : {}),
};

export function createCsrfToken() {
  return randomBytes(32).toString("base64url");
}

export function setCsrfCookie(response: Response, csrfToken = createCsrfToken()) {
  response.cookie(CSRF_COOKIE, csrfToken, {
    ...commonOptions,
    httpOnly: false,
    path: "/",
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
  return csrfToken;
}

export function setAuthCookies(
  response: Response,
  accessToken: string,
  refreshToken: string,
) {
  response.cookie(ACCESS_COOKIE, accessToken, {
    ...commonOptions,
    httpOnly: true,
    path: "/api/v1",
    maxAge: 15 * 60 * 1000,
  });
  response.cookie(REFRESH_COOKIE, refreshToken, {
    ...commonOptions,
    httpOnly: true,
    path: "/api/v1/auth",
    maxAge: 30 * 24 * 60 * 60 * 1000,
  });
  return setCsrfCookie(response);
}

export function clearAuthCookies(response: Response) {
  response.clearCookie(ACCESS_COOKIE, {
    ...commonOptions,
    httpOnly: true,
    path: "/api/v1",
  });
  response.clearCookie(REFRESH_COOKIE, {
    ...commonOptions,
    httpOnly: true,
    path: "/api/v1/auth",
  });
  response.clearCookie(CSRF_COOKIE, {
    ...commonOptions,
    httpOnly: false,
    path: "/",
  });
}
