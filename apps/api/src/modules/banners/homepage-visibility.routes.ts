import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";
import {
  HOMEPAGE_VISIBILITY_PREFIX,
  homepageSectionKeySchema,
  homepageVisibilitySchema,
  homepageVisibilityUpdateSchema,
} from "./homepage-visibility.js";

export const homepageVisibilityRouter = Router();

homepageVisibilityRouter.get(
  "/",
  asyncHandler(async (_request, response) => {
    const keys = homepageSectionKeySchema.options;
    const settings = await prisma.storeSetting.findMany({
      where: { key: { in: keys.map((key) => `${HOMEPAGE_VISIBILITY_PREFIX}${key}`) } },
      select: { key: true, value: true },
    });
    const stored = new Map(settings.map((setting) => [setting.key, setting.value]));
    const values = Object.fromEntries(
      keys.map((key) => {
        const settingKey = `${HOMEPAGE_VISIBILITY_PREFIX}${key}`;
        return [key, stored.has(settingKey) ? z.boolean().parse(stored.get(settingKey)) : true];
      }),
    );
    response.json({ data: homepageVisibilitySchema.parse(values) });
  }),
);

homepageVisibilityRouter.patch(
  "/:section",
  authenticate,
  requirePermission("banners.write"),
  asyncHandler(async (request, response) => {
    const section = homepageSectionKeySchema.parse(request.params.section);
    const { enabled } = homepageVisibilityUpdateSchema.parse(request.body);
    const key = `${HOMEPAGE_VISIBILITY_PREFIX}${section}`;
    await prisma.storeSetting.upsert({
      where: { key },
      create: { key, value: enabled, isPublic: false },
      update: { value: enabled, isPublic: false },
    });
    response.json({ data: { section, enabled } });
  }),
);
