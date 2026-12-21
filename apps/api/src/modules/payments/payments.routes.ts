import { createHash } from "node:crypto";
import { Buffer } from "node:buffer";
import { Router } from "express";
import { PaymentProvider, PaymentStatus, Prisma, RefundStatus } from "@prisma/client";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { routeId } from "../../lib/ids.js";
import { HttpError } from "../../lib/http-error.js";
import { parsePagination } from "../../lib/pagination.js";
import { sendPage } from "../../lib/pagination-response.js";
import { prisma } from "../../lib/prisma.js";
import { settleSuccessfulRefund } from "../../lib/refund-settlement.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";
import { paymentStatusForWebhook, verifyRazorpaySignature } from "./payment-state.js";

type RawBodyRequest = Express.Request & { rawBody?: Buffer };

export const paymentsRouter = Router();

paymentsRouter.get(
  "/config",
  asyncHandler(async (_request, response) => {
    const keyId = process.env.RAZORPAY_KEY_ID;
    if (!keyId) {
      throw new HttpError(
        503,
        "PAYMENT_PROVIDER_NOT_CONFIGURED",
        "Razorpay is not configured.",
      );
    }
    response.setHeader("Cache-Control", "no-store");
    response.json({
      data: { keyId, mode: keyId.startsWith("rzp_test_") ? "test" : "live" },
    });
  }),
);

paymentsRouter.get(
  "/",
  authenticate,
  requirePermission("payments.read"),
  asyncHandler(async (request, response) => {
    const pagination = parsePagination(request.query);
    const query = z.object({
      status: z.nativeEnum(PaymentStatus).optional(),
      provider: z.nativeEnum(PaymentProvider).optional(),
      q: z.string().trim().max(120).optional(),
    }).parse(request.query);
    const where: Prisma.PaymentWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.provider ? { provider: query.provider } : {}),
      ...(query.q ? { OR: [
        { providerOrderId: { contains: query.q, mode: "insensitive" } },
        { providerPaymentId: { contains: query.q, mode: "insensitive" } },
        { order: { orderNumber: { contains: query.q, mode: "insensitive" } } },
        { order: { email: { contains: query.q, mode: "insensitive" } } },
      ] } : {}),
    };
    const [data, total] = await prisma.$transaction([
      prisma.payment.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        include: {
          order: { select: { id: true, orderNumber: true, email: true, status: true, grandTotal: true } },
          refunds: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] },
        },
      }),
      prisma.payment.count({ where }),
    ]);
    response.setHeader("Cache-Control", "no-store");
    sendPage(response, data, total, pagination);
  }),
);

paymentsRouter.get(
  "/manage/capabilities",
  authenticate,
  requirePermission("payments.read"),
  asyncHandler(async (request, response) => {
    response.setHeader("Cache-Control", "no-store");
    response.json({ data: {
      canRefund: request.auth!.permissions.includes("orders.write"),
      canRecordCod: request.auth!.permissions.includes("payments.record"),
    } });
  }),
);

