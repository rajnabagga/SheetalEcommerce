import type { Request, Response } from "express";
import { rateLimit } from "express-rate-limit";

function rateLimitResponse(request: Request, response: Response) {
  response.status(429).json({
    error: {
      code: "RATE_LIMITED",
      message: "Too many requests. Try again later.",
      requestId: response.getHeader("X-Request-Id") ?? request.header("x-request-id"),
    },
  });
}

export const apiRateLimit = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: rateLimitResponse,
});

export const authRateLimit = rateLimit({
  windowMs: 15 * 60_000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: rateLimitResponse,
});

export const appointmentRateLimit = rateLimit({
  windowMs: 15 * 60_000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: rateLimitResponse,
});

export const newsletterRateLimit = rateLimit({
  windowMs: 15 * 60_000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: rateLimitResponse,
});
