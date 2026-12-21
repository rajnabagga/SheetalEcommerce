import { timingSafeEqual } from "node:crypto";
import type { Express } from "express";
import { Router } from "express";
import { cancelPendingCodPayment } from "../payments/cod.js";
import { OrderStatus, Prisma, ReturnStatus, ShipmentStatus } from "@prisma/client";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { routeId } from "../../lib/ids.js";
import { HttpError } from "../../lib/http-error.js";
import { parsePagination } from "../../lib/pagination.js";
import { sendPage } from "../../lib/pagination-response.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";
import { fulfillReservations, releaseReservations } from "../orders/order-inventory.js";
import { getShiprocketConfig, getShiprocketProvider } from "./shiprocket.provider.js";
import {
  mapShiprocketReturnStatus,
  mapShiprocketStatus,
  parseShiprocketWebhook,
} from "./shiprocket-tracking.js";

export const shippingRouter = Router();

type RawBodyRequest = Express.Request & { rawBody?: Buffer };

const shipmentTransitions: Record<ShipmentStatus, ShipmentStatus[]> = {
  PENDING: ["PROCESSING", "SHIPPED", "EXCEPTION", "RETURNED", "CANCELLED"],
  PROCESSING: ["SHIPPED", "EXCEPTION", "RETURNED", "CANCELLED"],
  SHIPPED: ["IN_TRANSIT", "DELIVERED", "EXCEPTION", "RETURNED"],
  IN_TRANSIT: ["DELIVERED", "EXCEPTION", "RETURNED"],
  DELIVERED: ["RETURNED"],
  EXCEPTION: ["IN_TRANSIT", "DELIVERED", "RETURNED", "CANCELLED"],
  RETURNED: [],
  CANCELLED: [],
};

function addressString(value: unknown, key: string) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  const field = (value as Record<string, unknown>)[key];
  return typeof field === "string" ? field.trim() : "";
}

function splitName(value: string) {
  const [first, ...rest] = value.trim().split(/\s+/);
  return { first, last: rest.join(" ") };
}

function countryName(code: string) {
  return code.toUpperCase() === "IN" ? "India" : code;
}

async function applyShipmentStatus(
  transaction: Prisma.TransactionClient,
  current: Prisma.ShipmentGetPayload<{ include: { order: true } }>,
  status: ShipmentStatus,
  actorUserId: string | null,
) {
  const reconcileShipped =
    current.status === ShipmentStatus.SHIPPED &&
    status === ShipmentStatus.SHIPPED &&
    current.order.status === OrderStatus.PROCESSING;
  if (
    !reconcileShipped &&
    (current.status === status || !shipmentTransitions[current.status].includes(status))
  ) {
    return current;
  }
  if (
    status === ShipmentStatus.SHIPPED &&
    current.order.status !== OrderStatus.PROCESSING
  ) {
    return current;
  }
  if (
    status === ShipmentStatus.DELIVERED &&
    current.order.status !== OrderStatus.SHIPPED
  ) {
    return current;
  }
  if (
    status === ShipmentStatus.CANCELLED &&
    current.order.status !== OrderStatus.PENDING &&
    current.order.status !== OrderStatus.CONFIRMED &&
    current.order.status !== OrderStatus.PROCESSING
  ) {
    return current;
  }
  const updated = await transaction.shipment.update({
    where: { id: current.id },
    data: {
      status,
      ...(status === ShipmentStatus.SHIPPED ? { shippedAt: current.shippedAt ?? new Date() } : {}),
      ...(status === ShipmentStatus.DELIVERED ? { deliveredAt: new Date() } : {}),
    },
  });
  const orderStatus =
    status === ShipmentStatus.DELIVERED
      ? OrderStatus.DELIVERED
      : status === ShipmentStatus.SHIPPED
        ? OrderStatus.SHIPPED
        : status === ShipmentStatus.CANCELLED
          ? OrderStatus.CANCELLED
          : null;
  if (orderStatus && current.order.status !== orderStatus) {
    if (orderStatus === OrderStatus.DELIVERED) {
      await fulfillReservations(transaction, current.orderId, actorUserId);
    }
    if (orderStatus === OrderStatus.CANCELLED) {
      await releaseReservations(transaction, current.orderId, actorUserId);
      await cancelPendingCodPayment(transaction, current.orderId);
      await transaction.couponRedemption.updateMany({
        where: { orderId: current.orderId, status: { in: ["RESERVED", "APPLIED"] } },
        data: { status: "RELEASED" },
      });
    }
    await transaction.order.update({
      where: { id: current.orderId },
      data: {
        status: orderStatus,
        statusHistory: {
          create: {
            actorUserId,
            previousStatus: current.order.status,
            status: orderStatus,
            note: `Shipment status changed to ${status}.`,
          },
        },
      },
    });
  }
  return updated;
}

