import { Router } from "express";
import { Prisma, ReviewStatus } from "@prisma/client";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { routeId } from "../../lib/ids.js";
import { HttpError } from "../../lib/http-error.js";
import { parsePagination } from "../../lib/pagination.js";
import { sendPage } from "../../lib/pagination-response.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";

export const reviewsRouter = Router();

const reviewContent = z.object({
  rating: z.number().int().min(1).max(5),
  title: z.string().trim().max(180).optional(),
  body: z.string().trim().min(1).max(4000).optional(),
});

function requireReviewText(value: { title?: string; body?: string }) {
  return Boolean(value.title || value.body);
}

reviewsRouter.get(
  "/eligibility",
  authenticate,
  asyncHandler(async (request, response) => {
    const { productId } = z.object({ productId: z.string().uuid() }).parse(request.query);
    const userId = request.auth!.userId;
    const existing = await prisma.review.findUnique({
      where: { userId_productId: { userId, productId } },
      select: { status: true, deletedAt: true },
    });
    response.setHeader("Cache-Control", "no-store");
    if (existing) {
      response.json({
        data: {
          kind: "already_reviewed",
          status: existing.deletedAt ? null : existing.status,
        },
      });
      return;
    }
    const item = await prisma.orderItem.findFirst({
      where: {
        productId,
        cancelledAt: null,
        order: { userId, status: "DELIVERED" },
      },
      select: { id: true },
      orderBy: { createdAt: "desc" },
    });
    response.json({
      data: item
        ? { kind: "eligible", orderItemId: item.id }
        : { kind: "purchase_required" },
    });
  }),
);

reviewsRouter.get(
  "/",
  asyncHandler(async (request, response) => {
    const pagination = parsePagination(request.query);
    const query = z
      .object({
        productId: z.string().uuid(),
        rating: z.coerce.number().int().min(1).max(5).optional(),
      })
      .parse(request.query);
    const where = {
      productId: query.productId,
      status: ReviewStatus.PUBLISHED,
      deletedAt: null,
      ...(query.rating ? { rating: query.rating } : {}),
    };
    const [data, total] = await prisma.$transaction([
      prisma.review.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          rating: true,
          title: true,
          body: true,
          createdAt: true,
          user: { select: { firstName: true } },
        },
      }),
      prisma.review.count({ where }),
    ]);
    sendPage(response, data, total, pagination);
  }),
);

reviewsRouter.post(
  "/",
  authenticate,
  asyncHandler(async (request, response) => {
    const input = reviewContent
      .extend({
        productId: z.string().uuid(),
        orderItemId: z.string().uuid(),
      })
      .refine(requireReviewText, {
        message: "A review title or body is required.",
      })
      .parse(request.body);
    const orderItem = await prisma.orderItem.findFirst({
      where: {
        id: input.orderItemId,
        productId: input.productId,
        cancelledAt: null,
        order: { userId: request.auth!.userId, status: "DELIVERED" },
      },
      select: { id: true },
    });
    if (!orderItem) {
      throw new HttpError(
        403,
        "PURCHASE_REQUIRED",
        "Only delivered purchases can be reviewed.",
      );
    }
    let review;
    try {
      review = await prisma.review.create({
        data: {
          productId: input.productId,
          orderItemId: input.orderItemId,
          userId: request.auth!.userId,
          rating: input.rating,
          title: input.title,
          body: input.body,
          status: ReviewStatus.PENDING,
        },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new HttpError(409, "REVIEW_ALREADY_SUBMITTED", "You have already reviewed this product.");
      }
      throw error;
    }
    response.status(201).json({ data: review });
  }),
);

reviewsRouter.get(
  "/moderation",
  authenticate,
  requirePermission("reviews.read"),
  asyncHandler(async (request, response) => {
    const pagination = parsePagination(request.query);
    const status = z.nativeEnum(ReviewStatus).optional().parse(request.query.status);
    const where = { deletedAt: null, ...(status ? { status } : {}) };
    const [data, total] = await prisma.$transaction([
      prisma.review.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { createdAt: "desc" },
        include: {
          product: true,
          user: { select: { id: true, email: true, firstName: true } },
        },
      }),
      prisma.review.count({ where }),
    ]);
    sendPage(response, data, total, pagination);
  }),
);

