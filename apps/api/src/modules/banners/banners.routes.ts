import { Router } from "express";
import { BannerStatus, Prisma, ProductStatus } from "@prisma/client";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { routeId } from "../../lib/ids.js";
import { HttpError } from "../../lib/http-error.js";
import { parsePagination } from "../../lib/pagination.js";
import { sendPage } from "../../lib/pagination-response.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";

import { HERO_PLACEMENT, assertHeroCapacity } from "./banner-limit.js";
import { promotionPlacements } from "./homepage-promotion.js";
import {
  diaryDestinationSchema,
  INSTAGRAM_DIARIES_PLACEMENT,
} from "./instagram-diaries.js";
import {
  assertBannerDates,
  bannerImageSchema,
  validateHeroUpload,
} from "./hero-banner.js";

export const bannersRouter = Router();

const bannerFields = z.object({
  name: z.string().trim().min(1).max(160),
  placement: z.string().trim().min(1).max(80),
  imageUrl: z.string().url(),
  mobileImageUrl: z.string().url().nullable().optional(),
  cloudinaryPublicId: z.string().max(255).nullable().optional(),
  altText: z.string().max(500).nullable().optional(),
  destinationUrl: diaryDestinationSchema.nullable().optional(),
  status: z.nativeEnum(BannerStatus),
  sortOrder: z.number().int().min(0),
  startsAt: z.coerce.date().nullable().optional(),
  endsAt: z.coerce.date().nullable().optional(),
});

const createBannerSchema = bannerFields.extend({
  status: bannerFields.shape.status.default(BannerStatus.DRAFT),
  sortOrder: bannerFields.shape.sortOrder.default(0),
});

bannersRouter.get(
  "/",
  asyncHandler(async (request, response) => {
    const pagination = parsePagination(request.query);
    const placement = z
      .string()
      .trim()
      .max(80)
      .optional()
      .parse(request.query.placement);
    const now = new Date();
    const where = {
      status: BannerStatus.ACTIVE,
      AND: [
        { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
        { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
      ],
      ...(placement ? { placement } : {}),
    };
    const [data, total] = await prisma.$transaction([
      prisma.banner.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
      }),
      prisma.banner.count({ where }),
    ]);
    sendPage(response, data, total, pagination);
  }),
);

bannersRouter.get(
  "/manage",
  authenticate,
  requirePermission("banners.read"),
  asyncHandler(async (request, response) => {
    const pagination = parsePagination(request.query);
    const status = z.nativeEnum(BannerStatus).optional().parse(request.query.status);
    const where = {
      ...(status ? { status } : {}),
      placement: {
        notIn: [...Object.values(promotionPlacements), INSTAGRAM_DIARIES_PLACEMENT],
      },
    };
    const [data, total] = await prisma.$transaction([
      prisma.banner.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
      }),
      prisma.banner.count({ where }),
    ]);
    sendPage(response, data, total, pagination);
  }),
);

bannersRouter.get(
  "/redirect-options",
  authenticate,
  requirePermission("banners.read"),
  asyncHandler(async (request, response) => {
    const pagination = parsePagination(request.query);
    const { type, q } = z
      .object({
        type: z.enum(["category", "product", "page"]),
        q: z.string().trim().max(160).default(""),
      })
      .parse(request.query);
    const match = q ? { contains: q, mode: Prisma.QueryMode.insensitive } : undefined;

    if (type === "category") {
      const where: Prisma.CategoryWhereInput = {
        isActive: true,
        deletedAt: null,
        ...(match ? { OR: [{ name: match }, { slug: match }] } : {}),
      };
      const [rows, total] = await prisma.$transaction([
        prisma.category.findMany({
          where,
          select: { name: true, slug: true },
          orderBy: [{ name: "asc" }, { id: "asc" }],
          skip: pagination.skip,
          take: pagination.limit,
        }),
        prisma.category.count({ where }),
      ]);
      sendPage(
        response,
        rows.map(({ name, slug }) => ({ label: name, slug })),
        total,
        pagination,
      );
      return;
    }
    if (type === "product") {
      const where: Prisma.ProductWhereInput = {
        status: ProductStatus.ACTIVE,
        deletedAt: null,
        ...(match ? { OR: [{ name: match }, { slug: match }] } : {}),
      };
      const [rows, total] = await prisma.$transaction([
        prisma.product.findMany({
          where,
          select: { name: true, slug: true },
          orderBy: [{ name: "asc" }, { id: "asc" }],
          skip: pagination.skip,
          take: pagination.limit,
        }),
        prisma.product.count({ where }),
      ]);
      sendPage(
        response,
        rows.map(({ name, slug }) => ({ label: name, slug })),
        total,
        pagination,
      );
      return;
    }
    const where: Prisma.TextPageWhereInput = {
      isPublished: true,
      ...(match ? { OR: [{ title: match }, { slug: match }] } : {}),
    };
    const [rows, total] = await prisma.$transaction([
      prisma.textPage.findMany({
        where,
        select: { title: true, slug: true },
        orderBy: [{ title: "asc" }, { id: "asc" }],
        skip: pagination.skip,
        take: pagination.limit,
      }),
      prisma.textPage.count({ where }),
    ]);
    sendPage(
      response,
      rows.map(({ title, slug }) => ({ label: title, slug })),
      total,
      pagination,
    );
  }),
);