async function applyShiprocketStatus(
  transaction: Prisma.TransactionClient,
  current: Prisma.ShipmentGetPayload<{ include: { order: true } }>,
  status: ShipmentStatus,
  actorUserId: string | null,
) {
  if (
    current.status === ShipmentStatus.PROCESSING &&
    current.order.status === OrderStatus.PROCESSING &&
    (status === ShipmentStatus.IN_TRANSIT || status === ShipmentStatus.DELIVERED)
  ) {
    await applyShipmentStatus(
      transaction,
      current,
      ShipmentStatus.SHIPPED,
      actorUserId,
    );
    const shipped = await transaction.shipment.findUniqueOrThrow({
      where: { id: current.id },
      include: { order: true },
    });
    return applyShipmentStatus(transaction, shipped, status, actorUserId);
  }
  return applyShipmentStatus(transaction, current, status, actorUserId);
}

function safeDate(value: string | null | undefined) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

shippingRouter.post(
  "/webhook/shiprocket",
  asyncHandler(async (request, response) => {
    const secret = process.env.SHIPROCKET_WEBHOOK_TOKEN;
    const providedToken = request.header("x-api-key");
    const rawBody = (request as RawBodyRequest).rawBody;
    if (!secret || secret.length < 16) {
      throw new HttpError(
        503,
        "SHIPPING_WEBHOOK_NOT_CONFIGURED",
        "Shiprocket webhook verification is not configured.",
      );
    }
    if (!providedToken || !rawBody) {
      throw new HttpError(400, "INVALID_SHIPPING_WEBHOOK", "The webhook is malformed.");
    }
    const expected = Buffer.from(secret);
    const actual = Buffer.from(providedToken);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
      throw new HttpError(
        401,
        "INVALID_SHIPPING_WEBHOOK_TOKEN",
        "Shiprocket webhook authentication failed.",
      );
    }

    const event = parseShiprocketWebhook(request.body, rawBody);
    if (!event.awb && !event.providerShipmentId) {
      throw new HttpError(
        400,
        "INVALID_SHIPPING_WEBHOOK",
        "The webhook does not identify a shipment.",
      );
    }
    const returned = await prisma.returnRequest.findFirst({
      where: {
        provider: "SHIPROCKET",
        OR: [
          ...(event.awb ? [{ trackingNumber: event.awb }] : []),
          ...(event.providerShipmentId
            ? [{ providerShipmentId: event.providerShipmentId }]
            : []),
        ],
      },
    });
    if (returned) {
      const receivedStatus = mapShiprocketReturnStatus(event.status);
      const inserted = await prisma.$transaction(async (transaction) => {
        const eventResult = await transaction.returnTrackingEvent.createMany({
          data: [
            {
              returnRequestId: returned.id,
              providerEventId: event.providerEventId,
              status: event.status,
              description: event.description,
              occurredAt: event.occurredAt,
              payload: event.safePayload,
            },
          ],
          skipDuplicates: true,
        });
        if (eventResult.count && receivedStatus) {
          await transaction.returnRequest.updateMany({
            where: {
              id: returned.id,
              status: ReturnStatus.APPROVED,
            },
            data: { status: receivedStatus, decidedAt: new Date() },
          });
        }
        return eventResult;
      });
      response.json({
        data: { received: true, matched: true, duplicate: !inserted.count },
      });
      return;
    }

    const current = await prisma.shipment.findFirst({
      where: {
        provider: "SHIPROCKET",
        OR: [
          ...(event.awb ? [{ trackingNumber: event.awb }] : []),
          ...(event.providerShipmentId
            ? [{ providerShipmentId: event.providerShipmentId }]
            : []),
        ],
      },
      include: { order: true },
    });
    if (!current) {
      response.json({ data: { received: true, matched: false } });
      return;
    }
    const result = await prisma.$transaction(
      async (transaction) => {
        const inserted = await transaction.shipmentTrackingEvent.createMany({
          data: [
            {
              shipmentId: current.id,
              providerEventId: event.providerEventId,
              status: event.status,
              description: event.description,
              occurredAt: event.occurredAt,
              payload: event.safePayload,
            },
          ],
          skipDuplicates: true,
        });
        if (!inserted.count) return { duplicate: true };
        const status = event.mappedStatus;
        if (status) {
          await applyShiprocketStatus(transaction, current, status, null);
        }
        return { duplicate: false };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    response.json({
      data: { received: true, matched: true, duplicate: result.duplicate },
    });
  }),
);

shippingRouter.post(
  "/serviceability",
  authenticate,
  requirePermission("orders.read"),
  asyncHandler(async (request, response) => {
    const input = z
      .object({
        pickupPostcode: z
          .string()
          .trim()
          .regex(/^\d{6}$/),
        deliveryPostcode: z
          .string()
          .trim()
          .regex(/^\d{6}$/),
        weight: z.number().positive().max(1000),
        cod: z.boolean().default(false),
      })
      .parse(request.body ?? {});
    response.json({ data: await getShiprocketProvider().checkServiceability(input) });
  }),
);

shippingRouter.post(
  "/orders/:orderId",
  authenticate,
  requirePermission("orders.write"),
  asyncHandler(async (request, response) => {
    const orderId = z.string().uuid().parse(request.params.orderId);
    const dimensions = z
      .object({
        weight: z.number().positive().max(1000),
        length: z.number().positive().max(500),
        breadth: z.number().positive().max(500),
        height: z.number().positive().max(500),
      })
      .parse(request.body);
    const config = getShiprocketConfig();
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { items: { where: { cancelledAt: null } }, payments: { where: { provider: "COD", status: "PENDING" }, select: { id: true }, take: 1 } },
    });
    if (!order || !["CONFIRMED", "PROCESSING"].includes(order.status)) {
      throw new HttpError(
        409,
        "ORDER_NOT_READY_TO_SHIP",
        "Only confirmed or processing orders can be shipped.",
      );
    }
    const address = order.shippingAddressSnapshot;
    const recipientName = addressString(address, "recipientName");
    const phone = addressString(address, "phone");
    const addressLine1 = addressString(address, "addressLine1");
    const city = addressString(address, "city");
    const state = addressString(address, "region");
    const postcode = addressString(address, "postalCode");
    const country = countryName(addressString(address, "countryCode"));
    if (!recipientName || !phone || !addressLine1 || !city || !state || !postcode) {
      throw new HttpError(
        400,
        "INCOMPLETE_SHIPPING_ADDRESS",
        "The order shipping address is incomplete for carrier booking.",
      );
    }

    const idempotencyKey = `shiprocket:${order.orderNumber}`;
    const shipment = await prisma.$transaction(async (transaction) => {
      const current = await transaction.order.findUniqueOrThrow({ where: { id: order.id } });
      if (!["CONFIRMED", "PROCESSING"].includes(current.status)) {
        throw new HttpError(409, "ORDER_NOT_READY_TO_SHIP", "Only confirmed or processing orders can be shipped.");
      }
      const shipments = await transaction.shipment.findMany({
        where: { orderId: order.id },
        select: { providerIdempotencyKey: true },
      });
      if (shipments.some((existing) => existing.providerIdempotencyKey !== idempotencyKey)) {
        throw new HttpError(409, "SHIPMENT_ALREADY_EXISTS", "This order already has a shipment.");
      }
      const created = await transaction.shipment.upsert({
        where: { providerIdempotencyKey: idempotencyKey },
        create: {
          orderId: order.id,
          provider: "SHIPROCKET",
          providerIdempotencyKey: idempotencyKey,
          status: ShipmentStatus.PROCESSING,
          packageWeight: dimensions.weight,
          packageLength: dimensions.length,
          packageBreadth: dimensions.breadth,
          packageHeight: dimensions.height,
        },
        update: {},
        include: { order: true },
      });
      if (created.orderId !== order.id) {
        throw new HttpError(
          409,
          "SHIPMENT_IDEMPOTENCY_CONFLICT",
          "Shipment key is already in use.",
        );
      }
      if (current.status === OrderStatus.CONFIRMED) {
        await transaction.order.update({
          where: { id: order.id },
          data: {
            status: OrderStatus.PROCESSING,
            statusHistory: {
              create: {
                actorUserId: request.auth!.userId,
                previousStatus: OrderStatus.CONFIRMED,
                status: OrderStatus.PROCESSING,
                note: "Shiprocket shipment preparation started.",
              },
            },
          },
        });
      }
      return created;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (
      Number(shipment.packageWeight) !== dimensions.weight ||
      Number(shipment.packageLength) !== dimensions.length ||
      Number(shipment.packageBreadth) !== dimensions.breadth ||
      Number(shipment.packageHeight) !== dimensions.height
    ) {
      throw new HttpError(
        409,
        "SHIPMENT_PACKAGE_CONFLICT",
        "Package dimensions cannot change after shipment creation has started.",
      );
    }
    if (shipment.providerShipmentId && shipment.providerOrderId) {
      response.json({ data: shipment });
      return;
    }

    const name = splitName(recipientName);
    const shiprocket = getShiprocketProvider();
    const providerIds =
      (await shiprocket.findOrderByChannelOrderId(order.orderNumber)) ??
      (await shiprocket.createForwardOrder({
        order_id: order.orderNumber,
        order_date: (order.placedAt ?? order.createdAt).toISOString().slice(0, 10),
        pickup_location: config.pickupLocation,
        billing_customer_name: name.first,
        billing_last_name: name.last,
        billing_address: addressLine1,
        billing_address_2: addressString(address, "addressLine2"),
        billing_city: city,
        billing_pincode: postcode,
        billing_state: state,
        billing_country: country,
        billing_email: order.email,
        billing_phone: phone,
        shipping_is_billing: true,
        shipping_customer_name: name.first,
        shipping_last_name: name.last,
        shipping_address: addressLine1,
        shipping_address_2: addressString(address, "addressLine2"),
        shipping_city: city,
        shipping_pincode: postcode,
        shipping_state: state,
        shipping_country: country,
        shipping_email: order.email,
        shipping_phone: phone,
        order_items: order.items.map((item) => ({
          name: item.productNameSnapshot,
          sku: item.skuSnapshot,
          units: item.quantity,
          selling_price: Number(item.unitPrice),
          discount: Number(item.discountAmount),
        })),
        payment_method: order.payments.length ? "COD" : "Prepaid",
        shipping_charges: Number(order.shippingTotal),
        total_discount: Number(order.discountTotal),
        sub_total: Number(order.grandTotal.sub(order.shippingTotal)),
        length: dimensions.length,
        breadth: dimensions.breadth,
        height: dimensions.height,
        weight: dimensions.weight,
      }));
    const updated = await prisma.shipment.update({
      where: { id: shipment.id },
      data: {
        providerOrderId: providerIds.orderId,
        providerShipmentId: providerIds.shipmentId,
      },
      include: { order: { select: { id: true, orderNumber: true, email: true } } },
    });
    response.status(201).json({ data: updated });
  }),
);
shippingRouter.get(
  "/",
  authenticate,
  requirePermission("orders.read"),
  asyncHandler(async (request, response) => {
    const pagination = parsePagination(request.query);
    const query = z.object({
      status: z.nativeEnum(ShipmentStatus).optional(),
      provider: z.enum(["MANUAL", "SHIPROCKET"]).optional(),
      q: z.string().trim().max(120).optional(),
    }).parse(request.query);
    const where: Prisma.ShipmentWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.provider ? { provider: query.provider } : {}),
      ...(query.q ? { OR: [
        { trackingNumber: { contains: query.q, mode: "insensitive" } },
        { carrier: { contains: query.q, mode: "insensitive" } },
        { order: { orderNumber: { contains: query.q, mode: "insensitive" } } },
        { order: { email: { contains: query.q, mode: "insensitive" } } },
      ] } : {}),
    };
    const [data, total] = await prisma.$transaction([
      prisma.shipment.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        include: { order: { select: { id: true, orderNumber: true, email: true } } },
      }),
      prisma.shipment.count({ where }),
    ]);
    response.setHeader("Cache-Control", "no-store");
    sendPage(response, data, total, pagination);
  }),
);

