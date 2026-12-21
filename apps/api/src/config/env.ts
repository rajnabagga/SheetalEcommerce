import { isIP } from "node:net";
import { z } from "zod";
import { HttpError } from "../lib/http-error.js";

function isProductionOrigin(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      url.origin === value &&
      url.hostname !== "localhost" &&
      !url.hostname.endsWith(".localhost") &&
      url.hostname !== "[::1]" &&
      url.hostname !== "0.0.0.0" &&
      !/^127\./.test(url.hostname);
  } catch {
    return false;
  }
}

export function trustedProxyCidrs(value = process.env.TRUST_PROXY_CIDRS): string[] | false {
  if (!value?.trim()) return false;
  const entries = value.split(",").map((entry) => entry.trim());
  for (const entry of entries) {
    const parts = entry.split("/");
    const version = isIP(parts[0]);
    const prefix = parts[1];
    if (
      parts.length > 2 || !version ||
      (prefix !== undefined &&
        (!/^\d+$/.test(prefix) || Number(prefix) < 1 || Number(prefix) > (version === 4 ? 32 : 128)))
    ) {
      throw new HttpError(500, "CONFIGURATION_ERROR", "TRUST_PROXY_CIDRS must contain specific trusted IP addresses or CIDR ranges.");
    }
  }
  return entries;
}

