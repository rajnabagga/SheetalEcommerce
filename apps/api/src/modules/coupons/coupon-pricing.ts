import { Prisma } from "@prisma/client";
import { HttpError } from "../../lib/http-error.js";

export type CouponRule = {
  type: "PERCENTAGE" | "FIXED_AMOUNT" | "BUY_ONE_GET_ONE";
  value: Prisma.Decimal;
  maximumDiscount: Prisma.Decimal | null;
  minimumSubtotal: Prisma.Decimal | null;
  scope: "ALL" | "CATEGORY";
  categoryIds: string[];
  paymentMode: "BOTH" | "PREPAID" | "COD";
};

export type CouponLine = {
  unitPrice: Prisma.Decimal;
  quantity: number;
  categoryIds: string[];
};

export type CouponPaymentMethod = "RAZORPAY" | "COD" | undefined;

const notApplicable = (message: string) =>
  new HttpError(400, "COUPON_NOT_APPLICABLE", message);

export function calculateCouponDiscount(
  coupon: CouponRule,
  lines: CouponLine[],
  paymentMethod?: CouponPaymentMethod,
) {
  const subtotal = lines.reduce(
    (sum, line) => sum.add(line.unitPrice.mul(line.quantity)),
    new Prisma.Decimal(0),
  );
  if (coupon.minimumSubtotal && subtotal.lessThan(coupon.minimumSubtotal)) {
    throw new HttpError(
      400,
      "MINIMUM_SUBTOTAL_NOT_MET",
      `Add items worth ₹${coupon.minimumSubtotal.toString()} or more to use this coupon.`,
    );
  }
  if (paymentMethod) {
    if (coupon.paymentMode === "PREPAID" && paymentMethod === "COD") {
      throw notApplicable("This coupon is valid only on prepaid orders.");
    }
    if (coupon.paymentMode === "COD" && paymentMethod !== "COD") {
      throw notApplicable("This coupon is valid only on cash on delivery orders.");
    }
  }
  const eligible =
    coupon.scope === "ALL"
      ? lines
      : lines.filter((line) =>
          line.categoryIds.some((id) => coupon.categoryIds.includes(id)),
        );
  if (!eligible.length) {
    throw notApplicable("This coupon does not apply to the products in your cart.");
  }
  const eligibleSubtotal = eligible.reduce(
    (sum, line) => sum.add(line.unitPrice.mul(line.quantity)),
    new Prisma.Decimal(0),
  );

  let raw: Prisma.Decimal;
  if (coupon.type === "BUY_ONE_GET_ONE") {
    const unitPrices = eligible
      .flatMap((line) => Array.from({ length: line.quantity }, () => line.unitPrice))
      .sort((a, b) => b.comparedTo(a));
    if (unitPrices.length < 2) {
      throw notApplicable("Add at least two eligible items to get one free.");
    }
    raw = unitPrices
      .slice(unitPrices.length - Math.floor(unitPrices.length / 2))
      .reduce((sum, price) => sum.add(price), new Prisma.Decimal(0));
  } else if (coupon.type === "PERCENTAGE") {
    raw = eligibleSubtotal
      .mul(coupon.value)
      .div(100)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  } else {
    raw = coupon.value;
  }
  const capped =
    coupon.maximumDiscount && raw.greaterThan(coupon.maximumDiscount)
      ? coupon.maximumDiscount
      : raw;
  return capped.greaterThan(eligibleSubtotal) ? eligibleSubtotal : capped;
}

export function couponWindowStatus(coupon: {
  isActive: boolean;
  startsAt: Date | null;
  endsAt: Date | null;
}) {
  const now = new Date();
  if (!coupon.isActive) return "INACTIVE" as const;
  if (coupon.endsAt && coupon.endsAt < now) return "EXPIRED" as const;
  if (coupon.startsAt && coupon.startsAt > now) return "SCHEDULED" as const;
  return "LIVE" as const;
}