reviewsRouter.get(
  "/moderation/eligible-purchases",
  authenticate,
  requirePermission("reviews.write"),
  asyncHandler(async (request, response) => {
    const { orderNumber } = z.object({ orderNumber: z.string().trim().min(1).max(40) }).parse(request.query);
    const items = await prisma.orderItem.findMany({
      where: {
        productId: { not: null },
        cancelledAt: null,
        order: { orderNumber, status: "DELIVERED", userId: { not: null } },
      },
      select: {
        id: true,
        productId: true,
        productNameSnapshot: true,
        order: { select: { orderNumber: true, user: { select: { id: true, firstName: true, email: true } } } },
      },
      orderBy: { createdAt: "asc" },
    });
    response.setHeader("Cache-Control", "no-store");
    response.json({ data: items.filter((item) => item.productId && item.order.user) });
  }),
);

reviewsRouter.post(
  "/moderation",
  authenticate,
  requirePermission("reviews.write"),
  asyncHandler(async (request, response) => {
    const input = reviewContent.extend({ orderItemId: z.string().uuid() })
      .refine(requireReviewText, { message: "A review title or body is required." })
      .parse(request.body);
    try {
      const review = await prisma.$transaction(async (transaction) => {
        const item = await transaction.orderItem.findFirst({
          where: {
            id: input.orderItemId,
            productId: { not: null },
            cancelledAt: null,
            order: { status: "DELIVERED", userId: { not: null } },
          },
          select: { id: true, productId: true, order: { select: { userId: true } } },
        });
        if (!item?.productId || !item.order.userId) {
          throw new HttpError(403, "PURCHASE_REQUIRED", "A delivered purchase linked to a customer is required.");
        }
        const created = await transaction.review.create({
          data: {
            productId: item.productId,
            userId: item.order.userId,
            orderItemId: item.id,
            rating: input.rating,
            title: input.title || null,
            body: input.body || null,
            status: ReviewStatus.PENDING,
          },
        });
        await transaction.auditLog.create({
          data: {
            actorUserId: request.auth!.userId,
            action: "review.admin_create",
            entityType: "Review",
            entityId: created.id,
            requestId: request.header("x-request-id"),
            after: { rating: created.rating, title: created.title, body: created.body, userId: item.order.userId, orderItemId: item.id },
          },
        });
        return created;
      }, { isolationLevel: "Serializable" });
      response.status(201).json({ data: review });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new HttpError(409, "REVIEW_ALREADY_SUBMITTED", "This customer has already reviewed this product.");
      }
      throw error;
    }
  }),
);

reviewsRouter.patch(
  "/:id/content",
  authenticate,
  requirePermission("reviews.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const input = reviewContent.refine(requireReviewText, { message: "A review title or body is required." }).parse(request.body);
    const review = await prisma.$transaction(async (transaction) => {
      const previous = await transaction.review.findFirst({
        where: { id, status: ReviewStatus.PENDING, deletedAt: null },
        select: { rating: true, title: true, body: true },
      });
      if (!previous) throw new HttpError(409, "REVIEW_NOT_PENDING", "Only pending reviews can be edited.");
      const data = { rating: input.rating, title: input.title || null, body: input.body || null };
      const changed = await transaction.review.updateMany({
        where: { id, status: ReviewStatus.PENDING, deletedAt: null },
        data,
      });
      if (!changed.count) throw new HttpError(409, "REVIEW_NOT_PENDING", "Only pending reviews can be edited.");
      await transaction.auditLog.create({
        data: {
          actorUserId: request.auth!.userId,
          action: "review.admin_edit",
          entityType: "Review",
          entityId: id,
          requestId: request.header("x-request-id"),
          before: previous,
          after: data,
        },
      });
      return data;
    }, { isolationLevel: "Serializable" });
    response.json({ data: review });
  }),
);

reviewsRouter.patch(
  "/:id/moderation",
  authenticate,
  requirePermission("reviews.write"),
  asyncHandler(async (request, response) => {
    const input = z
      .object({ status: z.enum(["PUBLISHED", "REJECTED"]) })
      .parse(request.body);
    const review = await prisma.review.update({
      where: { id: routeId(request), deletedAt: null },
      data: { status: input.status },
    });
    response.json({ data: review });
  }),
);
