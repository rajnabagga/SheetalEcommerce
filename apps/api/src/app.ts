import { randomUUID } from "node:crypto";
import cors from "cors";
import cookieParser from "cookie-parser";
import express from "express";
import helmet from "helmet";
import type { RequestHandler } from "express";
import { pinoHttp } from "pino-http";
import swaggerUi from "swagger-ui-express";
import { API_PREFIX } from "@sheetal/shared";
import { apiRouter } from "./routes/index.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { apiRateLimit } from "./middleware/rate-limit.js";
import { logger } from "./lib/logger.js";
import { prisma } from "./lib/prisma.js";
import { openApiDocument } from "./openapi.js";
import { HttpError } from "./lib/http-error.js";
import { csrfProtection } from "./middleware/csrf.js";
import { trustedProxyCidrs } from "./config/env.js";

export const app = express();

const corsOrigins = (
  process.env.CORS_ORIGINS ?? "http://localhost:3000,http://localhost:3001"
)
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.disable("x-powered-by");
app.set("trust proxy", trustedProxyCidrs());
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", "data:", "https:"],
        connectSrc: ["'self'"],
      },
    },
  }),
);
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || corsOrigins.includes(origin)) {
        callback(null, true);
        return;
      }
      callback(new HttpError(403, "CORS_ORIGIN_DENIED", "This origin is not allowed."));
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: [
      "Authorization",
      "Content-Type",
      "Idempotency-Key",
      "X-Request-Id",
      "X-CSRF-Token",
    ],
    exposedHeaders: ["X-Request-Id", "RateLimit"],
    credentials: true,
    maxAge: 600,
  }),
);
app.use(
  pinoHttp({
    logger,
    genReqId(request, response) {
      const requestId = request.headers["x-request-id"];
      const id =
        typeof requestId === "string" && /^[\w-]{8,120}$/.test(requestId)
          ? requestId
          : randomUUID();
      response.setHeader("X-Request-Id", id);
      return id;
    },
    customAttributeKeys: { reqId: "requestId" },
    serializers: {
      req(request) {
        if (typeof request.url === "string" && request.url.startsWith("/api/v1/auth/social/")) {
          return { ...request, url: request.url.split("?")[0], query: {} };
        }
        return request;
      },
    },
  }),
);
app.use("/api/v1/categories", express.json({ limit: "2mb" }));
app.use("/api/v1/banners", express.json({ limit: "2mb" }));
app.use("/api/v1/text-pages", express.json({ limit: "10mb" }));
app.use("/api/v1/products", express.json({ limit: "13mb" }));
app.use(
  express.json({
    limit: "1mb",
    verify(request, _response, buffer) {
      Object.assign(request, { rawBody: Buffer.from(buffer) });
    },
  }),
);
app.use(cookieParser());

app.get("/health/live", (_request, response) => {
  response.status(200).json({ status: "ok", service: "api" });
});

app.get("/health/ready", async (_request, response) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    response
      .status(200)
      .json({ status: "ready", service: "api", dependencies: { database: "ok" } });
  } catch (error) {
    logger.error({ err: error }, "Database readiness check failed.");
    response.status(503).json({
      status: "not_ready",
      service: "api",
      dependencies: { database: "unavailable" },
    });
  }
});

app.get("/openapi.json", (_request, response) => {
  response.json(openApiDocument);
});
const swaggerDocsCsp: RequestHandler = (_request, response, next) => {
  response.setHeader(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      "font-src 'self'",
      "connect-src 'self'",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
    ].join("; "),
  );
  next();
};
app.use("/api-docs", swaggerDocsCsp, swaggerUi.serve, swaggerUi.setup(openApiDocument));

app.use(API_PREFIX, csrfProtection, apiRateLimit, apiRouter);
app.use(notFoundHandler);
app.use(errorHandler);
