import { OrderStatus, PaymentStatus, Prisma, RefundStatus } from "@prisma/client";
import { HttpError } from "./http-error.js";

export async function settleSuccessfulRefund(
  transaction: Prisma.TransactionClient,
  refundId: string,
  actorUserId: string | null,
) {
  const refund = await transaction.refund.findUniqueOrThrow({
    where: { id: refundId },
    include: { payment: true, order: true },
  });
  if (refund.status !== RefundStatus.SUCCEEDED) {
    throw new HttpError(
      409,
      "REFUND_NOT_SUCCEEDED",
      "Only a successful refund can be settled.",
    );
  }

  const [paymentTotals, orderTotals] = await Promise.all([
    transaction.refund.aggregate({
      where: { paymentId: refund.paymentId, status: RefundStatus.SUCCEEDED },
      _sum: { amount: true },
    }),
    transaction.refund.aggregate({
      where: { orderId: refund.orderId, status: RefundStatus.SUCCEEDED },
      _sum: { amount: true },
    }),
  ]);
  const paymentRefunded = paymentTotals._sum.amount ?? new Prisma.Decimal(0);
  const orderRefunded = orderTotals._sum.amount ?? new Prisma.Decimal(0);
  const paymentFullyRefunded = paymentRefunded.greaterThanOrEqualTo(
    refund.payment.amount,
  );
  const paymentStatus = paymentFullyRefunded
    ? PaymentStatus.REFUNDED
    : PaymentStatus.PARTIALLY_REFUNDED;
  if (refund.payment.status !== paymentStatus) {
    await transaction.payment.update({
      where: { id: refund.paymentId },
      data: { status: paymentStatus },
    });
  }

  if (refund.order.status !== OrderStatus.CANCELLED) {
    const orderFullyRefunded = orderRefunded.greaterThanOrEqualTo(
      refund.order.grandTotal,
    );
    const orderStatus = orderFullyRefunded
      ? OrderStatus.REFUNDED
      : OrderStatus.PARTIALLY_REFUNDED;
    if (refund.order.status !== orderStatus) {
      await transaction.order.update({
        where: { id: refund.orderId },
        data: {
          status: orderStatus,
          statusHistory: {
            create: {
              actorUserId,
              previousStatus: refund.order.status,
              status: orderStatus,
              note: `Refund ${refund.id} succeeded.`,
            },
          },
        },
      });
    }
  }

  if (refund.returnRequestId) {
    await transaction.returnRequest.update({
      where: { id: refund.returnRequestId },
      data: { status: "REFUNDED" },
    });
  }
}