shippingRouter.get(
  "/manage/capabilities",
  authenticate,
  requirePermission("orders.read"),
  asyncHandler(async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.json({ data: { canManage: request.auth!.permissions.includes("orders.write") } });
  }),
);

shippingRouter.post(
  "/",
  authenticate,
  requirePermission("orders.write"),
  asyncHandler(async (request, response) => {
    const input = z
      .object({
        orderId: z.string().uuid(),
        carrier: z.string().trim().max(120).optional(),
        service: z.string().trim().max(120).optional(),
        trackingNumber: z.string().trim().max(180).optional(),
        trackingUrl: z.string().url().optional(),
        dispatch: z.boolean().default(false),
      })
      .parse(request.body);
    const shipment = await prisma.$transaction(async (transaction) => {
      const order = await transaction.order.findUniqueOrThrow({
        where: { id: input.orderId },
      });
      if (!["CONFIRMED", "PROCESSING"].includes(order.status)) {
        throw new HttpError(
          409,
          "ORDER_NOT_READY_TO_SHIP",
          "Only confirmed or processing orders can be shipped.",
        );
      }
      if ((input.trackingNumber || input.dispatch) && order.status !== "PROCESSING") {
        throw new HttpError(
          409,
          "ORDER_NOT_PROCESSING",
          "Move the order to processing before dispatching it.",
        );
      }
      if (await transaction.shipment.count({ where: { orderId: order.id } })) {
        throw new HttpError(409, "SHIPMENT_ALREADY_EXISTS", "This order already has a shipment.");
      }
      const { dispatch, ...details } = input;
      const created = await transaction.shipment.create({
        data: {
          ...details,
          status: ShipmentStatus.PROCESSING,
        },
        include: { order: true },
      });
      if (order.status === OrderStatus.CONFIRMED) {
        await transaction.order.update({
          where: { id: order.id },
          data: {
            status: OrderStatus.PROCESSING,
            statusHistory: {
              create: {
                actorUserId: request.auth!.userId,
                previousStatus: order.status,
                status: OrderStatus.PROCESSING,
                note: "Shipment preparation started.",
              },
            },
          },
        });
      }
      if (dispatch || input.trackingNumber) {
        return applyShipmentStatus(transaction, created, ShipmentStatus.SHIPPED, request.auth!.userId);
      }
      return created;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    response.status(201).json({ data: shipment });
  }),
);

shippingRouter.post(
  "/:id/awb",
  authenticate,
  requirePermission("orders.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const input = z
      .object({ courierCompanyId: z.number().int().positive().optional() })
      .parse(request.body ?? {});
    const current = await prisma.shipment.findUnique({
      where: { id },
      include: { order: true },
    });
    if (!current || current.provider !== "SHIPROCKET" || !current.providerShipmentId) {
      throw new HttpError(
        409,
        "SHIPROCKET_ORDER_NOT_CREATED",
        "Create the Shiprocket order before assigning an AWB.",
      );
    }
    if (current.trackingNumber) {
      response.json({ data: current });
      return;
    }
    if (current.order.status !== OrderStatus.PROCESSING) {
      throw new HttpError(
        409,
        "ORDER_NOT_PROCESSING",
        "An order must be processing before an AWB can be assigned.",
      );
    }
    const awb = await getShiprocketProvider().assignAwb(
      current.providerShipmentId,
      input.courierCompanyId,
    );
    const updated = await prisma.$transaction(async (transaction) => {
      const latest = await transaction.shipment.findUniqueOrThrow({
        where: { id },
        include: { order: true },
      });
      if (latest.order.status !== OrderStatus.PROCESSING) {
        throw new HttpError(
          409,
          "ORDER_NOT_PROCESSING",
          "An order must be processing before an AWB can be assigned.",
        );
      }
      return transaction.shipment.update({
        where: { id },
        data: {
          trackingNumber: awb.awbCode,
          trackingUrl: `https://shiprocket.co/tracking/${encodeURIComponent(awb.awbCode)}`,
          carrier: awb.courierName,
          service: awb.etd,
          courierCompanyId: awb.courierCompanyId ?? input.courierCompanyId,
        },
        include: { order: { select: { id: true, orderNumber: true, email: true } } },
      });
    });
    response.json({ data: updated });
  }),
);

shippingRouter.post(
  "/:id/pickup",
  authenticate,
  requirePermission("orders.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const input = z
      .object({
        pickupDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
      })
      .parse(request.body ?? {});
    const current = await prisma.shipment.findUnique({ where: { id }, include: { order: true } });
    if (!current || current.provider !== "SHIPROCKET" || !current.providerShipmentId) {
      throw new HttpError(
        409,
        "SHIPMENT_NOT_BOOKED",
        "Create the Shiprocket order first.",
      );
    }
    if (!current.trackingNumber) {
      throw new HttpError(
        409,
        "AWB_REQUIRED",
        "Assign an AWB before scheduling pickup.",
      );
    }
    if (current.order.status !== OrderStatus.PROCESSING) {
      throw new HttpError(409, "ORDER_NOT_PROCESSING", "An order must be processing before scheduling pickup.");
    }
    if (current.pickupScheduledAt && !input.pickupDate) {
      response.json({ data: current });
      return;
    }
    const pickup = await getShiprocketProvider().schedulePickup(
      current.providerShipmentId,
      input.pickupDate,
    );
    if (pickup.status !== 1) {
      throw new HttpError(
        502,
        "PICKUP_SCHEDULING_FAILED",
        "Shiprocket did not confirm the pickup request.",
      );
    }
    const scheduledAt = safeDate(pickup.scheduledAt);
    const updated = await prisma.shipment.update({
      where: { id },
      data: {
        pickupScheduledAt: scheduledAt,
        pickupToken: pickup.pickupToken,
      },
    });
    response.json({ data: updated });
  }),
);

