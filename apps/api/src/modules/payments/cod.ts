import { PaymentProvider, PaymentStatus, type Prisma } from "@prisma/client";

export async function cancelPendingCodPayment(transaction: Prisma.TransactionClient, orderId: string) {
  await transaction.payment.updateMany({
    where: { orderId, provider: PaymentProvider.COD, status: PaymentStatus.PENDING },
    data: { status: PaymentStatus.CANCELLED },
  });
}
