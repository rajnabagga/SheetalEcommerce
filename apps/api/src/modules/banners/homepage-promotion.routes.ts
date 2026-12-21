import { BannerStatus } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { HttpError } from "../../lib/http-error.js";
import { routeId } from "../../lib/ids.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";
import {
  defaultPromotionText,
  PROMOTION_SETTING_KEY,
  promotionImageSchema,
  promotionPlacements,
  promotionTextSchema,
} from "./homepage-promotion.js";

export const homepagePromotionRouter = Router();

homepagePromotionRouter.get(
  "/",
  asyncHandler(async (_request, response) => {
    const [setting, images] = await Promise.all([
      prisma.storeSetting.findUnique({ where: { key: PROMOTION_SETTING_KEY } }),
      prisma.banner.findMany({
        where: {
          placement: { in: Object.values(promotionPlacements) },
          status: BannerStatus.ACTIVE,
        },
        orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
        select: { id: true, name: true, imageUrl: true, placement: true },
      }),
    ]);
    response.json({
      data: {
        text: setting ? promotionTextSchema.parse(setting.value) : defaultPromotionText,
        left: images.filter((image) => image.placement === promotionPlacements.left),
        right: images.filter((image) => image.placement === promotionPlacements.right),
      },
    });
  }),
);

homepagePromotionRouter.put(
  "/text",
  authenticate,
  requirePermission("banners.write"),
  asyncHandler(async (request, response) => {
    const value = promotionTextSchema.parse(request.body);
    await prisma.storeSetting.upsert({
      where: { key: PROMOTION_SETTING_KEY },
      create: { key: PROMOTION_SETTING_KEY, value, isPublic: false },
      update: { value, isPublic: false },
    });
    response.json({ data: value });
  }),
);

homepagePromotionRouter.post(
  "/images/:side",
  authenticate,
  requirePermission("banners.write"),
  asyncHandler(async (request, response) => {
    const side = z.enum(["left", "right"]).parse(request.params.side);
    const input = promotionImageSchema.parse(request.body);
    const image = await prisma.banner.create({
      data: {
        ...input,
        altText: input.name,
        placement: promotionPlacements[side],
        status: BannerStatus.ACTIVE,
      },
      select: { id: true, name: true, imageUrl: true, placement: true },
    });
    response.status(201).json({ data: image });
  }),
);

homepagePromotionRouter.delete(
  "/images/:id",
  authenticate,
  requirePermission("banners.write"),
  asyncHandler(async (request, response) => {
    const result = await prisma.banner.deleteMany({
      where: {
        id: routeId(request),
        placement: { in: Object.values(promotionPlacements) },
      },
    });
    if (!result.count) {
      throw new HttpError(404, "IMAGE_NOT_FOUND", "Promotion image was not found.");
    }
    response.status(204).end();
  }),
);