bannersRouter.post(
  "/",
  authenticate,
  requirePermission("banners.write"),
  asyncHandler(async (request, response) => {
    const input = createBannerSchema.parse(request.body);
    assertBannerDates(input.startsAt, input.endsAt);
    if (input.placement === HERO_PLACEMENT) {
      if (!input.mobileImageUrl) {
        throw new HttpError(
          400,
          "MOBILE_IMAGE_REQUIRED",
          "A mobile image is required for a new hero banner.",
        );
      }
      bannerImageSchema.parse(input.imageUrl);
      bannerImageSchema.parse(input.mobileImageUrl);
      await Promise.all([
        validateHeroUpload(input.imageUrl, "Desktop image"),
        validateHeroUpload(input.mobileImageUrl, "Mobile image"),
      ]);
    }
    const banner = await prisma.$transaction(async (tx) => {
      if (input.placement === HERO_PLACEMENT) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${HERO_PLACEMENT}))`;
        assertHeroCapacity(
          await tx.banner.count({ where: { placement: HERO_PLACEMENT } }),
        );
      }
      return tx.banner.create({ data: input });
    });
    response.status(201).json({ data: banner });
  }),
);

bannersRouter.patch(
  "/:id",
  authenticate,
  requirePermission("banners.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const input = bannerFields.partial().parse(request.body);
    if (!Object.keys(input).length) {
      throw new HttpError(
        400,
        "EMPTY_UPDATE",
        "Provide at least one banner field to update.",
      );
    }
    const banner = await prisma.$transaction(async (tx) => {
      if (input.placement === HERO_PLACEMENT) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${HERO_PLACEMENT}))`;
      }
      await tx.$queryRaw`SELECT id FROM banners WHERE id = ${id}::uuid FOR UPDATE`;
      const existing = await tx.banner.findUnique({ where: { id } });
      if (!existing) {
        throw new HttpError(404, "BANNER_NOT_FOUND", "Banner not found.");
      }
      const placement = input.placement ?? existing.placement;
      assertBannerDates(
        input.startsAt === undefined ? existing.startsAt : input.startsAt,
        input.endsAt === undefined ? existing.endsAt : input.endsAt,
      );
      if (placement === HERO_PLACEMENT) {
        if (
          existing.placement !== HERO_PLACEMENT &&
          !input.mobileImageUrl &&
          !existing.mobileImageUrl
        ) {
          throw new HttpError(
            400,
            "MOBILE_IMAGE_REQUIRED",
            "A mobile image is required for a hero banner.",
          );
        }
        if (input.mobileImageUrl === null && existing.mobileImageUrl) {
          throw new HttpError(
            400,
            "MOBILE_IMAGE_REQUIRED",
            "A mobile image is required for a hero banner.",
          );
        }
        if (input.imageUrl) bannerImageSchema.parse(input.imageUrl);
        if (input.mobileImageUrl) bannerImageSchema.parse(input.mobileImageUrl);
        await Promise.all([
          input.imageUrl
            ? validateHeroUpload(input.imageUrl, "Desktop image")
            : undefined,
          input.mobileImageUrl
            ? validateHeroUpload(input.mobileImageUrl, "Mobile image")
            : undefined,
        ]);
        if (
          input.placement === HERO_PLACEMENT &&
          existing.placement !== HERO_PLACEMENT
        ) {
          assertHeroCapacity(
            await tx.banner.count({ where: { placement: HERO_PLACEMENT } }),
          );
        }
      }
      return tx.banner.update({ where: { id }, data: input });
    });
    response.json({ data: banner });
  }),
);

bannersRouter.delete(
  "/:id",
  authenticate,
  requirePermission("banners.write"),
  asyncHandler(async (request, response) => {
    await prisma.banner.delete({ where: { id: routeId(request) } });
    response.status(204).end();
  }),
);
