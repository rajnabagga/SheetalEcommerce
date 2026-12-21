import { Router } from "express";
import { asyncHandler } from "../../lib/async-handler.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";
import {
  defaultTopInfoBanner,
  TOP_INFO_BANNER_SETTING_KEY,
  topInfoBannerPatchSchema,
  topInfoBannerSchema,
} from "./top-info-banner.js";

export const topInfoBannerRouter = Router();

async function updateTopInfoBanner(
  input: Partial<typeof defaultTopInfoBanner>,
  replace = false,
) {
  return prisma.$transaction(async (transaction) => {
    await transaction.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${TOP_INFO_BANNER_SETTING_KEY}))`;
    const setting = replace
      ? null
      : await transaction.storeSetting.findUnique({
          where: { key: TOP_INFO_BANNER_SETTING_KEY },
        });
    const current = setting ? topInfoBannerSchema.parse(setting.value) : defaultTopInfoBanner;
    const value = topInfoBannerSchema.parse({ ...current, ...input });
    await transaction.storeSetting.upsert({
      where: { key: TOP_INFO_BANNER_SETTING_KEY },
      create: { key: TOP_INFO_BANNER_SETTING_KEY, value, isPublic: false },
      update: { value, isPublic: false },
    });
    return value;
  });
}

topInfoBannerRouter.get(
  "/",
  asyncHandler(async (_request, response) => {
    const setting = await prisma.storeSetting.findUnique({
      where: { key: TOP_INFO_BANNER_SETTING_KEY },
    });
    response.json({
      data: setting ? topInfoBannerSchema.parse(setting.value) : defaultTopInfoBanner,
    });
  }),
);

topInfoBannerRouter.put(
  "/",
  authenticate,
  requirePermission("banners.write"),
  asyncHandler(async (request, response) => {
    const value = await updateTopInfoBanner(topInfoBannerSchema.parse(request.body), true);
    response.json({ data: value });
  }),
);

topInfoBannerRouter.patch(
  "/",
  authenticate,
  requirePermission("banners.write"),
  asyncHandler(async (request, response) => {
    const value = await updateTopInfoBanner(topInfoBannerPatchSchema.parse(request.body));
    response.json({ data: value });
  }),
);
