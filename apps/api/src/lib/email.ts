import nodemailer from "nodemailer";
import { z } from "zod";
import { HttpError } from "./http-error.js";

export function assertEmailProviderConfigured() {
  const provider = process.env.EMAIL_PROVIDER || "resend";
  if (provider === "gmail") {
    const user = process.env.GMAIL_USER?.trim();
    const pass = process.env.GMAIL_APP_PASSWORD?.replace(/\s/g, "");
    if (!user || !z.email().safeParse(user).success || !pass) {
      throw new HttpError(
        503,
        "EMAIL_PROVIDER_NOT_CONFIGURED",
        "Gmail email delivery is not configured.",
      );
    }
    return { provider, user, pass } as const;
  }
  if (provider !== "resend") {
    throw new HttpError(
      503,
      "EMAIL_PROVIDER_NOT_CONFIGURED",
      "Email provider is invalid.",
    );
  }
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) {
    throw new HttpError(
      503,
      "EMAIL_PROVIDER_NOT_CONFIGURED",
      "Email delivery is not configured.",
    );
  }
  return { provider, apiKey, from } as const;
}

export async function sendTransactionalEmail(input: {
  to: string;
  subject: string;
  text: string;
  html: string;
  idempotencyKey?: string;
  inlineImages?: { filename: string; content: Buffer; contentId: string }[];
}) {
  const config = assertEmailProviderConfigured();
  const { idempotencyKey, inlineImages, ...email } = input;
  if (config.provider === "gmail") {
    const transport = nodemailer.createTransport({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      auth: { user: config.user, pass: config.pass },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 30_000,
    });
    try {
      const result = await transport.sendMail({
        from: config.user,
        ...email,
        ...(inlineImages?.length
          ? {
              attachments: inlineImages.map(({ filename, content, contentId }) => ({
                filename,
                content,
                cid: contentId,
              })),
            }
          : {}),
      });
      if (result.accepted.length !== 1 || result.rejected.length) {
        throw new HttpError(502, "EMAIL_PROVIDER_ERROR", "Gmail rejected the email.");
      }
    } catch (error) {
      if (error instanceof HttpError) throw error;
      const code =
        error && typeof error === "object" && "code" in error ? error.code : null;
      if (code === "EAUTH" || code === "EENVELOPE" || code === "EMESSAGE") {
        throw new HttpError(502, "EMAIL_PROVIDER_ERROR", "Gmail rejected the email.");
      }
      throw new HttpError(
        502,
        "EMAIL_DELIVERY_UNKNOWN",
        "Gmail delivery could not be confirmed. Check the sent folder before retrying.",
      );
    } finally {
      transport.close();
    }
    return;
  }
  const { apiKey, from } = config;
  let response: Response;
  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        authorization: `Bearer ${apiKey}`,
        "content-type": "application/json",
        ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
      },
      body: JSON.stringify({
        from,
        ...email,
        ...(inlineImages?.length
          ? {
              attachments: inlineImages.map(({ filename, content, contentId }) => ({
                filename,
                content: content.toString("base64"),
                content_id: contentId,
              })),
            }
          : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new HttpError(502, "EMAIL_PROVIDER_UNAVAILABLE", "Email delivery failed.");
  }
  if (!response.ok) {
    throw new HttpError(502, "EMAIL_PROVIDER_ERROR", "Email delivery failed.");
  }
}