const runtimeEnvSchema = z
  .object({
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    DATABASE_URL: z.string().min(1),
    JWT_SECRET: z.string().min(32),
    STOREFRONT_URL: z.string().url().default("http://localhost:3000"),
    COOKIE_DOMAIN: z
      .string()
      .regex(/^\.[A-Za-z0-9.-]+$/)
      .optional(),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
    CORS_ORIGINS: z.string().default("http://localhost:3000,http://localhost:3001"),
    RAZORPAY_KEY_ID: z.string().optional(),
    RAZORPAY_KEY_SECRET: z.string().optional(),
    RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
    SHIPROCKET_EMAIL: z.string().email().optional(),
    SHIPROCKET_PASSWORD: z.string().optional(),
    SHIPROCKET_WEBHOOK_TOKEN: z.string().min(16).optional(),
    SHIPROCKET_PICKUP_LOCATION: z.string().trim().min(1).optional(),
    SHIPROCKET_RETURN_WAREHOUSE_NAME: z.string().trim().min(1).optional(),
    SHIPROCKET_RETURN_WAREHOUSE_ID: z.string().trim().min(1).optional(),
    SHIPROCKET_RETURN_WAREHOUSE_EMAIL: z.string().email().optional(),
    SHIPROCKET_RETURN_WAREHOUSE_PHONE: z.string().trim().min(1).optional(),
    SHIPROCKET_RETURN_WAREHOUSE_ADDRESS: z.string().trim().min(1).optional(),
    SHIPROCKET_RETURN_WAREHOUSE_ADDRESS_2: z.string().optional(),
    SHIPROCKET_RETURN_WAREHOUSE_CITY: z.string().trim().min(1).optional(),
    SHIPROCKET_RETURN_WAREHOUSE_STATE: z.string().trim().min(1).optional(),
    SHIPROCKET_RETURN_WAREHOUSE_PINCODE: z
      .string()
      .regex(/^\d{6}$/)
      .optional(),
    SHIPROCKET_RETURN_WAREHOUSE_COUNTRY: z.string().trim().min(1).default("India"),
    RESEND_API_KEY: z.string().optional(),
    EMAIL_FROM: z.string().optional(),
    EMAIL_PROVIDER: z.enum(["resend", "gmail"]).default("resend"),
    GMAIL_USER: z.string().optional(),
    GMAIL_APP_PASSWORD: z.string().optional(),
    APPOINTMENTS_ADMIN_EMAIL: z.string().email().optional(),
  })
  .superRefine((config, context) => {
    if (Boolean(config.SHIPROCKET_EMAIL) !== Boolean(config.SHIPROCKET_PASSWORD)) {
      context.addIssue({
        code: "custom",
        path: ["SHIPROCKET_PASSWORD"],
        message:
          "SHIPROCKET_EMAIL and SHIPROCKET_PASSWORD must be configured together.",
      });
    }
    if (config.SHIPROCKET_EMAIL && config.SHIPROCKET_WEBHOOK_TOKEN === undefined) {
      context.addIssue({
        code: "custom",
        path: ["SHIPROCKET_WEBHOOK_TOKEN"],
        message:
          "Configure SHIPROCKET_WEBHOOK_TOKEN whenever Shiprocket credentials are configured.",
      });
    }
    const returnWarehouseFields = [
      config.SHIPROCKET_RETURN_WAREHOUSE_NAME,
      config.SHIPROCKET_RETURN_WAREHOUSE_ID,
      config.SHIPROCKET_RETURN_WAREHOUSE_EMAIL,
      config.SHIPROCKET_RETURN_WAREHOUSE_PHONE,
      config.SHIPROCKET_RETURN_WAREHOUSE_ADDRESS,
      config.SHIPROCKET_RETURN_WAREHOUSE_CITY,
      config.SHIPROCKET_RETURN_WAREHOUSE_STATE,
      config.SHIPROCKET_RETURN_WAREHOUSE_PINCODE,
    ];
    if (
      returnWarehouseFields.some(Boolean) &&
      returnWarehouseFields.some((value) => !value)
    ) {
      context.addIssue({
        code: "custom",
        path: ["SHIPROCKET_RETURN_WAREHOUSE_NAME"],
        message:
          "All required Shiprocket return warehouse fields must be configured together.",
      });
    }
    if (config.SHIPROCKET_EMAIL && !config.SHIPROCKET_PICKUP_LOCATION) {
      context.addIssue({
        code: "custom",
        path: ["SHIPROCKET_PICKUP_LOCATION"],
        message:
          "SHIPROCKET_PICKUP_LOCATION is required when Shiprocket credentials are configured.",
      });
    }
    if (Boolean(config.RAZORPAY_KEY_ID) !== Boolean(config.RAZORPAY_KEY_SECRET)) {
      context.addIssue({
        code: "custom",
        path: ["RAZORPAY_KEY_SECRET"],
        message: "RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must be configured together.",
      });
    }
    if (Boolean(config.RAZORPAY_KEY_ID) !== Boolean(config.RAZORPAY_WEBHOOK_SECRET)) {
      context.addIssue({
        code: "custom",
        path: ["RAZORPAY_WEBHOOK_SECRET"],
        message:
          "Configure RAZORPAY_WEBHOOK_SECRET whenever Razorpay keys are configured.",
      });
    }
    if (
      process.env.NODE_ENV !== "production" &&
      config.RAZORPAY_KEY_ID &&
      !config.RAZORPAY_KEY_ID.startsWith("rzp_test_")
    ) {
      context.addIssue({
        code: "custom",
        path: ["RAZORPAY_KEY_ID"],
        message: "Use a Razorpay Test Mode key outside production.",
      });
    }
    if (
      config.EMAIL_PROVIDER === "resend" &&
      (Boolean(config.RESEND_API_KEY) !== Boolean(config.EMAIL_FROM) ||
        Boolean(config.EMAIL_FROM && !z.email().safeParse(config.EMAIL_FROM).success))
    ) {
      context.addIssue({
        code: "custom",
        path: ["EMAIL_FROM"],
        message: "RESEND_API_KEY and EMAIL_FROM must be configured together.",
      });
    }
    if (
      config.EMAIL_PROVIDER === "gmail" &&
      (!z.email().safeParse(config.GMAIL_USER?.trim()).success ||
        !config.GMAIL_APP_PASSWORD?.trim())
    ) {
      context.addIssue({
        code: "custom",
        path: ["GMAIL_USER"],
        message:
          "GMAIL_USER and GMAIL_APP_PASSWORD are required for Gmail email delivery.",
      });
    }
    if (process.env.NODE_ENV === "production") {
      const storefrontOrigin = config.STOREFRONT_URL.replace(/\/$/, "");
      const corsOrigins = config.CORS_ORIGINS.split(",").map((origin) => origin.trim());
      if (!isProductionOrigin(storefrontOrigin)) {
        context.addIssue({
          code: "custom",
          path: ["STOREFRONT_URL"],
          message: "Production storefront URL must be a non-loopback HTTPS origin.",
        });
      }
      if (
        corsOrigins.some((origin) => !isProductionOrigin(origin)) ||
        !corsOrigins.includes(storefrontOrigin)
      ) {
        context.addIssue({
          code: "custom",
          path: ["CORS_ORIGINS"],
          message: "Production CORS origins must be explicit non-loopback HTTPS origins and include the storefront.",
        });
      }
      if (
        config.EMAIL_PROVIDER === "resend" &&
        (!config.RESEND_API_KEY || !config.EMAIL_FROM)
      ) {
        context.addIssue({
          code: "custom",
          path: ["RESEND_API_KEY"],
          message: "Production authentication email delivery must be configured.",
        });
      }
    }
  });

export type RuntimeConfig = z.output<typeof runtimeEnvSchema> & {
  corsOrigins: string[];
};

export function loadRuntimeConfig(): RuntimeConfig {
  trustedProxyCidrs();
  const result = runtimeEnvSchema.safeParse(process.env);
  if (!result.success) {
    throw new HttpError(
      500,
      "CONFIGURATION_ERROR",
      "API environment configuration is invalid.",
      result.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    );
  }

  return {
    ...result.data,
    corsOrigins: result.data.CORS_ORIGINS.split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
  };
}

export function getJwtSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new HttpError(
      503,
      "AUTH_NOT_CONFIGURED",
      "Authentication is unavailable until a JWT_SECRET of at least 32 characters is configured.",
    );
  }
  return new TextEncoder().encode(secret);
}
