import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { PaymentStatus } from "@prisma/client";
import { test } from "node:test";
import { paymentStatusForWebhook, verifyRazorpaySignature } from "./payment-state.js";

test("validates checkout and webhook HMAC signatures", () => {
  const secret = "razorpay-test-secret";
  const payload = "order_test_123|pay_test_456";
  const signature = createHmac("sha256", secret).update(payload).digest("hex");

  assert.equal(verifyRazorpaySignature(payload, signature, secret), true);
  assert.equal(verifyRazorpaySignature(payload, "0".repeat(64), secret), false);
  assert.equal(verifyRazorpaySignature(payload, "not-a-signature", secret), false);
  assert.equal(verifyRazorpaySignature(payload, signature, undefined), false);
});

test("a captured event confirms a pending payment", () => {
  assert.equal(
    paymentStatusForWebhook(PaymentStatus.PENDING, "payment.captured"),
    PaymentStatus.CAPTURED,
  );
});

test("a failed event marks an unconfirmed payment failed", () => {
  assert.equal(
    paymentStatusForWebhook(PaymentStatus.PENDING, "payment.failed"),
    PaymentStatus.FAILED,
  );
});

test("a later captured event can reconcile a previously failed attempt", () => {
  assert.equal(
    paymentStatusForWebhook(PaymentStatus.FAILED, "payment.captured"),
    PaymentStatus.CAPTURED,
  );
});

test("duplicate or stale provider events do not downgrade a final payment", () => {
  assert.equal(
    paymentStatusForWebhook(PaymentStatus.CAPTURED, "payment.captured"),
    null,
  );
  assert.equal(paymentStatusForWebhook(PaymentStatus.FAILED, "payment.failed"), null);
  assert.equal(
    paymentStatusForWebhook(PaymentStatus.PARTIALLY_REFUNDED, "payment.captured"),
    null,
  );
});
