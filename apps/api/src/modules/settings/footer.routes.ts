import { Router } from "express";
import { asyncHandler } from "../../lib/async-handler.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";
import { defaultFooter, FOOTER_SETTING_KEY, footerSchema } from "./footer.js";

export const footerRouter = Router();

footerRouter.get(
  "/",
  asyncHandler(async (_request, response) => {
    const setting = await prisma.storeSetting.findUnique({
      where: { key: FOOTER_SETTING_KEY },
    });
    response.json({
      data: setting ? footerSchema.parse(setting.value) : defaultFooter,
    });
  }),
);

footerRouter.put(
  "/",
  authenticate,
  requirePermission("settings.write"),
  asyncHandler(async (request, response) => {
    const value = footerSchema.parse(request.body);
    await prisma.storeSetting.upsert({
      where: { key: FOOTER_SETTING_KEY },
      create: { key: FOOTER_SETTING_KEY, value, isPublic: false },
      update: { value, isPublic: false },
    });
    response.json({ data: value });
  }),
);
