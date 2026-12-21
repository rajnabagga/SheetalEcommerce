"use client";

import { useEffect, useState } from "react";
import { z } from "zod";
import { getCartItemKey, type CartItem } from "@/lib/cart-store";
import { calculateCartTotals } from "@/lib/cart-totals";
import { formatPrice } from "@/lib/products";
import { apiGet } from "@/lib/storefront-api";
import { CouponBox } from "@/components/storefront/coupon-box";
import { useCouponStore } from "@/lib/coupon-store";

const amount = z.string().regex(/^\d{1,10}(\.\d{1,2})?$/);
const chargesSchema = z.object({
  platformFee: amount,
  shippingFee: amount,
  codFee: amount.default("0"),
  freeShippingAbove: amount.nullable(),
});

export function CheckoutSummary({
  items,
  serverTotal,
  serverTax,
  serverShipping,
  serverPlatform,
  serverCod,
  paymentMethod,
  showItems = false,
  showCoupons = false,
  disableCoupons = false,
  onCodFeeChange,
  chargesRefresh = 0,
  children,
}: {
  items: CartItem[];
  serverTotal?: number | null;
  serverTax?: number | null;
  serverShipping?: number | null;
  serverPlatform?: number | null;
  serverCod?: number | null;
  paymentMethod?: "RAZORPAY" | "COD" | null;
  showItems?: boolean;
  showCoupons?: boolean;
  disableCoupons?: boolean;
  onCodFeeChange?: (fee: string | null) => void;
  chargesRefresh?: number;
  children?: React.ReactNode;
}) {
  const { subtotalPaise, mrpPaise, itemCount } = calculateCartTotals(items);
  const [charges, setCharges] = useState<z.infer<typeof chargesSchema> | null>(null);
  const [chargesError, setChargesError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const coupon = useCouponStore((state) => state.coupon);
  const discountPaise = items.length > 0 && coupon ? Math.round(coupon.amount * 100) : 0;

  useEffect(() => {
    let active = true;
    apiGet<unknown>("/settings/checkout/charges/public")
      .then((response) => {
        const parsed = chargesSchema.parse(response);
        if (active) {
          setCharges(parsed);
          setChargesError(false);
          onCodFeeChange?.(parsed.codFee);
        }
      })
      .catch((error: unknown) => {
        console.error("Could not load checkout fees:", error);
        if (active) {
          setCharges(null);
          setChargesError(true);
          onCodFeeChange?.(null);
        }
      });
    return () => { active = false; };
  }, [attempt, chargesRefresh, onCodFeeChange]);

  const platformPaise = charges ? Math.round(Number(charges.platformFee) * 100) : null;
  const codPaise = charges ? (paymentMethod === "COD" ? Math.round(Number(charges.codFee) * 100) : 0) : null;
  const shippingPaise = charges
    ? charges.freeShippingAbove !== null && subtotalPaise >= Math.round(Number(charges.freeShippingAbove) * 100)
      ? 0
      : Math.round(Number(charges.shippingFee) * 100)
    : null;

  return (
    <aside className="h-fit border-t border-[#e7e1d6] pt-6 lg:border-t-0 lg:pt-0">
      {showItems && items.length > 0 && (
        <>
          <h2 className="text-sm font-bold uppercase tracking-wide text-[#292b29]">
            Order summary
          </h2>
          <ul className="mb-7 mt-3 divide-y divide-[#ebe8e2]">
            {items.map((item) => (
              <li key={getCartItemKey(item)} className="flex items-center gap-3 py-3">
                <div className="relative size-16 shrink-0 bg-[#eeeae2]">
                  {item.product.image && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={item.product.image}
                      alt={item.product.imageAlt || item.product.name}
                      className="h-full w-full object-cover"
                    />
                  )}
                  <span className="absolute -right-2 -top-2 flex size-5 items-center justify-center rounded-full bg-[#77776f] text-[10px] text-white">
                    {item.quantity}
                  </span>
                </div>
                <div className="min-w-0 flex-1 text-xs">
                  <p className="break-words font-medium">{item.product.name}</p>
                  {item.variantLabel && (
                    <p className="mt-1 text-[#77776f]">{item.variantLabel}</p>
                  )}
                </div>
                {serverTotal == null && (
                  <span className="text-xs">
                    {formatPrice(item.product.price * item.quantity)}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
      {showCoupons && <fieldset disabled={disableCoupons}><CouponBox items={items} /></fieldset>}
      <h2 className="text-sm font-bold uppercase tracking-wide text-[#292b29]">
        Price details
        {items.length > 0 && ` (${itemCount} ${itemCount === 1 ? "item" : "items"})`}
      </h2>
      <dl className="mt-6 space-y-4 text-sm text-[#353a3a]">
        {items.length > 0 && serverTotal == null && (
          <>
            <div className="flex justify-between gap-4">
              <dt>Total MRP</dt>
              <dd>{formatPrice(mrpPaise / 100)}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt>Discount on MRP</dt>
              <dd className="text-[#208c55]">
                {mrpPaise > subtotalPaise ? "−" : ""}
                {formatPrice((mrpPaise - subtotalPaise) / 100)}
              </dd>
            </div>
          </>
        )}
        {discountPaise > 0 && (
          <div className="flex justify-between gap-4">
            <dt>Coupon ({coupon?.code})</dt>
            <dd className="text-[#208c55]">−{formatPrice(discountPaise / 100)}</dd>
          </div>
        )}
        {(items.length > 0 || serverTotal != null) && (
          <>
            <div className="flex justify-between gap-4">
              <dt>Shipping</dt>
              <dd>{serverShipping != null ? formatPrice(serverShipping) : shippingPaise != null ? formatPrice(shippingPaise / 100) : chargesError ? "Unavailable" : "Loading…"}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt>Platform fee</dt>
              <dd>{serverPlatform != null ? formatPrice(serverPlatform) : platformPaise != null ? formatPrice(platformPaise / 100) : chargesError ? "Unavailable" : "Loading…"}</dd>
            </div>
          </>
        )}
        {paymentMethod === "COD" && (
          <div className="flex justify-between gap-4">
            <dt>Cash on delivery charge</dt>
            <dd>{serverCod != null ? formatPrice(serverCod) : codPaise != null ? formatPrice(codPaise / 100) : chargesError ? "Unavailable" : "Loading…"}</dd>
          </div>
        )}
        {serverTax != null && (
          <div className="flex justify-between gap-4">
            <dt>GST included before discounts</dt>
            <dd>{formatPrice(serverTax)}</dd>
          </div>
        )}
        <div className="flex justify-between gap-4 border-t border-[#e7e1d6] pt-5 text-base font-bold text-[#222]">
          <dt>{serverTotal == null ? "Estimated total" : "Server-verified total"}</dt>
          <dd>{serverTotal != null ? formatPrice(serverTotal) : platformPaise !== null && shippingPaise !== null && codPaise !== null ? formatPrice((subtotalPaise - discountPaise + platformPaise + shippingPaise + codPaise) / 100) : chargesError ? "Unavailable" : "Loading…"}</dd>
        </div>
      </dl>
      {chargesError && serverTotal == null && (
        <p role="alert" className="mt-3 text-xs text-red-700">
          Could not load checkout fees.{" "}
          <button type="button" className="underline" onClick={() => { setChargesError(false); setAttempt((value) => value + 1); }}>Try again</button>
        </p>
      )}
      <p className="mt-2 text-right text-xs leading-5 text-[#777d84]">
        {serverTotal == null
          ? "Tax included. Final pricing is confirmed by the server before payment."
          : "This total comes from the order created by our server."}
      </p>
      {children}
    </aside>
  );
}