shippingRouter.get(
  "/:id/track",
  authenticate,
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const current = await prisma.shipment.findUnique({
      where: { id },
      include: { order: { select: { userId: true } } },
    });
    if (!current || !current.trackingNumber || current.provider !== "SHIPROCKET") {
      throw new HttpError(
        404,
        "SHIPMENT_TRACKING_NOT_FOUND",
        "Shipment tracking is unavailable.",
      );
    }
    if (
      !request.auth!.permissions.includes("orders.read") &&
      current.order.userId !== request.auth!.userId
    ) {
      throw new HttpError(
        404,
        "SHIPMENT_TRACKING_NOT_FOUND",
        "Shipment tracking is unavailable.",
      );
    }
    const tracking = await getShiprocketProvider().trackByAwb(current.trackingNumber);
    const nextStatus = mapShiprocketStatus(tracking.currentStatus);
    const updated = nextStatus
      ? await prisma.$transaction(async (transaction) => {
          const latest = await transaction.shipment.findUniqueOrThrow({
            where: { id },
            include: { order: true },
          });
          return applyShiprocketStatus(
            transaction,
            latest,
            nextStatus,
            request.auth!.userId,
          );
        })
      : current;
    response.json({
      data: {
        shipment: {
          id: updated.id,
          status: updated.status,
          carrier: updated.carrier,
          service: updated.service,
          trackingNumber: updated.trackingNumber,
          trackingUrl: updated.trackingUrl,
          pickupScheduledAt: updated.pickupScheduledAt,
          shippedAt: updated.shippedAt,
          deliveredAt: updated.deliveredAt,
        },
        tracking,
      },
    });
  }),
);

