import { Router } from "express";
import { Prisma, ReturnStatus } from "@prisma/client";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { routeId } from "../../lib/ids.js";
import { HttpError } from "../../lib/http-error.js";
import { parsePagination } from "../../lib/pagination.js";
import { sendPage } from "../../lib/pagination-response.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";

export const returnsRouter = Router();

returnsRouter.get(
  "/",
  authenticate,
  asyncHandler(async (request, response) => {
    const pagination = parsePagination(request.query);
    const query = z.object({
      status: z.nativeEnum(ReturnStatus).optional(),
      q: z.string().trim().max(120).optional(),
    }).parse(request.query);
    const isAdmin = request.auth!.permissions.includes("orders.read");
    const where: Prisma.ReturnRequestWhereInput = {
      ...(isAdmin ? {} : { userId: request.auth!.userId }),
      ...(query.status ? { status: query.status } : {}),
      ...(query.q ? { OR: [
        { order: { orderNumber: { contains: query.q, mode: "insensitive" } } },
        { order: { email: { contains: query.q, mode: "insensitive" } } },
        { trackingNumber: { contains: query.q, mode: "insensitive" } },
      ] } : {}),
    };
    const [data, total] = await prisma.$transaction([
      prisma.returnRequest.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ requestedAt: "desc" }, { id: "desc" }],
        include: {
          order: true,
          items: { include: { orderItem: true } },
          refunds: true,
        },
      }),
      prisma.returnRequest.count({ where }),
    ]);
    response.setHeader("Cache-Control", "no-store");
    sendPage(response, data, total, pagination);
  }),
);

returnsRouter.get(
  "/manage/capabilities",
  authenticate,
  requirePermission("orders.read"),
  asyncHandler(async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.json({ data: { canManage: request.auth!.permissions.includes("orders.write") } });
  }),
);

returnsRouter.get(
  "/manage/:id",
  authenticate,
  requirePermission("orders.read"),
  asyncHandler(async (request, response) => {
    const result = await prisma.returnRequest.findUnique({
      where: { id: routeId(request) },
      include: {
        order: { select: {
          id: true, orderNumber: true, email: true,
          payments: { select: { id: true, provider: true, status: true, amount: true, currency: true } },
        } },
        items: { include: { orderItem: true } },
        refunds: { orderBy: { createdAt: "desc" } },
        trackingEvents: { orderBy: { receivedAt: "desc" }, take: 30,
          select: { id: true, status: true, description: true, occurredAt: true, receivedAt: true } },
      },
    });
    if (!result) throw new HttpError(404, "RETURN_NOT_FOUND", "Return request was not found.");
    response.setHeader("Cache-Control", "no-store");
    response.json({ data: result });
  }),
);

returnsRouter.post(
  "/",
  authenticate,
  asyncHandler(async (request, response) => {
    const input = z
      .object({
        orderId: z.string().uuid(),
        reason: z.string().trim().min(5).max(1000),
        items: z
          .array(
            z.object({
              orderItemId: z.string().uuid(),
              quantity: z.number().int().min(1).max(100),
              reason: z.string().trim().max(500).optional(),
            }),
          )
          .min(1)
          .max(50),
      })
      .parse(request.body);
    const uniqueItemIds = new Set(input.items.map((item) => item.orderItemId));
    if (uniqueItemIds.size !== input.items.length) {
      throw new HttpError(
        400,
        "DUPLICATE_RETURN_ITEM",
        "Each order item can appear only once.",
      );
    }

    const result = await prisma.$transaction(
      async (transaction) => {
        const order = await transaction.order.findFirst({
          where: {
            id: input.orderId,
            userId: request.auth!.userId,
            status: "DELIVERED",
          },
          select: { id: true },
        });
        if (!order) {
          throw new HttpError(
            404,
            "ORDER_NOT_RETURNABLE",
            "Only delivered orders on your account can be returned.",
          );
        }
        const orderItems = await transaction.orderItem.findMany({
          where: {
            id: { in: input.items.map((item) => item.orderItemId) },
            orderId: order.id,
            cancelledAt: null,
          },
          include: {
            returnItems: {
              where: {
                returnRequest: {
                  status: { notIn: [ReturnStatus.REJECTED, ReturnStatus.CANCELLED] },
                },
              },
            },
          },
        });
        if (orderItems.length !== input.items.length) {
          throw new HttpError(
            400,
            "INVALID_RETURN_ITEM",
            "Every return item must belong to this order.",
          );
        }
        for (const requested of input.items) {
          const orderItem = orderItems.find(
            (item) => item.id === requested.orderItemId,
          );
          if (!orderItem) continue;
          const alreadyReturned = orderItem.returnItems.reduce(
            (sum, item) => sum + item.quantity,
            0,
          );
          if (requested.quantity + alreadyReturned > orderItem.quantity) {
            throw new HttpError(
              409,
              "RETURN_QUANTITY_EXCEEDED",
              "Return quantity exceeds the purchased quantity.",
            );
          }
        }
        return transaction.returnRequest.create({
          data: {
            orderId: order.id,
            userId: request.auth!.userId,
            reason: input.reason,
            items: {
              create: input.items.map(({ orderItemId, quantity, reason }) => ({
                orderItemId,
                quantity,
                reason,
              })),
            },
          },
          include: { items: { include: { orderItem: true } } },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    response.status(201).json({ data: result });
  }),
);

returnsRouter.patch(
  "/:id/status",
  authenticate,
  requirePermission("orders.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const input = z
      .object({
        status: z.enum(["APPROVED", "REJECTED", "RECEIVED"]),
        decisionNote: z.string().trim().max(1000).optional(),
      })
      .parse(request.body);
    const result = await prisma.$transaction(async (transaction) => {
      const current = await transaction.returnRequest.findUniqueOrThrow({
        where: { id },
      });
      const allowed: Record<ReturnStatus, ReturnStatus[]> = {
        REQUESTED: [ReturnStatus.APPROVED, ReturnStatus.REJECTED],
        APPROVED: [ReturnStatus.RECEIVED],
        REJECTED: [],
        RECEIVED: [ReturnStatus.REFUNDED],
        REFUNDED: [],
        CANCELLED: [],
      };
      if (!allowed[current.status].includes(input.status)) {
        throw new HttpError(
          409,
          "INVALID_RETURN_TRANSITION",
          "Return request cannot transition to this status.",
        );
      }
      const changed = await transaction.returnRequest.updateMany({
        where: { id, status: current.status },
        data: {
          status: input.status,
          ...(input.status !== "RECEIVED" ? { decisionNote: input.decisionNote, decidedAt: new Date() } : {}),
        },
      });
      if (changed.count !== 1) throw new HttpError(409, "INVALID_RETURN_TRANSITION", "Return request changed. Refresh and try again.");
      await transaction.auditLog.create({ data: {
        actorUserId: request.auth!.userId, action: "return.status.record", entityType: "ReturnRequest",
        entityId: id, requestId: request.header("x-request-id"),
        before: { status: current.status },
        after: { status: input.status, decisionNote: input.decisionNote ?? null },
      } });
      return transaction.returnRequest.findUniqueOrThrow({ where: { id }, include: { items: true, order: true } });
    });
    response.json({ data: result });
  }),
);
