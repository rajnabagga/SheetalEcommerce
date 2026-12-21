import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";
import { globalGstRate, gstSettingKey, gstSettingsSchema } from "../checkout/gst.js";
import { chargesSettingKey, chargesSettings, chargesSettingsWriteSchema } from "../checkout/charges.js";
import { abandonmentSettingKey, abandonmentSettings, abandonmentSettingsSchema } from "../cart/abandonment-settings.js";
import { getGlobalLowStockThreshold, lowStockSettingKey, lowStockSettingsSchema } from "../inventory/low-stock.js";

export const settingsRouter = Router();

settingsRouter.get(
  "/inventory/low-stock",
  authenticate,
  requirePermission("settings.read"),
  asyncHandler(async (_request, response) => {
    response.json({ data: { threshold: await getGlobalLowStockThreshold() } });
  }),
);

settingsRouter.put(
  "/inventory/low-stock",
  authenticate,
  requirePermission("settings.write"),
  asyncHandler(async (request, response) => {
    const input = lowStockSettingsSchema.parse(request.body);
    await prisma.storeSetting.upsert({
      where: { key: lowStockSettingKey },
      create: { key: lowStockSettingKey, value: input, isPublic: false },
      update: { value: input, isPublic: false },
    });
    response.json({ data: input });
  }),
);

settingsRouter.get(
  "/cart/abandonment",
  authenticate,
  requirePermission("settings.read"),
  asyncHandler(async (_request, response) => {
    const [setting, deliveries] = await Promise.all([
      prisma.storeSetting.findUnique({ where: { key: abandonmentSettingKey } }),
      prisma.abandonedCartDelivery.groupBy({ by: ["status"], _count: { _all: true } }),
    ]);
    response.json({
      data: {
        ...abandonmentSettings(setting?.value),
        deliveries: Object.fromEntries(deliveries.map((item) => [item.status, item._count._all])),
      },
    });
  }),
);

settingsRouter.put(
  "/cart/abandonment",
  authenticate,
  requirePermission("settings.write"),
  asyncHandler(async (request, response) => {
    const input = abandonmentSettingsSchema.parse(request.body);
    await prisma.storeSetting.upsert({
      where: { key: abandonmentSettingKey },
      create: { key: abandonmentSettingKey, value: input, isPublic: false },
      update: { value: input, isPublic: false },
    });
    response.json({ data: input });
  }),
);

settingsRouter.get(
  "/checkout/charges/public",
  asyncHandler(async (_request, response) => {
    const setting = await prisma.storeSetting.findUnique({ where: { key: chargesSettingKey } });
    const { platformFee, shippingFee, codFee, freeShippingAbove } = chargesSettings(setting?.value);
    response.json({ data: { platformFee, shippingFee, codFee, freeShippingAbove } });
  }),
);

settingsRouter.get(
  "/checkout/charges",
  authenticate,
  requirePermission("settings.read"),
  asyncHandler(async (_request, response) => {
    const setting = await prisma.storeSetting.findUnique({ where: { key: chargesSettingKey } });
    response.json({ data: chargesSettings(setting?.value) });
  }),
);

settingsRouter.put(
  "/checkout/charges",
  authenticate,
  requirePermission("settings.write"),
  asyncHandler(async (request, response) => {
    const input = chargesSettingsWriteSchema.parse(request.body);
    await prisma.storeSetting.upsert({
      where: { key: chargesSettingKey },
      create: { key: chargesSettingKey, value: input, isPublic: false },
      update: { value: input, isPublic: false },
    });
    response.json({ data: input });
  }),
);

settingsRouter.get(
  "/tax/gst",
  authenticate,
  requirePermission("settings.read"),
  asyncHandler(async (_request, response) => {
    const setting = await prisma.storeSetting.findUnique({
      where: { key: gstSettingKey },
    });
    response.json({ data: { rate: globalGstRate(setting?.value).toNumber() } });
  }),
);

settingsRouter.put(
  "/tax/gst",
  authenticate,
  requirePermission("settings.write"),
  asyncHandler(async (request, response) => {
    const input = gstSettingsSchema.parse(request.body);
    await prisma.storeSetting.upsert({
      where: { key: gstSettingKey },
      create: { key: gstSettingKey, value: input, isPublic: false },
      update: { value: input, isPublic: false },
    });
    response.json({ data: input });
  }),
);

settingsRouter.get(
  "/public",
  asyncHandler(async (_request, response) => {
    const settings = await prisma.storeSetting.findMany({
      where: { isPublic: true },
      orderBy: { key: "asc" },
      select: { key: true, value: true, updatedAt: true },
    });
    response.json({
      data: Object.fromEntries(settings.map(({ key, value }) => [key, value])),
    });
  }),
);

settingsRouter.get(
  "/",
  authenticate,
  requirePermission("settings.read"),
  asyncHandler(async (_request, response) => {
    const settings = await prisma.storeSetting.findMany({ orderBy: { key: "asc" } });
    response.json({ data: settings });
  }),
);

settingsRouter.put(
  "/:key",
  authenticate,
  requirePermission("settings.write"),
  asyncHandler(async (request, response) => {
    const key = z
      .string()
      .trim()
      .min(1)
      .max(120)
      .regex(/^[a-z][a-z0-9._-]*$/)
      .parse(request.params.key);
    if (key === gstSettingKey) {
      throw new HttpError(
        400,
        "USE_GST_SETTINGS",
        "Update GST through the GST settings endpoint.",
      );
    }
    if (key === chargesSettingKey) {
      throw new HttpError(400, "USE_CHARGES_SETTINGS", "Update checkout charges through the checkout settings endpoint.");
    }
    if (key === abandonmentSettingKey) {
      throw new HttpError(400, "USE_CART_ABANDONMENT_SETTINGS", "Update cart reminders through their settings endpoint.");
    }
    if (key === lowStockSettingKey) {
      throw new HttpError(400, "USE_LOW_STOCK_SETTINGS", "Update the threshold through the inventory settings endpoint.");
    }
    const input = z
      .object({
        value: z.json(),
        isPublic: z.boolean().default(false),
      })
      .parse(request.body);
    if (Buffer.byteLength(JSON.stringify(input.value), "utf8") > 64_000) {
      throw new HttpError(
        413,
        "SETTING_TOO_LARGE",
        "Setting values must be under 64 KB.",
      );
    }
    const value =
      input.value === null ? Prisma.JsonNull : (input.value as Prisma.InputJsonValue);
    const setting = await prisma.storeSetting.upsert({
      where: { key },
      update: { value, isPublic: input.isPublic },
      create: { key, value, isPublic: input.isPublic },
    });
    response.json({ data: setting });
  }),
);

settingsRouter.delete(
  "/:key",
  authenticate,
  requirePermission("settings.write"),
  asyncHandler(async (request, response) => {
    const key = z.string().trim().min(1).max(120).parse(request.params.key);
    await prisma.storeSetting.delete({ where: { key } });
    response.status(204).end();
  }),
);