shippingRouter.post(
  "/:id/cancel",
  authenticate,
  requirePermission("orders.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const current = await prisma.shipment.findUnique({ where: { id } });
    if (!current || current.provider !== "SHIPROCKET" || !current.providerOrderId) {
      throw new HttpError(
        404,
        "SHIPMENT_NOT_FOUND",
        "Shiprocket shipment was not found.",
      );
    }
    if (current.status === ShipmentStatus.CANCELLED) {
      response.json({ data: current });
      return;
    }
    if (
      current.status === ShipmentStatus.IN_TRANSIT ||
      current.status === ShipmentStatus.SHIPPED ||
      current.status === ShipmentStatus.DELIVERED ||
      current.status === ShipmentStatus.RETURNED
    ) {
      throw new HttpError(
        409,
        "SHIPMENT_CANNOT_BE_CANCELLED",
        "A dispatched or completed shipment cannot be cancelled.",
      );
    }
    await getShiprocketProvider().cancelShipment({
      providerOrderId: current.providerOrderId,
      awb: current.trackingNumber,
    });
    const updated = await prisma.$transaction(async (transaction) => {
      const latest = await transaction.shipment.findUniqueOrThrow({
        where: { id },
        include: { order: true },
      });
      if (!shipmentTransitions[latest.status].includes(ShipmentStatus.CANCELLED)) {
        throw new HttpError(
          409,
          "SHIPMENT_CANNOT_BE_CANCELLED",
          "Shipment status changed while cancellation was being processed.",
        );
      }
      const cancelled = await applyShipmentStatus(
        transaction,
        latest,
        ShipmentStatus.CANCELLED,
        request.auth!.userId,
      );
      if (cancelled.status !== ShipmentStatus.CANCELLED) {
        throw new HttpError(
          409,
          "ORDER_CANNOT_BE_CANCELLED",
          "The order cannot be cancelled in its current state.",
        );
      }
      return cancelled;
    });
    response.json({ data: updated });
  }),
);

