import { NextResponse, type NextRequest } from "next/server";
import { isReservedCategorySlug, storefrontCategoryPath } from "@sheetal/shared";
import { apiBaseUrl } from "@/lib/api-base-url";

export function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const isDevelopment = process.env.NODE_ENV === "development";
  const apiOrigin = new URL(apiBaseUrl).origin;
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://checkout.razorpay.com${isDevelopment ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'nonce-${nonce}'`,
    "style-src-attr 'unsafe-inline'",
    `img-src 'self' blob: data: https: ${apiOrigin}`,
    `media-src 'self' ${apiOrigin}`,
    "font-src 'self' data:",
    `connect-src 'self' ${apiOrigin} https://api.razorpay.com https://checkout.razorpay.com${isDevelopment ? " ws://localhost:3000" : ""}`,
    "frame-src 'self' https://api.razorpay.com https://checkout.razorpay.com",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isDevelopment ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const legacyCategory = request.nextUrl.pathname.match(
    /^\/category\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/,
  );
  const redirectUrl = request.nextUrl.clone();
  if (legacyCategory && !isReservedCategorySlug(legacyCategory[1])) {
    redirectUrl.pathname = storefrontCategoryPath(legacyCategory[1]);
  }
  const response =
    legacyCategory && !isReservedCategorySlug(legacyCategory[1])
      ? NextResponse.redirect(redirectUrl, 308)
      : NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  response.headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=()",
  );
  response.headers.set("Cross-Origin-Opener-Policy", "same-origin");
  if (!isDevelopment) {
    response.headers.set("Strict-Transport-Security", "max-age=31536000");
  }
  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
