import type { ErrorRequestHandler, RequestHandler } from "express";
import { Prisma } from "@prisma/client";
import { ZodError } from "zod";
import { logger } from "../lib/logger.js";
import { HttpError } from "../lib/http-error.js";

export const notFoundHandler: RequestHandler = (request, _response, next) => {
  next(
    new HttpError(
      404,
      "NOT_FOUND",
      `No route matches ${request.method} ${request.path}.`,
    ),
  );
};

export const errorHandler: ErrorRequestHandler = (error, request, response, next) => {
  void next;
  let status = 500;
  let code = "INTERNAL_SERVER_ERROR";
  let message = "An unexpected error occurred.";
  let details: unknown;

  if (error instanceof HttpError) {
    ({ status, code, message, details } = error);
  } else if (error instanceof ZodError) {
    status = 400;
    code = "VALIDATION_ERROR";
    message = "Request validation failed.";
    details = error.issues.map((issue) => ({
      path: issue.path.join("."),
      message: issue.message,
    }));
  } else if (isBodyParserError(error)) {
    status = error.status;
    code = error.type === "entity.too.large" ? "PAYLOAD_TOO_LARGE" : "INVALID_JSON";
    message =
      error.type === "entity.too.large"
        ? "Request body exceeds the allowed size."
        : "Request body is not valid JSON.";
  } else if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2025") {
      status = 404;
      code = "NOT_FOUND";
      message = "The requested record does not exist.";
    } else if (error.code === "P2002") {
      status = 409;
      code = "CONFLICT";
      message = "A record with the supplied unique value already exists.";
    } else if (error.code === "P2003" || error.code === "P2014") {
      status = 409;
      code = "RELATION_CONFLICT";
      message = "The operation conflicts with related records.";
    } else if (error.code === "P2034") {
      status = 409;
      code = "TRANSACTION_CONFLICT";
      message = "The operation conflicted with another update. Retry the request.";
    } else if (error.code === "P2000") {
      status = 400;
      code = "VALUE_TOO_LONG";
      message = "A submitted value exceeds the allowed length.";
    } else if (["P1001", "P1002", "P1008"].includes(error.code)) {
      status = 503;
      code = "DATABASE_UNAVAILABLE";
      message = "The database is temporarily unavailable.";
    }
  }

  if (status >= 500) {
    logger.error(
      { err: error, requestId: response.getHeader("x-request-id") },
      "Unhandled API request error",
    );
  }

  response.status(status).json({
    error: {
      code,
      message,
      ...(details === undefined ? {} : { details }),
      requestId: response.getHeader("x-request-id"),
    },
  });
};

function isBodyParserError(
  error: unknown,
): error is { status: 400 | 413; type: "entity.parse.failed" | "entity.too.large" } {
  if (typeof error !== "object" || error === null) return false;
  const candidate = error as { status?: unknown; type?: unknown };
  return (
    (candidate.status === 400 && candidate.type === "entity.parse.failed") ||
    (candidate.status === 413 && candidate.type === "entity.too.large")
  );
}