shippingRouter.post(
  "/returns/:returnRequestId/order",
  authenticate,
  requirePermission("orders.write"),
  asyncHandler(async (request, response) => {
    const returnRequestId = z.string().uuid().parse(request.params.returnRequestId);
    const dimensions = z
      .object({
        weight: z.number().positive().max(1000),
        length: z.number().positive().max(500),
        breadth: z.number().positive().max(500),
        height: z.number().positive().max(500),
      })
      .parse(request.body);
    const config = getShiprocketConfig();
    if (!config.returnWarehouse) {
      throw new HttpError(
        503,
        "RETURN_WAREHOUSE_NOT_CONFIGURED",
        "Shiprocket return warehouse details are not configured.",
      );
    }
    const returnRequest = await prisma.returnRequest.findUnique({
      where: { id: returnRequestId },
      include: {
        order: true,
        items: { include: { orderItem: true } },
      },
    });
    if (!returnRequest || returnRequest.status !== ReturnStatus.APPROVED) {
      throw new HttpError(
        409,
        "RETURN_NOT_APPROVED",
        "Only approved return requests can be booked with Shiprocket.",
      );
    }
    if (returnRequest.providerShipmentId && returnRequest.providerOrderId) {
      response.json({ data: returnRequest });
      return;
    }
    if (returnRequest.provider && returnRequest.provider !== "SHIPROCKET") {
      throw new HttpError(
        409,
        "RETURN_PROVIDER_CONFLICT",
        "This return request is already assigned to another shipping provider.",
      );
    }
    if (
      Number(returnRequest.packageWeight) &&
      (Number(returnRequest.packageWeight) !== dimensions.weight ||
        Number(returnRequest.packageLength) !== dimensions.length ||
        Number(returnRequest.packageBreadth) !== dimensions.breadth ||
        Number(returnRequest.packageHeight) !== dimensions.height)
    ) {
      throw new HttpError(
        409,
        "RETURN_PACKAGE_CONFLICT",
        "Return package dimensions cannot change after booking has started.",
      );
    }
    const buyerAddress = returnRequest.order.shippingAddressSnapshot;
    const buyerName = splitName(addressString(buyerAddress, "recipientName"));
    const buyerAddressLine = addressString(buyerAddress, "addressLine1");
    const buyerCity = addressString(buyerAddress, "city");
    const buyerState = addressString(buyerAddress, "region");
    const buyerPostcode = addressString(buyerAddress, "postalCode");
    const buyerPhone = addressString(buyerAddress, "phone");
    if (
      !buyerName.first ||
      !buyerAddressLine ||
      !buyerCity ||
      !buyerState ||
      !buyerPostcode ||
      !buyerPhone
    ) {
      throw new HttpError(
        400,
        "INCOMPLETE_SHIPPING_ADDRESS",
        "The original order shipping address is incomplete for return pickup.",
      );
    }
    const claimed = await prisma.returnRequest.updateMany({
      where: { id: returnRequest.id, status: ReturnStatus.APPROVED, provider: null },
      data: {
        provider: "SHIPROCKET",
        providerIdempotencyKey: `shiprocket:return:${returnRequest.id}`,
        providerLocationId: config.returnWarehouse.id,
        packageWeight: dimensions.weight,
        packageLength: dimensions.length,
        packageBreadth: dimensions.breadth,
        packageHeight: dimensions.height,
      },
    });
    const warehouse = config.returnWarehouse;
    const subtotal = returnRequest.items.reduce(
      (sum, item) => sum + Number(item.orderItem.unitPrice) * item.quantity,
      0,
    );
    const shiprocket = getShiprocketProvider();
    const shiprocketReturnOrderId = `RET-${returnRequest.id.replaceAll("-", "").slice(0, 24)}`;
    let providerIds = await shiprocket.findOrderByChannelOrderId(shiprocketReturnOrderId);
    if (!providerIds && claimed.count === 0) {
      throw new HttpError(
        409,
        "RETURN_BOOKING_OUTCOME_UNKNOWN",
        "Return booking was already started. Verify its outcome with Shiprocket before taking further action.",
      );
    }
    if (!providerIds) {
      providerIds = await shiprocket.createReturnOrder({
        order_id: shiprocketReturnOrderId,
        order_date: returnRequest.requestedAt.toISOString().slice(0, 10),
        pickup_customer_name: buyerName.first,
        pickup_last_name: buyerName.last,
        pickup_address: buyerAddressLine,
        pickup_address_2: addressString(buyerAddress, "addressLine2"),
        pickup_city: buyerCity,
        pickup_state: buyerState,
        pickup_country: countryName(addressString(buyerAddress, "countryCode")),
        pickup_pincode: buyerPostcode,
        pickup_email: returnRequest.order.email,
        pickup_phone: buyerPhone,
        pickup_isd_code: "91",
        shipping_customer_name: warehouse.name,
        shipping_address: warehouse.address,
        shipping_address_2: warehouse.address2 ?? "",
        shipping_city: warehouse.city,
        shipping_state: warehouse.state,
        shipping_country: warehouse.country,
        shipping_pincode: warehouse.pincode,
        shipping_email: warehouse.email,
        shipping_phone: warehouse.phone,
        pickup_location_id: warehouse.id,
        order_items: returnRequest.items.map((item) => ({
          sku: item.orderItem.skuSnapshot,
          name: item.orderItem.productNameSnapshot,
          units: item.quantity,
          selling_price: Number(item.orderItem.unitPrice),
          discount: Number(item.orderItem.discountAmount),
          return_reason: item.reason ?? returnRequest.reason,
        })),
        payment_method: "PREPAID",
        total_discount: Number(returnRequest.order.discountTotal),
        sub_total: subtotal,
        length: dimensions.length,
        breadth: dimensions.breadth,
        height: dimensions.height,
        weight: dimensions.weight,
        return_reason: returnRequest.reason,
      });
    }
    const updated = await prisma.returnRequest.update({
      where: { id: returnRequest.id },
      data: {
        providerOrderId: providerIds.orderId,
        providerShipmentId: providerIds.shipmentId,
      },
      include: { order: true, items: true },
    });
    response.status(201).json({ data: updated });
  }),
);

