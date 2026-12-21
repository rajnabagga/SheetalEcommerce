import { Buffer } from "node:buffer";
import { Router } from "express";
import { Prisma, RefundStatus } from "@prisma/client";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { routeId } from "../../lib/ids.js";
import { HttpError } from "../../lib/http-error.js";
import { parsePagination } from "../../lib/pagination.js";
import { sendPage } from "../../lib/pagination-response.js";
import { prisma } from "../../lib/prisma.js";
import { settleSuccessfulRefund } from "../../lib/refund-settlement.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";

export const refundsRouter = Router();

refundsRouter.get(
  "/",
  authenticate,
  requirePermission("orders.read"),
  asyncHandler(async (request, response) => {
    const pagination = parsePagination(request.query);
    const status = z.nativeEnum(RefundStatus).optional().parse(request.query.status);
    const where = status ? { status } : {};
    const [data, total] = await prisma.$transaction([
      prisma.refund.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { createdAt: "desc" },
        include: { order: true, payment: true, returnRequest: true },
      }),
      prisma.refund.count({ where }),
    ]);
    sendPage(response, data, total, pagination);
  }),
);

refundsRouter.post(
  "/",
  authenticate,
  requirePermission("orders.write"),
  asyncHandler(async (request, response) => {
    const input = z
      .object({
        paymentId: z.string().uuid(),
        amount: z.number().finite().positive().max(9999999999.99)
          .refine((value) => new Prisma.Decimal(value).decimalPlaces() <= 2, "Amount must have at most two decimal places."),
        reason: z.string().trim().max(500).optional(),
        returnRequestId: z.string().uuid().optional(),
        idempotencyKey: z.string().trim().min(16).max(128),
      })
      .parse(request.body);
    const amount = new Prisma.Decimal(input.amount);
    const reservation = await prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT id FROM payments WHERE id = ${input.paymentId}::uuid FOR UPDATE`;
      const idempotent = await transaction.refund.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
      });
      if (idempotent) {
        if (idempotent.paymentId !== input.paymentId || !idempotent.amount.equals(amount) ||
            idempotent.returnRequestId !== (input.returnRequestId ?? null) ||
            idempotent.reason !== (input.reason ?? null)) {
          throw new HttpError(409, "IDEMPOTENCY_CONFLICT", "The refund key is already associated with a different request.");
        }
        return { kind: "existing" as const, refund: idempotent };
      }

      const payment = await transaction.payment.findUnique({
        where: { id: input.paymentId }, include: { order: true },
      });
      if (!payment || !["CAPTURED", "PARTIALLY_REFUNDED"].includes(payment.status)) {
        throw new HttpError(409, "PAYMENT_NOT_REFUNDABLE", "A captured payment is required for a refund.");
      }
      if (input.returnRequestId) {
        await transaction.$queryRaw`SELECT id FROM returns WHERE id = ${input.returnRequestId}::uuid FOR UPDATE`;
        const returnRequest = await transaction.returnRequest.findFirst({
          where: { id: input.returnRequestId, orderId: payment.orderId, status: { in: ["APPROVED", "RECEIVED"] } },
          select: { id: true },
        });
        if (!returnRequest) throw new HttpError(400, "INVALID_RETURN_REQUEST", "The return request must belong to this order and be approved.");
        const existingReturnRefund = await transaction.refund.findFirst({
          where: { returnRequestId: input.returnRequestId, status: { in: [RefundStatus.PENDING, RefundStatus.PROCESSING, RefundStatus.SUCCEEDED] } },
          select: { id: true },
        });
        if (existingReturnRefund) throw new HttpError(409, "RETURN_REFUND_EXISTS", "This return already has a pending, processing or successful refund.");
      }
      const priorRefunds = await transaction.refund.aggregate({
        where: { paymentId: payment.id, status: { in: [RefundStatus.PENDING, RefundStatus.PROCESSING, RefundStatus.SUCCEEDED] } },
        _sum: { amount: true },
      });
      const remaining = payment.amount.sub(priorRefunds._sum.amount ?? new Prisma.Decimal(0));
      if (amount.greaterThan(remaining)) {
        throw new HttpError(409, "REFUND_AMOUNT_EXCEEDED", "Refund amount exceeds the remaining captured amount.");
      }
      const refund = await transaction.refund.create({
        data: {
          orderId: payment.orderId,
          paymentId: payment.id,
          returnRequestId: input.returnRequestId,
          amount,
          currency: payment.currency,
          status: payment.provider === "RAZORPAY" ? RefundStatus.PROCESSING : RefundStatus.PENDING,
          reason: input.reason,
          idempotencyKey: input.idempotencyKey,
        },
      });
      await transaction.auditLog.create({ data: {
        actorUserId: request.auth!.userId, action: "refund.create", entityType: "Refund",
        entityId: refund.id, requestId: request.header("x-request-id"),
        after: { paymentId: payment.id, amount: amount.toFixed(2), currency: payment.currency, reason: input.reason ?? null },
      } });
      return { kind: "created" as const, payment, refund };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if (reservation.kind === "existing") {
      response.json({ data: reservation.refund });
      return;
    }
    const { payment, refund } = reservation;

    if (payment.provider === "RAZORPAY") {
      const keyId = process.env.RAZORPAY_KEY_ID;
      const keySecret = process.env.RAZORPAY_KEY_SECRET;
      if (!keyId || !keySecret || !payment.providerPaymentId) {
        await prisma.refund.updateMany({
          where: { id: refund.id, status: RefundStatus.PROCESSING },
          data: { status: RefundStatus.FAILED },
        });
        throw new HttpError(
          503,
          "PAYMENT_PROVIDER_NOT_CONFIGURED",
          "Razorpay refund credentials are not configured.",
        );
      }
      let gatewayResponse: Response;
      try {
        gatewayResponse = await fetch(
          `https://api.razorpay.com/v1/payments/${encodeURIComponent(payment.providerPaymentId)}/refund`,
          {
            method: "POST",
            headers: {
              authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString("base64")}`,
              "content-type": "application/json",
            },
            body: JSON.stringify({
              amount: amount.mul(100).toDecimalPlaces(0).toNumber(),
              receipt: refund.id,
              notes: {
                orderNumber: payment.order.orderNumber,
                reason: input.reason ?? "Customer refund",
              },
            }),
            signal: AbortSignal.timeout(10_000),
          },
        );
      } catch {
        throw new HttpError(
          502,
          "PAYMENT_PROVIDER_UNAVAILABLE",
          "Razorpay's refund response is uncertain. Check refund status before retrying.",
        );
      }

      const gatewayBody: unknown = await gatewayResponse.json().catch(() => null);
      const parsed = z
        .object({ id: z.string(), status: z.string() })
        .safeParse(gatewayBody);
      if (!gatewayResponse.ok || !parsed.success) {
        const definitivelyRejected =
          !gatewayResponse.ok &&
          [400, 401, 403, 404, 422].includes(gatewayResponse.status);
        if (definitivelyRejected) {
          await prisma.refund.updateMany({
            where: { id: refund.id, status: RefundStatus.PROCESSING },
            data: { status: RefundStatus.FAILED },
          });
        }
        throw new HttpError(
          502,
          "PAYMENT_PROVIDER_ERROR",
          definitivelyRejected
            ? "Razorpay rejected the refund request."
            : "Razorpay's refund response is uncertain. Check refund status before retrying.",
        );
      }
      const updated = await prisma.$transaction(async (transaction) => {
        await transaction.$queryRaw`SELECT id FROM payments WHERE id = ${payment.id}::uuid FOR UPDATE`;
        const changed = await transaction.refund.updateMany({
          where: { id: refund.id, status: { in: [RefundStatus.PENDING, RefundStatus.PROCESSING] } },
          data: {
            providerRefundId: parsed.data.id,
            status:
              parsed.data.status === "processed"
                ? RefundStatus.SUCCEEDED
                : RefundStatus.PROCESSING,
            processedAt: parsed.data.status === "processed" ? new Date() : null,
          },
        });
        const result = await transaction.refund.findUniqueOrThrow({ where: { id: refund.id } });
        if (changed.count === 1 && result.status === RefundStatus.SUCCEEDED) {
          await settleSuccessfulRefund(transaction, result.id, request.auth!.userId);
        }
        return result;
      });
      response.status(201).json({ data: updated });
      return;
    }

    response.status(201).json({ data: refund });
  }),
);

refundsRouter.patch(
  "/:id/status",
  authenticate,
  requirePermission("orders.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const status = z
      .enum(["SUCCEEDED", "FAILED", "CANCELLED"])
      .parse(request.body.status);
    const updated = await prisma.$transaction(async (transaction) => {
      const current = await transaction.refund.findUniqueOrThrow({
        where: { id },
        include: { payment: true },
      });
      if (
        current.status !== RefundStatus.PENDING &&
        current.status !== RefundStatus.PROCESSING
      ) {
        throw new HttpError(
          409,
          "INVALID_REFUND_TRANSITION",
          "This refund is already finalized.",
        );
      }
      if (current.payment.provider === "RAZORPAY") {
        throw new HttpError(
          409,
          "PROVIDER_REFUND_REQUIRES_WEBHOOK",
          "Razorpay refund status is finalized by the verified provider webhook.",
        );
      }
      const changed = await transaction.refund.updateMany({
        where: { id, status: { in: [RefundStatus.PENDING, RefundStatus.PROCESSING] } },
        data: {
          status,
          processedAt: status === "SUCCEEDED" ? new Date() : null,
        },
      });
      if (changed.count !== 1) throw new HttpError(409, "INVALID_REFUND_TRANSITION", "This refund is already finalized.");
      const refund = await transaction.refund.findUniqueOrThrow({ where: { id } });
      await transaction.auditLog.create({ data: {
        actorUserId: request.auth!.userId, action: "refund.status.record",
        entityType: "Refund", entityId: id, requestId: request.header("x-request-id"),
        before: { status: current.status }, after: { status },
      } });
      if (status === "SUCCEEDED") {
        await settleSuccessfulRefund(transaction, refund.id, request.auth!.userId);
      }
      return refund;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    response.json({ data: updated });
  }),
);
