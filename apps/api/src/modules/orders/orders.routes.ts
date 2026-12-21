import { Router } from "express";
import { OrderStatus, Prisma } from "@prisma/client";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { HttpError } from "../../lib/http-error.js";
import { parsePagination } from "../../lib/pagination.js";
import { sendPage } from "../../lib/pagination-response.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";
import { releaseItemReservation, releaseReservations } from "./order-inventory.js";
import { cancelPendingCodPayment } from "../payments/cod.js";
import { attachItemPresentation } from "./order-presentation.js";
import { manualOrdersRouter } from "./manual-orders.routes.js";

export const ordersRouter = Router();
ordersRouter.use("/manual", manualOrdersRouter);

const orderDateRangeSchema = z.object({
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
}).refine((value) => !value.from || !value.to || value.from < value.to, {
  message: "The start date must be before the end date.",
});

const transitions: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["PROCESSING", "CANCELLED"],
  PROCESSING: ["SHIPPED", "CANCELLED"],
  SHIPPED: ["DELIVERED"],
  DELIVERED: ["PARTIALLY_REFUNDED", "REFUNDED"],
  CANCELLED: [],
  PARTIALLY_REFUNDED: ["REFUNDED"],
  REFUNDED: [],
};

ordersRouter.get(
  "/summary",
  authenticate,
  requirePermission("orders.read"),
  asyncHandler(async (request, response) => {
    const { from, to } = orderDateRangeSchema.parse(request.query);
    const createdAt = from || to ? { gte: from, lt: to } : undefined;
    const [revenue, statuses] = await Promise.all([
      prisma.order.aggregate({
        where: { createdAt, status: { notIn: ["CANCELLED", "REFUNDED"] } },
        _sum: { grandTotal: true },
      }),
      prisma.order.groupBy({
        by: ["status"],
        where: { createdAt },
        orderBy: { status: "asc" },
        _count: { _all: true },
      }),
    ]);
    response.json({
      data: {
        revenue: revenue._sum.grandTotal ?? new Prisma.Decimal(0),
        statuses: Object.fromEntries(statuses.map((row) => [row.status, row._count._all])),
      },
    });
  }),
);

ordersRouter.get(
  "/",
  authenticate,
  asyncHandler(async (request, response) => {
    const pagination = parsePagination(request.query);
    const query = z
      .object({
        status: z.nativeEnum(OrderStatus).optional(),
        statuses: z
          .string()
          .trim()
          .max(200)
          .transform((value) => value.split(",").filter(Boolean))
          .pipe(z.array(z.nativeEnum(OrderStatus)).max(8))
          .optional(),
        q: z.string().trim().max(120).optional(),
        from: z.coerce.date().optional(),
        to: z.coerce.date().optional(),
      })
      .parse(request.query);
    const isAdmin = request.auth!.permissions.includes("orders.read");
    const where: Prisma.OrderWhereInput = {
      ...(isAdmin ? {} : { userId: request.auth!.userId }),
      ...(query.status ? { status: query.status } : {}),
      ...(query.statuses?.length ? { status: { in: query.statuses } } : {}),
      ...(query.from || query.to
        ? { createdAt: { gte: query.from, lt: query.to } }
        : {}),
      ...(query.q
        ? {
            OR: [
              { orderNumber: { contains: query.q, mode: "insensitive" } },
              { email: { contains: query.q, mode: "insensitive" } },
              ...(isAdmin ? [
                { user: { firstName: { contains: query.q, mode: "insensitive" as const } } },
                { user: { lastName: { contains: query.q, mode: "insensitive" as const } } },
                { shippingAddressSnapshot: { path: ["recipientName"], string_contains: query.q, mode: "insensitive" as const } },
              ] : []),
              {
                items: {
                  some: {
                    productNameSnapshot: { contains: query.q, mode: "insensitive" },
                  },
                },
              },
            ],
          }
        : {}),
    };
    const [data, total] = await prisma.$transaction([
      prisma.order.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { createdAt: "desc" },
        include: {
          items: true,
          payments: { orderBy: { createdAt: "desc" }, take: 1 },
          ...(isAdmin ? {
            user: { select: { firstName: true, lastName: true } },
            shipments: { orderBy: { createdAt: "desc" as const }, take: 1 },
          } : {}),
        },
      }),
      prisma.order.count({ where }),
    ]);
    sendPage(response, await attachItemPresentation(data), total, pagination);
  }),
);

