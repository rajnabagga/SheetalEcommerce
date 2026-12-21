import { BannerStatus } from "@prisma/client";
import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { HttpError } from "../../lib/http-error.js";
import { routeId } from "../../lib/ids.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";
import {
  diaryDestinationSchema,
  diaryImageSchema,
  INSTAGRAM_DIARIES_PLACEMENT,
} from "./instagram-diaries.js";

export const instagramDiariesRouter = Router();

const select = { id: true, name: true, imageUrl: true, destinationUrl: true } as const;

instagramDiariesRouter.get(
  "/",
  asyncHandler(async (_request, response) => {
    const data = await prisma.banner.findMany({
      where: { placement: INSTAGRAM_DIARIES_PLACEMENT, status: BannerStatus.ACTIVE },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      select,
    });
    response.json({ data });
  }),
);

instagramDiariesRouter.post(
  "/",
  authenticate,
  requirePermission("banners.write"),
  asyncHandler(async (request, response) => {
    const input = diaryImageSchema.parse(request.body);
    const image = await prisma.banner.create({
      data: {
        ...input,
        altText: input.name,
        placement: INSTAGRAM_DIARIES_PLACEMENT,
        status: BannerStatus.ACTIVE,
      },
      select,
    });
    response.status(201).json({ data: image });
  }),
);

instagramDiariesRouter.patch(
  "/:id",
  authenticate,
  requirePermission("banners.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const input = z
      .object({
        name: z.string().trim().min(1).max(160),
        destinationUrl: diaryDestinationSchema,
      })
      .parse(request.body);
    const image = await prisma.$transaction(async (transaction) => {
      const updated = await transaction.banner.updateMany({
        where: { id, placement: INSTAGRAM_DIARIES_PLACEMENT },
        data: { ...input, altText: input.name },
      });
      if (!updated.count) {
        throw new HttpError(
          404,
          "IMAGE_NOT_FOUND",
          "Instagram Diaries image was not found.",
        );
      }
      return transaction.banner.findUniqueOrThrow({ where: { id }, select });
    });
    response.json({ data: image });
  }),
);

instagramDiariesRouter.delete(
  "/:id",
  authenticate,
  requirePermission("banners.write"),
  asyncHandler(async (request, response) => {
    const result = await prisma.banner.deleteMany({
      where: { id: routeId(request), placement: INSTAGRAM_DIARIES_PLACEMENT },
    });
    if (!result.count) {
      throw new HttpError(
        404,
        "IMAGE_NOT_FOUND",
        "Instagram Diaries image was not found.",
      );
    }
    response.status(204).end();
  }),
);