paymentsRouter.post(
  "/:id/cod-collection",
  authenticate,
  requirePermission("payments.read", "payments.record"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const { reference } = z.object({ reference: z.string().trim().min(3).max(120) }).strict().parse(request.body);
    const result = await prisma.$transaction(async (transaction) => {
      const payment = await transaction.payment.findUnique({
        where: { id },
        include: { order: { select: { status: true, grandTotal: true } } },
      });
      if (!payment) throw new HttpError(404, "PAYMENT_NOT_FOUND", "Payment was not found.");
      if (payment.provider !== PaymentProvider.COD || payment.status !== PaymentStatus.PENDING ||
          payment.order.status !== "DELIVERED" || !payment.amount.equals(payment.order.grandTotal)) {
        throw new HttpError(409, "COD_COLLECTION_NOT_ALLOWED", "Only the full pending COD amount for a delivered order can be recorded.");
      }
      const updated = await transaction.payment.updateMany({
        where: { id, provider: PaymentProvider.COD, status: PaymentStatus.PENDING, amount: payment.amount, order: { status: "DELIVERED", grandTotal: payment.order.grandTotal } },
        data: { status: PaymentStatus.CAPTURED },
      });
      if (updated.count !== 1) throw new HttpError(409, "COD_COLLECTION_CHANGED", "Payment or order changed. Refresh and check its status.");
      await transaction.auditLog.create({ data: {
        actorUserId: request.auth!.userId,
        action: "payment.cod_collection.record",
        entityType: "Payment",
        entityId: id,
        requestId: request.header("x-request-id"),
        after: { reference, amount: payment.amount.toFixed(2), currency: payment.currency },
      } });
      return transaction.payment.findUniqueOrThrow({ where: { id } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    response.json({ data: result });
  }),
);

paymentsRouter.post(
  "/orders/:orderId",
  authenticate,
  asyncHandler(async (request, response) => {
    const orderId = routeId(request, "orderId");
    const input = z
      .object({
        provider: z.enum(["RAZORPAY", "COD", "BANK_TRANSFER"]),
        idempotencyKey: z.string().trim().min(16).max(128),
      })
      .parse(request.body);
    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order) throw new HttpError(404, "ORDER_NOT_FOUND", "Order was not found.");
    if (
      order.userId !== request.auth!.userId &&
      !request.auth!.permissions.includes("orders.write")
    ) {
      throw new HttpError(403, "FORBIDDEN", "You cannot pay for this order.");
    }
    if (
      (input.provider === PaymentProvider.COD && order.checkoutProvider !== PaymentProvider.COD) ||
      (order.checkoutProvider === PaymentProvider.COD && input.provider !== PaymentProvider.COD)
    ) {
      throw new HttpError(409, "PAYMENT_METHOD_MISMATCH", "This order was not created for the selected payment method.");
    }
    const existing = await prisma.payment.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existing) {
      if (existing.orderId !== orderId || existing.provider !== input.provider) {
        throw new HttpError(
          409,
          "IDEMPOTENCY_CONFLICT",
          "The idempotency key is already associated with a different payment.",
        );
      }
      if (
        existing.provider !== PaymentProvider.RAZORPAY ||
        existing.status !== PaymentStatus.PENDING ||
        existing.providerOrderId
      ) {
        response.json({ data: existing });
        return;
      }
      if (existing.failureCode === "RAZORPAY_OUTCOME_UNKNOWN") {
        response.json({ data: existing });
        return;
      }
    }
    if (order.status !== "PENDING") {
      throw new HttpError(
        409,
        "ORDER_NOT_PAYABLE",
        "This order is not awaiting payment.",
      );
    }

    const keyId = process.env.RAZORPAY_KEY_ID;
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (input.provider === PaymentProvider.RAZORPAY) {
      if (!keyId || !keySecret) {
        throw new HttpError(
          503,
          "PAYMENT_PROVIDER_NOT_CONFIGURED",
          "Razorpay credentials are not configured.",
        );
      }
      if (order.currency !== "INR") {
        throw new HttpError(
          400,
          "UNSUPPORTED_CURRENCY",
          "Razorpay checkout currently supports INR orders only.",
        );
      }
    }

    const payment =
      existing ??
      (await prisma.$transaction(
        async (transaction) => {
          const currentOrder = await transaction.order.findUniqueOrThrow({
            where: { id: orderId },
          });
          if (currentOrder.status !== "PENDING") {
            throw new HttpError(
              409,
              "ORDER_NOT_PAYABLE",
              "This order is not awaiting payment.",
            );
          }
          const activePayment = await transaction.payment.findFirst({
            where: {
              orderId,
              status: {
                in: [
                  PaymentStatus.PENDING,
                  PaymentStatus.AUTHORIZED,
                  PaymentStatus.CAPTURED,
                ],
              },
            },
            select: { id: true },
          });
          if (activePayment) {
            throw new HttpError(
              409,
              "PAYMENT_ALREADY_STARTED",
              "A payment is already in progress for this order.",
            );
          }
          const created = await transaction.payment.create({
            data: {
              orderId,
              provider: input.provider,
              status: PaymentStatus.PENDING,
              amount: order.grandTotal,
              currency: order.currency,
              idempotencyKey: input.idempotencyKey,
            },
          });
          if (input.provider === PaymentProvider.COD) {
            await transaction.order.update({
              where: { id: order.id },
              data: {
                status: "CONFIRMED",
                statusHistory: {
                  create: {
                    actorUserId: request.auth!.userId,
                    previousStatus: currentOrder.status,
                    status: "CONFIRMED",
                    note: "Cash on delivery selected.",
                  },
                },
              },
            });
            await transaction.couponRedemption.updateMany({
              where: { orderId, status: "RESERVED" },
              data: { status: "APPLIED" },
            });
          }
          return created;
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      ));

    if (input.provider !== PaymentProvider.RAZORPAY) {
      response.status(201).json({ data: payment });
      return;
    }

    let gatewayResponse: Response;
    try {
      gatewayResponse = await fetch("https://api.razorpay.com/v1/orders", {
        method: "POST",
        headers: {
          authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          amount: new Prisma.Decimal(order.grandTotal)
            .mul(100)
            .toDecimalPlaces(0)
            .toNumber(),
          currency: order.currency,
          receipt: payment.id,
          notes: { orderNumber: order.orderNumber },
        }),
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      await prisma.payment.update({
        where: { id: payment.id },
        data: { failureCode: "RAZORPAY_OUTCOME_UNKNOWN" },
      });
      throw new HttpError(
        502,
        "PAYMENT_PROVIDER_UNAVAILABLE",
        "Razorpay's response is uncertain. Check payment status before retrying.",
      );
    }
    const gatewayBody: unknown = await gatewayResponse.json().catch(() => null);
    const gatewayOrder = z
      .object({ id: z.string(), amount: z.number().int(), currency: z.string() })
      .safeParse(gatewayBody);
    const expectedAmount = new Prisma.Decimal(order.grandTotal).mul(100).toNumber();
    if (!gatewayResponse.ok || !gatewayOrder.success) {
      const outcomeUnknown =
        gatewayResponse.status >= 500 || (gatewayResponse.ok && !gatewayOrder.success);
      await prisma.payment.update({
        where: { id: payment.id },
        data: outcomeUnknown
          ? { failureCode: "RAZORPAY_OUTCOME_UNKNOWN" }
          : {
              status: PaymentStatus.FAILED,
              failureCode: "RAZORPAY_ORDER_REJECTED",
            },
      });
      throw new HttpError(
        502,
        "PAYMENT_PROVIDER_ERROR",
        outcomeUnknown
          ? "Razorpay's response is uncertain. Check payment status before retrying."
          : "Razorpay rejected the checkout order.",
      );
    }
    if (
      gatewayOrder.data.amount !== expectedAmount ||
      gatewayOrder.data.currency !== order.currency
    ) {
      await prisma.payment.update({
        where: { id: payment.id },
        data: {
          status: PaymentStatus.FAILED,
          failureCode: "RAZORPAY_ORDER_MISMATCH",
        },
      });
      throw new HttpError(
        502,
        "PAYMENT_PROVIDER_ERROR",
        "Razorpay did not create a matching checkout order.",
      );
    }
    const updatedPayment = await prisma.payment.update({
      where: { id: payment.id },
      data: { providerOrderId: gatewayOrder.data.id },
    });
    response.status(201).json({ data: updatedPayment });
  }),
);

paymentsRouter.post(
  "/verify",
  authenticate,
  asyncHandler(async (request, response) => {
    const input = z
      .object({
        razorpay_order_id: z.string().min(1).max(160),
        razorpay_payment_id: z.string().min(1).max(160),
        razorpay_signature: z.string().regex(/^[a-f0-9]{64}$/i),
      })
      .parse(request.body);
    const keySecret = process.env.RAZORPAY_KEY_SECRET;
    if (!keySecret) {
      throw new HttpError(
        503,
        "PAYMENT_PROVIDER_NOT_CONFIGURED",
        "Razorpay credentials are not configured.",
      );
    }
    if (
      !verifyRazorpaySignature(
        `${input.razorpay_order_id}|${input.razorpay_payment_id}`,
        input.razorpay_signature,
        keySecret,
      )
    ) {
      throw new HttpError(
        400,
        "INVALID_PAYMENT_SIGNATURE",
        "Payment verification failed.",
      );
    }
    const isAdmin = request.auth!.permissions.includes("orders.write");
    const payment = await prisma.payment.findFirst({
      where: {
        provider: PaymentProvider.RAZORPAY,
        providerOrderId: input.razorpay_order_id,
        ...(isAdmin ? {} : { order: { userId: request.auth!.userId } }),
      },
    });
    if (!payment) {
      throw new HttpError(
        404,
        "PAYMENT_NOT_FOUND",
        "Payment was not found for this account.",
      );
    }
    if (
      payment.providerPaymentId &&
      payment.providerPaymentId !== input.razorpay_payment_id
    ) {
      throw new HttpError(
        409,
        "PAYMENT_ID_CONFLICT",
        "A different provider payment is already linked.",
      );
    }
    const updated =
      payment.status === PaymentStatus.CAPTURED
        ? payment
        : await prisma.payment.update({
            where: { id: payment.id },
            data: {
              providerPaymentId: input.razorpay_payment_id,
              signatureVerifiedAt: new Date(),
              status: PaymentStatus.AUTHORIZED,
            },
          });
    response.json({ data: updated });
  }),
);

paymentsRouter.post(
  "/webhook/razorpay",
  asyncHandler(async (request, response) => {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    const rawBody = (request as RawBodyRequest).rawBody;
    const signature = request.header("x-razorpay-signature");
    if (!secret || !rawBody || !signature) {
      throw new HttpError(
        400,
        "INVALID_WEBHOOK",
        "The payment webhook is not configured or is malformed.",
      );
    }
    if (!verifyRazorpaySignature(rawBody, signature, secret)) {
      throw new HttpError(
        401,
        "INVALID_WEBHOOK_SIGNATURE",
        "Payment webhook signature is invalid.",
      );
    }

    const payloadSchema = z.object({
      event: z.string(),
      payload: z
        .object({
          payment: z
            .object({
              entity: z
                .object({
                  id: z.string().optional(),
                  order_id: z.string().optional(),
                  amount: z.number().optional(),
                  currency: z.string().optional(),
                  status: z.string().optional(),
                })
                .optional(),
            })
            .optional(),
          refund: z
            .object({
              entity: z.object({
                id: z.string(),
                status: z.string(),
                receipt: z.string().max(40).optional(),
                amount: z.number().optional(),
                currency: z.string().optional(),
              }),
            })
            .optional(),
        })
        .optional(),
    });
    const payload = payloadSchema.parse(request.body);
    const suppliedEventId = request.header("x-razorpay-event-id");
    const eventId =
      suppliedEventId?.trim() || createHash("sha256").update(rawBody).digest("hex");
    const payloadHash = createHash("sha256").update(rawBody).digest("hex");

    try {
      await prisma.$transaction(async (transaction) => {
        const event = await transaction.paymentEvent.create({
          data: {
            provider: "RAZORPAY",
            providerEventId: eventId,
            payloadHash,
          },
        });
        let linkedPaymentId: string | null = null;

        const entity = payload.payload?.payment?.entity;
        if (entity?.id || entity?.order_id) {
          if (
            payload.event === "payment.captured" &&
            (entity.amount === undefined || entity.currency === undefined)
          ) {
            throw new HttpError(
              400,
              "INVALID_WEBHOOK",
              "Captured payment webhook is missing amount or currency.",
            );
          }
          const payment = await transaction.payment.findFirst({
            where: {
              provider: PaymentProvider.RAZORPAY,
              OR: [
                ...(entity.id ? [{ providerPaymentId: entity.id }] : []),
                ...(entity.order_id ? [{ providerOrderId: entity.order_id }] : []),
              ],
            },
          });
          if (!payment && payload.event.startsWith("payment.")) {
            throw new HttpError(
              404,
              "PAYMENT_NOT_FOUND",
              "The webhook payment has not been created yet.",
            );
          }
          if (payment) {
            linkedPaymentId = payment.id;
            if (
              payload.event === "payment.captured" &&
              entity.amount !== undefined &&
              (payment.amount.mul(100).toNumber() !== entity.amount ||
                (entity.currency !== undefined && entity.currency !== payment.currency))
            ) {
              throw new HttpError(
                409,
                "PAYMENT_AMOUNT_MISMATCH",
                "Webhook payment amount does not match the order.",
              );
            }
            const paymentStatus = paymentStatusForWebhook(
              payment.status,
              payload.event,
            );
            if (paymentStatus) {
              if (
                entity.id &&
                payment.providerPaymentId &&
                payment.providerPaymentId !== entity.id
              ) {
                throw new HttpError(
                  409,
                  "PAYMENT_ID_CONFLICT",
                  "The webhook provider payment ID does not match.",
                );
              }
              await transaction.payment.update({
                where: { id: payment.id },
                data: {
                  status: paymentStatus,
                  ...(entity.id ? { providerPaymentId: entity.id } : {}),
                },
              });
              if (paymentStatus === PaymentStatus.CAPTURED) {
                const order = await transaction.order.findUniqueOrThrow({
                  where: { id: payment.orderId },
                });
                if (order.status === "PENDING") {
                  await transaction.order.update({
                    where: { id: order.id },
                    data: {
                      status: "CONFIRMED",
                      statusHistory: {
                        create: {
                          previousStatus: order.status,
                          status: "CONFIRMED",
                          note: "Payment captured by Razorpay.",
                        },
                      },
                    },
                  });
                }
                await transaction.couponRedemption.updateMany({
                  where: { orderId: payment.orderId, status: "RESERVED" },
                  data: { status: "APPLIED" },
                });
              }
            }
          }
        }

        const refundEntity = payload.payload?.refund?.entity;
        if (refundEntity) {
          const receiptId = z.string().uuid().safeParse(refundEntity.receipt);
          const refund = await transaction.refund.findFirst({
            where: {
              OR: [
                { providerRefundId: refundEntity.id },
                ...(receiptId.success ? [{ id: receiptId.data }] : []),
              ],
            },
            select: {
              id: true,
              paymentId: true,
              providerRefundId: true,
              amount: true,
              currency: true,
            },
          });
          if (
            refund &&
            ((refund.providerRefundId && refund.providerRefundId !== refundEntity.id) ||
              (refundEntity.amount !== undefined &&
                refund.amount.mul(100).toNumber() !== refundEntity.amount) ||
              (refundEntity.currency !== undefined &&
                refund.currency !== refundEntity.currency))
          ) {
            throw new HttpError(
              409,
              "REFUND_DETAILS_MISMATCH",
              "Webhook refund details do not match the recorded refund.",
            );
          }
          if (refund) linkedPaymentId = refund.paymentId;
          if (refund) {
            await transaction.$queryRaw`SELECT id FROM payments WHERE id = ${refund.paymentId}::uuid FOR UPDATE`;
          }
          const updatedRefund = await transaction.refund.updateMany({
            where: {
              ...(refund ? { id: refund.id } : { providerRefundId: refundEntity.id }),
              status: { in: [RefundStatus.PENDING, RefundStatus.PROCESSING] },
            },
            data: {
              providerRefundId: refundEntity.id,
              status:
                refundEntity.status === "processed"
                  ? "SUCCEEDED"
                  : refundEntity.status === "failed"
                    ? "FAILED"
                    : "PROCESSING",
              ...(refundEntity.status === "processed"
                ? { processedAt: new Date() }
                : {}),
            },
          });
          if (updatedRefund.count > 0 && refundEntity.status === "processed") {
            if (refund) {
              await settleSuccessfulRefund(transaction, refund.id, null);
            }
          }
        }
        await transaction.paymentEvent.update({
          where: { id: event.id },
          data: {
            paymentId: linkedPaymentId,
            processedAt: new Date(),
          },
        });
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        const existingEvent = await prisma.paymentEvent.findUnique({
          where: {
            provider_providerEventId: {
              provider: "RAZORPAY",
              providerEventId: eventId,
            },
          },
        });
        if (existingEvent?.payloadHash !== payloadHash) {
          throw new HttpError(
            409,
            "WEBHOOK_EVENT_ID_CONFLICT",
            "The webhook event ID was reused with a different payload.",
          );
        }
        response.json({ data: { received: true, duplicate: true } });
        return;
      }
      throw error;
    }
    response.json({ data: { received: true } });
  }),
);

paymentsRouter.get(
  "/:id",
  authenticate,
  asyncHandler(async (request, response) => {
    const payment = await prisma.payment.findUnique({
      where: { id: routeId(request) },
      include: { order: true, refunds: true, events: true },
    });
    if (!payment)
      throw new HttpError(404, "PAYMENT_NOT_FOUND", "Payment was not found.");
    if (
      payment.order.userId !== request.auth!.userId &&
      !request.auth!.permissions.includes("payments.read")
    ) {
      throw new HttpError(403, "FORBIDDEN", "You cannot view this payment.");
    }
    response.json({ data: payment });
  }),
);
