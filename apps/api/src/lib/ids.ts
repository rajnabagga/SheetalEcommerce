import { z } from "zod";
import { HttpError } from "./http-error.js";

const uuidSchema = z.string().uuid();

export function parseId(value: unknown, name = "id"): string {
  const result = uuidSchema.safeParse(value);
  if (!result.success) {
    throw new HttpError(400, "INVALID_ID", `${name} must be a valid UUID.`);
  }
  return result.data;
}

export function routeId(request: { params: Record<string, unknown> }, name = "id") {
  return parseId(request.params[name], name);
}