shippingRouter.post(
  "/returns/:returnRequestId/awb",
  authenticate,
  requirePermission("orders.write"),
  asyncHandler(async (request, response) => {
    const returnRequestId = z.string().uuid().parse(request.params.returnRequestId);
    const input = z
      .object({ courierCompanyId: z.number().int().positive().optional() })
      .parse(request.body ?? {});
    const current = await prisma.returnRequest.findUnique({
      where: { id: returnRequestId },
    });
    if (!current?.providerShipmentId || current.provider !== "SHIPROCKET") {
      throw new HttpError(
        409,
        "RETURN_ORDER_NOT_CREATED",
        "Create the Shiprocket return order before assigning an AWB.",
      );
    }
    if (current.trackingNumber) {
      response.json({ data: current });
      return;
    }
    const awb = await getShiprocketProvider().assignAwb(
      current.providerShipmentId,
      input.courierCompanyId,
    );
    const updated = await prisma.returnRequest.update({
      where: { id: current.id },
      data: {
        trackingNumber: awb.awbCode,
        trackingUrl: `https://shiprocket.co/tracking/${encodeURIComponent(awb.awbCode)}`,
      },
    });
    response.json({ data: updated });
  }),
);

shippingRouter.post(
  "/returns/:returnRequestId/pickup",
  authenticate,
  requirePermission("orders.write"),
  asyncHandler(async (request, response) => {
    const returnRequestId = z.string().uuid().parse(request.params.returnRequestId);
    const input = z
      .object({
        pickupDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional(),
      })
      .parse(request.body ?? {});
    const current = await prisma.returnRequest.findUnique({
      where: { id: returnRequestId },
    });
    if (!current?.providerShipmentId || !current.trackingNumber) {
      throw new HttpError(
        409,
        "RETURN_AWB_REQUIRED",
        "Create the return shipment and assign an AWB before scheduling pickup.",
      );
    }
    if (current.pickupScheduledAt && !input.pickupDate) {
      response.json({ data: current });
      return;
    }
    const pickup = await getShiprocketProvider().schedulePickup(
      current.providerShipmentId,
      input.pickupDate,
    );
    if (pickup.status !== 1) {
      throw new HttpError(
        502,
        "PICKUP_SCHEDULING_FAILED",
        "Shiprocket did not confirm the return pickup request.",
      );
    }
    const updated = await prisma.returnRequest.update({
      where: { id: current.id },
      data: { pickupScheduledAt: safeDate(pickup.scheduledAt) },
    });
    response.json({ data: updated });
  }),
);

