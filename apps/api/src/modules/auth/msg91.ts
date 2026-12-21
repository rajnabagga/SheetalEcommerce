import { z } from "zod";
import { HttpError } from "../../lib/http-error.js";
import { logger } from "../../lib/logger.js";

const responseSchema = z.object({
  type: z.enum(["success", "error"]),
  code: z.union([z.string(), z.number()]).optional(),
});

export function mobileAuthConfig() {
  const key = process.env.MSG91_AUTH_KEY?.trim();
  const template = process.env.MSG91_TEMPLATE_ID?.trim();
  if (!key || !template) {
    throw new HttpError(
      503,
      "MOBILE_AUTH_NOT_CONFIGURED",
      "Mobile sign-in is not available yet. Please try again later.",
    );
  }
  return { key, template };
}

async function request(url: URL, init: RequestInit, fetcher: typeof fetch) {
  let response: Response;
  try {
    response = await fetcher(url, { ...init, signal: AbortSignal.timeout(10_000) });
  } catch {
    logger.warn("Mobile verification provider request failed.");
    throw new HttpError(503, "MOBILE_AUTH_UNAVAILABLE", "Mobile verification is unavailable. Please try again.");
  }
  if (!response.ok) {
    logger.warn({ status: response.status }, "Mobile verification provider rejected a request.");
    throw new HttpError(503, "MOBILE_AUTH_UNAVAILABLE", "Mobile verification is unavailable. Please try again.");
  }
  const payload: unknown = await response.json().catch(() => null);
  const parsed = responseSchema.safeParse(payload);
  if (!parsed.success) {
    throw new HttpError(502, "MOBILE_AUTH_INVALID_RESPONSE", "Mobile verification is unavailable. Please try again.");
  }
  return parsed.data.type === "success" && String(parsed.data.code ?? "") !== "201";
}

export async function sendMobileOtp(phone: string, fetcher: typeof fetch = fetch) {
  const { key, template } = mobileAuthConfig();
  const url = new URL("https://control.msg91.com/api/v5/otp");
  url.search = new URLSearchParams({
    template_id: template,
    mobile: phone.slice(1),
    otp_length: "6",
    otp_expiry: "5",
  }).toString();
  const success = await request(
    url,
    { method: "POST", headers: { authkey: key, "content-type": "application/json" }, body: "{}" },
    fetcher,
  );
  if (!success) {
    throw new HttpError(503, "MOBILE_AUTH_UNAVAILABLE", "Could not send a verification code. Please try again.");
  }
}

export async function verifyMobileOtp(
  phone: string,
  code: string,
  fetcher: typeof fetch = fetch,
) {
  const { key } = mobileAuthConfig();
  const url = new URL("https://control.msg91.com/api/v5/otp/verify");
  url.search = new URLSearchParams({ mobile: phone.slice(1), otp: code }).toString();
  return request(url, { method: "GET", headers: { authkey: key } }, fetcher);
}
