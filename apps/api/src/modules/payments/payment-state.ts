import { createHmac, timingSafeEqual } from "node:crypto";
import { PaymentStatus } from "@prisma/client";

export function verifyRazorpaySignature(
  payload: string | Buffer,
  signature: string | undefined,
  secret: string | undefined,
) {
  if (!signature || !secret || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = createHmac("sha256", secret).update(payload).digest();
  const received = Buffer.from(signature, "hex");
  return expected.length === received.length && timingSafeEqual(expected, received);
}

export function paymentStatusForWebhook(
  current: PaymentStatus,
  event: string,
): PaymentStatus | null {
  if (event === "payment.captured") {
    return current === PaymentStatus.PENDING ||
      current === PaymentStatus.AUTHORIZED ||
      current === PaymentStatus.FAILED
      ? PaymentStatus.CAPTURED
      : null;
  }
  if (
    event === "payment.failed" &&
    (current === PaymentStatus.PENDING || current === PaymentStatus.AUTHORIZED)
  ) {
    return PaymentStatus.FAILED;
  }
  if (event === "payment.authorized" && current === PaymentStatus.PENDING) {
    return PaymentStatus.AUTHORIZED;
  }
  return null;
}