shippingRouter.get(
  "/returns/:returnRequestId/track",
  authenticate,
  asyncHandler(async (request, response) => {
    const returnRequestId = z.string().uuid().parse(request.params.returnRequestId);
    const current = await prisma.returnRequest.findUnique({
      where: { id: returnRequestId },
      include: { order: { select: { userId: true } } },
    });
    if (!current?.trackingNumber) {
      throw new HttpError(
        404,
        "RETURN_TRACKING_NOT_FOUND",
        "Return shipment tracking is unavailable.",
      );
    }
    if (
      !request.auth!.permissions.includes("orders.read") &&
      current.userId !== request.auth!.userId
    ) {
      throw new HttpError(
        404,
        "RETURN_TRACKING_NOT_FOUND",
        "Return tracking is unavailable.",
      );
    }
    const tracking = await getShiprocketProvider().trackByAwb(current.trackingNumber);
    const status = mapShiprocketReturnStatus(tracking.currentStatus);
    if (status && current.status === ReturnStatus.APPROVED) {
      await prisma.returnRequest.updateMany({
        where: { id: current.id, status: ReturnStatus.APPROVED },
        data: { status, decidedAt: new Date() },
      });
    }
    const updated = await prisma.returnRequest.findUniqueOrThrow({ where: { id: current.id } });
    response.json({
      data: {
        returnRequest: {
          id: updated.id,
          status: updated.status,
          reason: updated.reason,
          trackingNumber: updated.trackingNumber,
          trackingUrl: updated.trackingUrl,
          pickupScheduledAt: updated.pickupScheduledAt,
        },
        tracking,
      },
    });
  }),
);

shippingRouter.post(
  "/returns/:returnRequestId/cancel",
  authenticate,
  requirePermission("orders.write"),
  asyncHandler(async (request, response) => {
    const returnRequestId = z.string().uuid().parse(request.params.returnRequestId);
    const current = await prisma.returnRequest.findUnique({
      where: { id: returnRequestId },
    });
    if (!current?.providerOrderId || current.provider !== "SHIPROCKET") {
      throw new HttpError(
        404,
        "RETURN_SHIPMENT_NOT_FOUND",
        "Return shipment was not found.",
      );
    }
    if (current.status === ReturnStatus.CANCELLED) {
      response.json({ data: current });
      return;
    }
    if (
      current.status === ReturnStatus.RECEIVED ||
      current.status === ReturnStatus.REFUNDED
    ) {
      throw new HttpError(
        409,
        "RETURN_SHIPMENT_CANNOT_BE_CANCELLED",
        "A received or refunded return shipment cannot be cancelled.",
      );
    }
    await getShiprocketProvider().cancelShipment({
      providerOrderId: current.providerOrderId,
      awb: current.trackingNumber,
    });
    const updated = await prisma.returnRequest.update({
      where: { id: current.id },
      data: { status: ReturnStatus.CANCELLED, decidedAt: new Date() },
    });
    response.json({ data: updated });
  }),
);

shippingRouter.patch(
  "/:id/status",
  authenticate,
  requirePermission("orders.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const status = z.nativeEnum(ShipmentStatus).parse(request.body.status);
    const shipment = await prisma.$transaction(
      async (transaction) => {
        const current = await transaction.shipment.findUniqueOrThrow({
          where: { id },
          include: { order: true },
        });
        const reconcileShipped =
          current.status === ShipmentStatus.SHIPPED &&
          status === ShipmentStatus.SHIPPED &&
          current.order.status === OrderStatus.PROCESSING;
        if (!reconcileShipped && !shipmentTransitions[current.status].includes(status)) {
          throw new HttpError(
            409,
            "INVALID_SHIPMENT_TRANSITION",
            "Shipment cannot transition to this status.",
          );
        }
        if (
          status === ShipmentStatus.SHIPPED &&
          current.order.status !== OrderStatus.PROCESSING
        ) {
          throw new HttpError(
            409,
            "ORDER_NOT_PROCESSING",
            "An order must be processing before it can ship.",
          );
        }
        if (
          status === ShipmentStatus.DELIVERED &&
          current.order.status !== OrderStatus.SHIPPED
        ) {
          throw new HttpError(
            409,
            "ORDER_NOT_SHIPPED",
            "An order must be shipped before it can be delivered.",
          );
        }
        const updated = await applyShipmentStatus(
          transaction,
          current,
          status,
          request.auth!.userId,
        );
        if (updated.status !== status) {
          throw new HttpError(
            409,
            "ORDER_CANNOT_BE_CANCELLED",
            "The order cannot be cancelled in its current state.",
          );
        }
        return updated;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    response.json({ data: shipment });
  }),
);
