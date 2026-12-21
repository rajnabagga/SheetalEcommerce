import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "@prisma/client";
import { calculateCouponDiscount, type CouponRule } from "./coupon-pricing.js";

const dec = (value: number) => new Prisma.Decimal(value);
const rule = (overrides: Partial<CouponRule>): CouponRule => ({
  type: "PERCENTAGE",
  value: dec(10),
  maximumDiscount: null,
  minimumSubtotal: null,
  scope: "ALL",
  categoryIds: [],
  paymentMode: "BOTH",
  ...overrides,
});
const line = (price: number, quantity: number, categoryIds: string[] = []) => ({
  unitPrice: dec(price),
  quantity,
  categoryIds,
});

test("BOGO makes the cheapest half of eligible units free", () => {
  const discount = calculateCouponDiscount(rule({ type: "BUY_ONE_GET_ONE" }), [
    line(1000, 1),
    line(400, 2),
  ]);
  assert.equal(discount.toString(), "400");
});

test("BOGO needs two eligible units", () => {
  assert.throws(
    () => calculateCouponDiscount(rule({ type: "BUY_ONE_GET_ONE" }), [line(500, 1)]),
    /at least two/,
  );
});

test("category coupons discount only eligible lines", () => {
  const discount = calculateCouponDiscount(
    rule({ scope: "CATEGORY", categoryIds: ["a"], value: dec(50) }),
    [line(1000, 1, ["a"]), line(1000, 1, ["b"])],
  );
  assert.equal(discount.toString(), "500");
  assert.throws(
    () =>
      calculateCouponDiscount(rule({ scope: "CATEGORY", categoryIds: ["a"] }), [
        line(1000, 1, ["b"]),
      ]),
    /does not apply/,
  );
});

test("payment mode and minimum cart value are enforced", () => {
  assert.throws(
    () =>
      calculateCouponDiscount(rule({ paymentMode: "PREPAID" }), [line(500, 1)], "COD"),
    /prepaid/,
  );
  assert.throws(
    () => calculateCouponDiscount(rule({ minimumSubtotal: dec(1000) }), [line(500, 1)]),
    /₹1000/,
  );
  assert.equal(
    calculateCouponDiscount(
      rule({ maximumDiscount: dec(30) }),
      [line(500, 1)],
      "RAZORPAY",
    ).toString(),
    "30",
  );
});