ordersRouter.get(
  "/:orderNumber",
  authenticate,
  asyncHandler(async (request, response) => {
    const orderNumber = z
      .string()
      .trim()
      .min(1)
      .max(40)
      .parse(request.params.orderNumber);
    const order = await prisma.order.findUnique({
      where: { orderNumber },
      include: {
        items: true,
        payments: { include: { refunds: true } },
        shipments: { orderBy: { createdAt: "desc" } },
        statusHistory: { orderBy: { createdAt: "asc" }, include: { actor: true } },
        returns: { include: { items: true } },
      },
    });
    if (!order) throw new HttpError(404, "ORDER_NOT_FOUND", "Order was not found.");
    if (
      order.userId !== request.auth!.userId &&
      !request.auth!.permissions.includes("orders.read")
    ) {
      throw new HttpError(403, "FORBIDDEN", "You cannot view this order.");
    }
    const [detailed] = await attachItemPresentation([order]);
    response.json({ data: detailed });
  }),
);

ordersRouter.post(
  "/:orderNumber/cancel",
  authenticate,
  asyncHandler(async (request, response) => {
    const orderNumber = z
      .string()
      .trim()
      .min(1)
      .max(40)
      .parse(request.params.orderNumber);
    const order = await prisma.$transaction(
      async (transaction) => {
        const current = await transaction.order.findUnique({
          where: { orderNumber },
          include: { couponRedemption: true },
        });
        if (!current)
          throw new HttpError(404, "ORDER_NOT_FOUND", "Order was not found.");
        if (
          current.userId !== request.auth!.userId &&
          !request.auth!.permissions.includes("orders.write")
        ) {
          throw new HttpError(403, "FORBIDDEN", "You cannot cancel this order.");
        }
        if (!transitions[current.status].includes(OrderStatus.CANCELLED)) {
          throw new HttpError(
            409,
            "INVALID_ORDER_TRANSITION",
            "This order can no longer be cancelled.",
          );
        }
        await releaseReservations(transaction, current.id, request.auth!.userId);
        await cancelPendingCodPayment(transaction, current.id);
        const updated = await transaction.order.update({
          where: { id: current.id },
          data: {
            status: OrderStatus.CANCELLED,
            statusHistory: {
              create: {
                actorUserId: request.auth!.userId,
                previousStatus: current.status,
                status: OrderStatus.CANCELLED,
                note: "Cancelled by account holder or administrator.",
              },
            },
            ...(current.couponRedemption
              ? { couponRedemption: { update: { status: "RELEASED" } } }
              : {}),
          },
          include: { items: true, payments: true, statusHistory: true },
        });
        return updated;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    response.json({ data: order });
  }),
);

ordersRouter.post(
  "/:orderNumber/items/:itemId/cancel",
  authenticate,
  asyncHandler(async (request, response) => {
    const orderNumber = z
      .string()
      .trim()
      .min(1)
      .max(40)
      .parse(request.params.orderNumber);
    const itemId = z.string().uuid().parse(request.params.itemId);
    const input = z
      .object({ reason: z.string().trim().max(500).optional() })
      .parse(request.body ?? {});
    const actorId = request.auth!.userId;
    const order = await prisma.$transaction(
      async (transaction) => {
        const current = await transaction.order.findUnique({
          where: { orderNumber },
          include: { couponRedemption: true, items: true, payments: true },
        });
        if (!current)
          throw new HttpError(404, "ORDER_NOT_FOUND", "Order was not found.");
        if (
          current.userId !== actorId &&
          !request.auth!.permissions.includes("orders.write")
        ) {
          throw new HttpError(403, "FORBIDDEN", "You cannot cancel this order.");
        }
        if (!transitions[current.status].includes(OrderStatus.CANCELLED)) {
          throw new HttpError(
            409,
            "INVALID_ORDER_TRANSITION",
            "This order can no longer be cancelled.",
          );
        }
        const item = current.items.find((candidate) => candidate.id === itemId);
        if (!item)
          throw new HttpError(404, "ORDER_ITEM_NOT_FOUND", "Item was not found.");
        if (item.cancelledAt) {
          throw new HttpError(
            409,
            "ITEM_ALREADY_CANCELLED",
            "This item is already cancelled.",
          );
        }
        if (await transaction.shipment.count({ where: { orderId: current.id } })) {
          throw new HttpError(
            409,
            "ORDER_ALREADY_SHIPPED",
            "This order has been handed to shipping and can no longer be cancelled.",
          );
        }
        const activeItems = current.items.filter((candidate) => !candidate.cancelledAt);
        const now = new Date();
        const reason = input.reason || "Cancelled by customer";

        if (activeItems.length === 1) {
          await releaseReservations(transaction, current.id, actorId);
          await cancelPendingCodPayment(transaction, current.id);
          await transaction.orderItem.update({
            where: { id: item.id },
            data: { cancelledAt: now, cancellationReason: reason },
          });
          return transaction.order.update({
            where: { id: current.id },
            data: {
              status: OrderStatus.CANCELLED,
              statusHistory: {
                create: {
                  actorUserId: actorId,
                  previousStatus: current.status,
                  status: OrderStatus.CANCELLED,
                  note: "Last remaining item cancelled; order cancelled.",
                },
              },
              ...(current.couponRedemption
                ? { couponRedemption: { update: { status: "RELEASED" } } }
                : {}),
            },
            include: { items: true, payments: true, statusHistory: true },
          });
        }

        if (item.variantId) {
          await releaseItemReservation(
            transaction,
            current.id,
            item.variantId,
            item.quantity,
            actorId,
          );
        }
        const lineTotal = item.lineTotal;
        const discountShare = current.itemsSubtotal.gt(0)
          ? current.discountTotal
              .mul(lineTotal)
              .div(current.itemsSubtotal)
              .toDecimalPlaces(2)
          : new Prisma.Decimal(0);
        const refundDue = lineTotal.sub(discountShare);
        const newGrandTotal = Prisma.Decimal.max(current.grandTotal.sub(refundDue), 0);
        await transaction.orderItem.update({
          where: { id: item.id },
          data: { cancelledAt: now, cancellationReason: reason },
        });
        await transaction.payment.updateMany({
          where: { orderId: current.id, provider: "COD", status: "PENDING" },
          data: { amount: newGrandTotal },
        });
        const prepaid = current.payments.some(
          (payment) => payment.status === "CAPTURED" || payment.status === "AUTHORIZED",
        );
        const nextStatus =
          current.status === OrderStatus.CONFIRMED &&
          activeItems.filter((entry) => entry.id !== item.id).every((entry) => entry.processingAt)
            ? OrderStatus.PROCESSING
            : current.status;
        return transaction.order.update({
          where: { id: current.id },
          data: {
            ...(nextStatus !== current.status ? { status: nextStatus } : {}),
            itemsSubtotal: current.itemsSubtotal.sub(lineTotal),
            discountTotal: Prisma.Decimal.max(
              current.discountTotal.sub(discountShare),
              0,
            ),
            taxTotal: Prisma.Decimal.max(current.taxTotal.sub(item.taxAmount), 0),
            grandTotal: newGrandTotal,
            statusHistory: {
              create: {
                actorUserId: actorId,
                previousStatus: current.status,
                status: nextStatus,
                note: `Item cancelled: ${item.productNameSnapshot} x${item.quantity}.${
                  prepaid ? ` Refund due: ${refundDue.toFixed(2)}.` : ""
                }`,
              },
            },
          },
          include: { items: true, payments: true, statusHistory: true },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    response.json({ data: order });
  }),
);

ordersRouter.patch(
  "/:orderNumber/items/:itemId/status",
  authenticate,
  requirePermission("orders.write"),
  asyncHandler(async (request, response) => {
    const orderNumber = z.string().trim().min(1).max(40).parse(request.params.orderNumber);
    const itemId = z.string().uuid().parse(request.params.itemId);
    z.object({ status: z.literal("PROCESSING") }).parse(request.body);
    const order = await prisma.$transaction(async (transaction) => {
      const current = await transaction.order.findUnique({
        where: { orderNumber },
        include: { items: true },
      });
      if (!current) throw new HttpError(404, "ORDER_NOT_FOUND", "Order was not found.");
      const item = current.items.find((entry) => entry.id === itemId);
      if (!item) throw new HttpError(404, "ORDER_ITEM_NOT_FOUND", "Item was not found.");
      if (current.status !== OrderStatus.CONFIRMED || item.cancelledAt || item.processingAt) {
        throw new HttpError(409, "INVALID_ITEM_TRANSITION", "This item cannot be moved to processing.");
      }
      if (await transaction.shipment.count({ where: { orderId: current.id } })) {
        throw new HttpError(409, "ORDER_ALREADY_SHIPPED", "Manage this order through the shipping workflow.");
      }
      await transaction.orderItem.update({
        where: { id: item.id },
        data: { processingAt: new Date() },
      });
      const allProcessing = current.items
        .filter((entry) => !entry.cancelledAt && entry.id !== item.id)
        .every((entry) => entry.processingAt);
      const status = allProcessing ? OrderStatus.PROCESSING : current.status;
      return transaction.order.update({
        where: { id: current.id },
        data: {
          ...(allProcessing ? { status } : {}),
          statusHistory: {
            create: {
              actorUserId: request.auth!.userId,
              previousStatus: current.status,
              status,
              note: `Item moved to processing: ${item.productNameSnapshot} x${item.quantity}.`,
            },
          },
        },
        include: { items: true },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    response.json({ data: order });
  }),
);

ordersRouter.patch(
  "/:id/status",
  authenticate,
  requirePermission("orders.write"),
  asyncHandler(async (request, response) => {
    const id = z.string().uuid().parse(request.params.id);
    const input = z
      .object({
        status: z.nativeEnum(OrderStatus),
        note: z.string().trim().max(1000).optional(),
      })
      .parse(request.body);
    const order = await prisma.$transaction(
      async (transaction) => {
        const current = await transaction.order.findUniqueOrThrow({ where: { id } });
        if (!transitions[current.status].includes(input.status)) {
          throw new HttpError(
            409,
            "INVALID_ORDER_TRANSITION",
            `Order status cannot transition from ${current.status} to ${input.status}.`,
          );
        }
        if (input.status === OrderStatus.CANCELLED) {
          if (await transaction.shipment.count({ where: { orderId: current.id } })) {
            throw new HttpError(
              409,
              "ORDER_ALREADY_SHIPPED",
              "This order has been handed to shipping and can no longer be cancelled here.",
            );
          }
          await releaseReservations(transaction, current.id, request.auth!.userId);
          await cancelPendingCodPayment(transaction, current.id);
          await transaction.couponRedemption.updateMany({
            where: { orderId: current.id, status: { in: ["RESERVED", "APPLIED"] } },
            data: { status: "RELEASED" },
          });
        }
        return transaction.order.update({
          where: { id },
          data: {
            status: input.status,
            statusHistory: {
              create: {
                actorUserId: request.auth!.userId,
                previousStatus: current.status,
                status: input.status,
                note: input.note,
              },
            },
          },
          include: { items: true, statusHistory: { orderBy: { createdAt: "asc" } } },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    response.json({ data: order });
  }),
);
