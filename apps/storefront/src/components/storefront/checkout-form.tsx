"use client";

import Link from "next/link";
import Script from "next/script";
import { Check } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { apiDelete, apiGet, apiPost, StorefrontApiError } from "@/lib/storefront-api";
import type { RazorpayCheckoutResult } from "@/lib/razorpay";
import { getCartItemKey, useCartStore, type CartItem } from "@/lib/cart-store";
import { formatPrice } from "@/lib/products";
import { useCouponStore } from "@/lib/coupon-store";
import { findVariant } from "@/lib/variant-stock";
import { checkoutSessionSchema, isCustomerCheckoutSession, type CheckoutSession } from "@/lib/checkout-session";
import { CheckoutAddressStep, type CheckoutAddressHandle, type CheckoutAddressSelection, type CheckoutMethod } from "./checkout-address-step";
import { CheckoutSummary } from "./checkout-summary";
type PaymentConfig = { keyId: string; mode: "test" | "live" };
type ServerOrder = {
  id: string;
  orderNumber: string;
  grandTotal: string | number;
  taxTotal: string | number;
  shippingTotal: string | number;
  platformTotal: string | number;
  codTotal: string | number;
};
type PaymentAttempt = {
  id: string;
  status: "PENDING" | "AUTHORIZED" | "CAPTURED" | "FAILED" | "CANCELLED";
  amount: string | number;
  currency: string;
  providerOrderId: string | null;
  failureCode?: string | null;
};
type CodAttempt = {
  selection: CheckoutAddressSelection;
  fee: string;
  items: CartItem[];
  couponCode?: string;
  checkoutSent: boolean;
};

function messageFor(error: unknown) {
  if (error instanceof StorefrontApiError) return error.message;
  return error instanceof Error
    ? error.message
    : "Checkout could not be completed. Please try again.";
}

function amountInPaise(amount: string | number) {
  const [whole = "", fraction = ""] = String(amount).split(".");
  if (!/^\d+$/.test(whole) || !/^\d*$/.test(fraction)) {
    throw new Error("The order total is invalid.");
  }
  if (fraction.slice(2).replace(/0/g, "")) {
    throw new Error("The order total has unsupported precision.");
  }
  const paise = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0").slice(0, 2));
  if (paise > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new Error("The order total is too large to process.");
  }
  return Number(paise);
}

export function CheckoutForm({
  nonce,
  step,
  onStepChange,
  onOrderCreated,
  serverTotals,
  user,
}: {
  nonce?: string;
  step: "address" | "payment";
  onStepChange: (step: "address" | "payment") => void;
  onOrderCreated: (amount: number, includedTax: number, shipping: number, platform: number, cod: number) => void;
  serverTotals: { total: number | null; tax: number | null; shipping: number | null; platform: number | null; cod: number | null };
  user: CheckoutSession;
}) {
  const items = useCartStore((state) => state.items);
  const removeItem = useCartStore((state) => state.removeItem);
  const setQuantity = useCartStore((state) => state.setQuantity);
  const appliedCoupon = useCouponStore((state) => state.coupon);
  const setCoupon = useCouponStore((state) => state.setCoupon);
  const [paymentConfig, setPaymentConfig] = useState<PaymentConfig | null>(null);
  const [configError, setConfigError] = useState<string | null>(null);
  const [scriptReady, setScriptReady] = useState(false);
  const [scriptError, setScriptError] = useState(false);
  const [order, setOrder] = useState<ServerOrder | null>(null);
  const [payment, setPayment] = useState<PaymentAttempt | null>(null);
  const [paymentStage, setPaymentStage] = useState<
    "idle" | "checking" | "pending" | "captured" | "failed" | "cod-confirmed"
  >("idle");
  const [actionError, setActionError] = useState<string | null>(null);
  const [accountChanged, setAccountChanged] = useState(false);
  const [working, setWorking] = useState(false);
  const workingRef = useRef(false);
  const [codFee, setCodFee] = useState<string | null>(null);
  const [chargesRefresh, setChargesRefresh] = useState(0);
  const [codAttempt, setCodAttempt] = useState<CodAttempt | null>(null);
  const orderKeyRef = useRef<string | null>(null);
  const paymentKeyRef = useRef<string | null>(null);
  const [selection, setSelection] = useState<CheckoutAddressSelection | null>(null);
  const [method, setMethod] = useState<CheckoutMethod>("RAZORPAY");
  const addressRef = useRef<CheckoutAddressHandle>(null);
  const checkoutValuesRef = useRef<CheckoutAddressSelection | null>(null);
  const orderedItemsRef = useRef<CartItem[]>([]);
  const orderedSessionRef = useRef<string | null>(null);
  const pollingRef = useRef(false);
  useEffect(() => {
    let active = true;
    void apiGet<PaymentConfig>("/payments/config")
      .then((config) => {
        if (active) setPaymentConfig(config);
      })
      .catch((error: unknown) => {
        if (active) setConfigError(messageFor(error));
      });

    return () => {
      active = false;
    };
  }, []);

  async function createOrder(values: CheckoutAddressSelection, selectedMethod: CheckoutMethod, attempt?: CodAttempt) {
    const currentSession = checkoutSessionSchema.parse(await apiGet<unknown>("/auth/me"));
    if (currentSession.id !== user.id || !isCustomerCheckoutSession(currentSession)) {
      setAccountChanged(true);
      throw new Error("Your signed-in account changed. Reload checkout before continuing.");
    }
    const currentAddresses = z.array(z.object({ id: z.string().uuid() })).parse(
      await apiGet<unknown>("/addresses"),
    );
    if (!currentAddresses.some((address) => address.id === values.shippingAddressId) ||
        !currentAddresses.some((address) => address.id === values.billingAddressId)) {
      throw new StorefrontApiError("Your selected address is no longer available.", 400, "INVALID_ADDRESS");
    }
    const checkoutItems = attempt?.items ?? items;
    orderedItemsRef.current = checkoutItems.map((item) => ({ ...item }));
    const resolvedItems = await Promise.all(
      checkoutItems.map(async (item) => {
        const product = await apiGet<unknown>(
          `/products/${encodeURIComponent(item.product.id)}`,
        );
        const parsedProduct = z
          .object({
            variants: z.array(
              z.object({
                id: z.string().uuid(),
                name: z.string(),
                inStock: z.boolean(),
                attributeValues: z.array(z.object({ value: z.string() })),
              }),
            ),
          })
          .safeParse(product);
        if (!parsedProduct.success) {
          throw new Error(
            `Could not load a purchasable option for ${item.product.name}.`,
          );
        }
        const variant = item.variantId
          ? parsedProduct.data.variants.find(
              (candidate) => candidate.id === item.variantId,
            )
          : findVariant(parsedProduct.data.variants, item.variantLabel);
        if (!variant) {
          throw new Error(
            `The selected option for ${item.product.name} is unavailable. Please update your bag.`,
          );
        }
        if (!variant.inStock) {
          throw new Error(`${item.product.name} is currently out of stock.`);
        }
        return { variantId: variant.id, quantity: item.quantity };
      }),
    );

    await apiGet<unknown>("/cart");
    await apiDelete("/cart");
    for (const item of resolvedItems) {
      await apiPost<unknown>("/cart/items", item);
    }

    if (!orderKeyRef.current) {
      orderKeyRef.current = crypto.randomUUID();
      orderedSessionRef.current = useCartStore.getState().sessionId;
    }
    const hadUncertainRequest = attempt?.checkoutSent ?? false;
    if (attempt) attempt.checkoutSent = true;
    let createdOrder: ServerOrder;
    try {
      createdOrder = await apiPost<ServerOrder>("/checkout", {
        cartSessionId: orderedSessionRef.current ?? undefined,
        shippingAddressId: values.shippingAddressId,
        billingAddressId: values.billingAddressId,
        contactEmail: values.contactEmail,
        paymentMethod: selectedMethod,
        couponCode: attempt ? attempt.couponCode : appliedCoupon?.code,
        ...(attempt ? { expectedCodFee: attempt.fee } : {}),
        idempotencyKey: orderKeyRef.current,
      });
    } catch (error) {
      if (attempt && !hadUncertainRequest && error instanceof StorefrontApiError &&
          ["CONTACT_EMAIL_REQUIRED", "INVALID_ADDRESS", "CART_EMPTY", "PRODUCT_UNAVAILABLE", "COUPON_NOT_APPLICABLE", "COUPON_LIMIT_REACHED", "COD_FEE_CHANGED"].includes(error.code ?? "")) {
        attempt.checkoutSent = false;
      }
      throw error;
    }
    checkoutValuesRef.current = values;
    setOrder(createdOrder);
    onOrderCreated(Number(createdOrder.grandTotal), Number(createdOrder.taxTotal), Number(createdOrder.shippingTotal), Number(createdOrder.platformTotal), Number(createdOrder.codTotal));
    return createdOrder;
  }

  function removeOrderedItems() {
    setCoupon(null);
    const currentItems = useCartStore.getState().items;
    for (const orderedItem of orderedItemsRef.current) {
      const key = getCartItemKey(orderedItem);
      const currentItem = currentItems.find((item) => getCartItemKey(item) === key);
      if (!currentItem) continue;
      const remainingQuantity = currentItem.quantity - orderedItem.quantity;
      if (remainingQuantity > 0) setQuantity(key, remainingQuantity);
      else removeItem(key);
    }
    if (orderedSessionRef.current) {
      useCartStore.getState().startNewSession(orderedSessionRef.current);
    }
  }

  async function pollPayment(paymentId: string) {
    if (pollingRef.current) return;
    pollingRef.current = true;
    setPaymentStage("checking");
    setActionError(null);
    try {
      for (let attempt = 0; attempt < 15; attempt += 1) {
        if (attempt > 0) {
          await new Promise((resolve) => setTimeout(resolve, 2000));
        }
        const current = await apiGet<PaymentAttempt>(
          `/payments/${encodeURIComponent(paymentId)}`,
        );
        setPayment(current);
        if (current.status === "CAPTURED") {
          removeOrderedItems();
          setPaymentStage("captured");
          return;
        }
        if (current.status === "FAILED" || current.status === "CANCELLED") {
          paymentKeyRef.current = null;
          setPaymentStage("failed");
          return;
        }
      }
      setPaymentStage("pending");
    } catch (error) {
      setActionError(messageFor(error));
      setPaymentStage("pending");
    } finally {
      pollingRef.current = false;
    }
  }

  async function verifyAndPoll(paymentId: string, result: RazorpayCheckoutResult) {
    try {
      await apiPost<PaymentAttempt>("/payments/verify", result);
    } catch (error) {
      setActionError(messageFor(error));
    }
    setPaymentStage("pending");
    await pollPayment(paymentId);
  }

  function handleCheckoutError(error: unknown) {
    if (error instanceof StorefrontApiError && error.code === "INVALID_ADDRESS" && !order) {
      setSelection(null);
      setActionError(null);
      onStepChange("address");
      addressRef.current?.reloadAfterInvalidAddress();
      return;
    }
    setActionError(messageFor(error));
  }

  function openCheckout(
    currentOrder: ServerOrder,
    currentPayment: PaymentAttempt,
    values: CheckoutAddressSelection,
  ) {
    if (!window.Razorpay || !paymentConfig || !currentPayment.providerOrderId) {
      throw new Error("Secure payment checkout is not ready. Please try again.");
    }
    const checkout = new window.Razorpay({
      key: paymentConfig.keyId,
      amount: amountInPaise(currentPayment.amount),
      currency: currentPayment.currency,
      name: "Sheetal",
      description: `Order ${currentOrder.orderNumber}`,
      order_id: currentPayment.providerOrderId,
      prefill: {
        name: values.fullName,
        email: values.contactEmail,
        contact: values.phone,
      },
      theme: { color: "#35483a" },
      handler: (result) => verifyAndPoll(currentPayment.id, result),
      modal: {
        ondismiss: () => {
          if (paymentStage !== "captured") {
            setPaymentStage("pending");
          }
        },
      },
    });
    checkout.on("payment.failed", () => {
      setPaymentStage("pending");
      void pollPayment(currentPayment.id);
    });
    checkout.open();
  }

  const submitCheckout = async (values: CheckoutAddressSelection, selectedMethod: CheckoutMethod = method, attempt?: CodAttempt) => {
    if (workingRef.current) return;
    setActionError(null);
    if (selectedMethod === "COD") {
      if (!attempt) return;
      workingRef.current = true;
      setWorking(true);
      const hadUncertainRequest = attempt.checkoutSent;
      try {
        const currentOrder = order ?? await createOrder(values, "COD", attempt);
        paymentKeyRef.current ??= crypto.randomUUID();
        const result = await apiPost<unknown>(`/payments/orders/${encodeURIComponent(currentOrder.id)}`, {
          provider: "COD",
          idempotencyKey: paymentKeyRef.current,
        });
        const paymentResult = z.object({
          orderId: z.string().uuid(),
          provider: z.literal("COD"),
          status: z.literal("PENDING"),
        }).safeParse(result);
        if (!paymentResult.success || paymentResult.data.orderId !== currentOrder.id) {
          throw new Error("Could not confirm your cash on delivery order. Please retry.");
        }
        removeOrderedItems();
        setPaymentStage("cod-confirmed");
      } catch (error) {
        const feeChanged = error instanceof StorefrontApiError && error.code === "COD_FEE_CHANGED";
        const invalidAddress = error instanceof StorefrontApiError && error.code === "INVALID_ADDRESS";
        const resetAttempt = !attempt.checkoutSent || feeChanged || (invalidAddress && !hadUncertainRequest);
        if (resetAttempt) {
          setCodAttempt(null);
          orderKeyRef.current = null;
        }
        if (feeChanged) {
          setCodFee(null);
          setChargesRefresh((value) => value + 1);
        }
        if (invalidAddress && !resetAttempt) setActionError(messageFor(error));
        else handleCheckoutError(error);
      } finally {
        workingRef.current = false;
        setWorking(false);
      }
      return;
    }
    if (!paymentConfig) {
      setActionError(configError ?? "Secure payment is not available right now.");
      return;
    }
    if (!scriptReady || scriptError) {
      setActionError(
        scriptError
          ? "The secure payment window could not be loaded. Please try again."
          : "Secure payment is still loading. Please wait a moment.",
      );
      return;
    }

    workingRef.current = true;
    setWorking(true);
    try {
      const currentOrder = order ?? (await createOrder(values, "RAZORPAY"));
      if (payment?.status === "CAPTURED") {
        await pollPayment(payment.id);
        return;
      }
      if (payment?.status === "PENDING" && payment.providerOrderId) {
        setPaymentStage("pending");
        return;
      }
      if (payment?.status === "AUTHORIZED") {
        await pollPayment(payment.id);
        return;
      }

      paymentKeyRef.current ??= crypto.randomUUID();
      const attempt = await apiPost<PaymentAttempt>(
        `/payments/orders/${encodeURIComponent(currentOrder.id)}`,
        { provider: "RAZORPAY", idempotencyKey: paymentKeyRef.current },
      );
      setPayment(attempt);
      if (attempt.status === "PENDING" && attempt.providerOrderId) {
        setPaymentStage("pending");
      } else if (attempt.status === "FAILED" || attempt.status === "CANCELLED") {
        paymentKeyRef.current = null;
        setPaymentStage("failed");
        setActionError("This payment attempt failed. You can try again.");
      } else {
        await pollPayment(attempt.id);
      }
    } catch (error) {
      handleCheckoutError(error);
    } finally {
      workingRef.current = false;
      setWorking(false);
    }
  };

  function handlePaymentClick() {
    if (!order || !payment || !checkoutValuesRef.current) return;
    try {
      openCheckout(order, payment, checkoutValuesRef.current);
    } catch (error) {
      setActionError(messageFor(error));
    }
  }

  function handlePaymentStatusClick() {
    if (payment) void pollPayment(payment.id);
  }

  function handleCheckoutSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = order ? checkoutValuesRef.current : selection;
    if (!values) {
      setActionError("Select a delivery and billing address before continuing.");
      return;
    }
    void submitCheckout(values);
  }

  if ((paymentStage === "captured" || paymentStage === "cod-confirmed") && order) {
    return (
      <>
        <section aria-live="polite" className="h-fit rounded-[2rem] border border-[#eee2cc] bg-[#fdf9f2] p-7 shadow-[0_20px_60px_rgba(89,68,31,0.07)] sm:p-11">
          <p className="inline-flex rounded-full border border-[#e6d3af] bg-white px-4 py-2 text-xs font-semibold uppercase tracking-[0.2em] text-[#aa8547]">
            Order confirmed
          </p>
          <div className="mt-8 text-center">
            <span className="mx-auto flex size-20 items-center justify-center rounded-full border border-[#e2c991] bg-[#fff4dc] text-[#a5803e]">
              <Check size={30} aria-hidden="true" />
            </span>
            <h1 className="mt-7 font-[var(--font-heading)] text-4xl text-[#463719] sm:text-5xl">
              Order Confirmed
            </h1>
            <p className="mx-auto mt-5 max-w-xl text-base leading-7 text-[#8a8172]">
              {paymentStage === "cod-confirmed"
                ? "Your order is reserved and will be paid for on delivery. Our team will check delivery availability."
                : "Your payment is confirmed and your order is in place."}
            </p>
          </div>
        </section>
        <div className="space-y-6">
          <section aria-label="Order snapshot" className="overflow-hidden rounded-[2rem] border border-[#eee2cc] bg-[#fdfbf8] shadow-[0_20px_60px_rgba(89,68,31,0.07)]">
            <div className="border-b border-[#eee6d9] px-6 py-6 sm:px-7">
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#aa8547]">Order snapshot</p>
              <h2 className="mt-3 font-[var(--font-heading)] text-3xl text-[#463719]">Your order is in place</h2>
            </div>
            <div className="space-y-4 p-6 sm:p-7">
              <div className="rounded-2xl border border-[#eee2cc] bg-[#faf6ef] p-4">
                <p className="text-xs uppercase tracking-[0.18em] text-[#a99778]">Order reference</p>
                <p className="mt-1 break-all text-sm font-semibold text-[#514a3e]">{order.orderNumber}</p>
              </div>
              <p className="text-sm font-semibold text-[#514a3e]">Order total: {formatPrice(Number(order.grandTotal))}</p>
              <p className="rounded-2xl border border-[#f2d89e] bg-[#fff6df] p-4 text-sm leading-6 text-[#91794d]">
                {paymentStage === "cod-confirmed"
                  ? "Cash will be collected when the order arrives at your doorstep."
                  : "Your online payment has been confirmed."}
              </p>
              <button type="button" disabled aria-describedby="invoice-unavailable" className="min-h-12 w-full rounded-full bg-[#b99a58] px-5 text-xs font-semibold uppercase tracking-[0.16em] text-white opacity-60">
                Download invoice
              </button>
              <p id="invoice-unavailable" className="text-center text-xs text-[#8a8172]">Invoice download is not available yet.</p>
              <Link href="/products" className="flex min-h-12 items-center justify-center rounded-full border border-[#6e675a] px-5 text-xs font-semibold uppercase tracking-[0.16em] text-[#514a3e] hover:bg-[#f5efe5]">
                Continue shopping
              </Link>
              <Link href="/my-account/orders" className="block text-center text-sm text-[#765522] underline">
                View your orders
              </Link>
            </div>
          </section>
          <div className="flex items-center gap-4 rounded-[1.75rem] border border-[#eee2cc] bg-[#fdfbf8] p-5">
            <span aria-hidden="true" className="flex size-16 shrink-0 items-center justify-center rounded-2xl bg-[#f5ecda] font-[var(--font-heading)] text-3xl italic text-[#b99a58]">S</span>
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#aa8547]">Studio by Sheetal</p>
              <p className="mt-2 text-sm leading-6 text-[#8a8172]">Elegant festive wear, crafted details, and a smoother post-checkout experience.</p>
            </div>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
    <section>
      {paymentConfig && (
        <Script
          src="https://checkout.razorpay.com/v1/checkout.js"
          strategy="afterInteractive"
          nonce={nonce}
          onReady={() => setScriptReady(true)}
          onError={() => setScriptError(true)}
        />
      )}
      {step === "address" && (
        <Link href="/cart" className="mb-4 inline-block text-sm text-[#765522] underline">
          Back to bag
        </Link>
      )}
      <fieldset disabled={working || codAttempt !== null}>
      <CheckoutAddressStep
        ref={addressRef}
        user={user}
        hidden={step !== "address"}
        initialSelection={selection}
        onContinue={(values, selectedMethod) => {
          setSelection(values);
          setMethod(selectedMethod);
          setActionError(null);
          if (selectedMethod === "COD") {
            if (workingRef.current || codFee === null) return;
            const attempt: CodAttempt = {
              selection: values,
              fee: codFee,
              items: items.map((item) => ({ ...item })),
              couponCode: appliedCoupon?.code,
              checkoutSent: false,
            };
            setCodAttempt(attempt);
            void submitCheckout(values, "COD", attempt);
          } else {
            onStepChange("payment");
          }
        }}
      />
      </fieldset>
      {step === "payment" && (
        <>
        <h1 aria-live="polite" className="font-[var(--font-heading)] text-4xl text-[#765522]">Payment</h1>
        <p className="mt-2 text-sm text-[#77776f]">{method === "COD" ? "Review the order total before confirming cash on delivery." : "Review your order total and continue to secure payment."}</p>
        </>
      )}
    </section>
    <CheckoutSummary
      items={items}
      serverTotal={serverTotals.total}
      serverTax={serverTotals.tax}
      serverShipping={serverTotals.shipping}
      serverPlatform={serverTotals.platform}
      serverCod={serverTotals.cod}
      paymentMethod={step === "payment" ? method : null}
      showItems
      showCoupons={step === "address"}
      disableCoupons={working || codAttempt !== null}
      onCodFeeChange={setCodFee}
      chargesRefresh={chargesRefresh}
    >
      {step === "address" && (
        <div className="mt-7 space-y-3">
          {actionError && <p role="alert" className="border border-red-200 bg-red-50 p-3 text-sm text-red-800">{actionError}</p>}
          {accountChanged && <button type="button" className="text-sm font-medium text-[#765522] underline" onClick={() => window.location.reload()}>Reload checkout</button>}
          {codAttempt && !working && <p className="text-xs text-[#77776f]">Your order may have been created. Retry this same request; do not start a new order.</p>}
          <button type="button" disabled={working || codAttempt !== null || accountChanged} onClick={() => addressRef.current?.proceed("RAZORPAY")} className="min-h-14 w-full rounded bg-[#b99a58] px-6 text-sm font-semibold uppercase tracking-wide text-white hover:bg-[#a48340] disabled:opacity-60">Pay online</button>
          <button type="button" disabled={working || accountChanged || (codFee === null && codAttempt === null)} onClick={() => codAttempt ? void submitCheckout(codAttempt.selection, "COD", codAttempt) : addressRef.current?.proceed("COD")} className="min-h-14 w-full rounded border border-[#b99a58] bg-white px-6 text-sm font-semibold uppercase tracking-wide text-[#b99a58] hover:bg-[#fffcf5] disabled:opacity-60">{working ? "Placing your order…" : codAttempt ? "Retry cash on delivery order" : "Cash on delivery"}</button>
          <p className="text-xs text-[#77776f]" role="status">{codFee === null ? "Cash on delivery charge is unavailable or loading." : `An additional ${formatPrice(Number(codFee))} cash on delivery charge applies.`}</p>
        </div>
      )}
      {step === "payment" && (
        <form className="mt-6 space-y-4" noValidate onSubmit={handleCheckoutSubmit}>
          {step === "payment" && !order && (
            <button
              type="button"
              className="text-sm font-medium text-[#765522] underline disabled:opacity-50"
              disabled={working}
              onClick={() => onStepChange("address")}
            >
              Back to address
            </button>
          )}
          {actionError && (
            <p
              className="border border-red-200 bg-red-50 p-3 text-sm text-red-800"
              role="alert"
            >
              {actionError}
            </p>
          )}
          {accountChanged && (
            <button type="button" className="text-sm font-medium text-[#765522] underline" onClick={() => window.location.reload()}>
              Reload checkout
            </button>
          )}
          {method === "RAZORPAY" && configError && (
            <p className="text-xs text-[#77776f]" role="status">
              Online payment is temporarily unavailable.
            </p>
          )}
          {step === "payment" && paymentStage === "checking" && (
            <p className="text-sm text-[#55574f]" role="status">
              Checking payment confirmation with the server…
            </p>
          )}
          {step === "payment" && paymentStage === "pending" && (
            <div
              className="space-y-2 border border-[#e9e6de] bg-white p-4"
              role="status"
            >
              <p className="text-sm text-[#55574f]">
                {payment?.failureCode === "RAZORPAY_OUTCOME_UNKNOWN"
                  ? "The payment provider response is still being reconciled. Do not start another payment; check again shortly or contact us for help."
                  : "Payment is awaiting secure confirmation. Your bag is saved until the server confirms payment."}
              </p>
              {payment?.failureCode === "RAZORPAY_OUTCOME_UNKNOWN" && (
                <Link
                  className="text-sm font-medium text-[#35483a] underline"
                  href="/contact"
                >
                  Contact us
                </Link>
              )}
              {payment && (
                <button
                  className="text-sm font-medium text-[#35483a] underline disabled:opacity-50"
                  disabled={working}
                  onClick={handlePaymentStatusClick}
                  type="button"
                >
                  Check payment status
                </button>
              )}
            </div>
          )}
          {step === "payment" && paymentStage === "failed" && (
            <p className="text-sm text-red-800" role="status">
              The payment was not completed. Your bag is still saved; you can safely try
              again.
            </p>
          )}
          {method === "RAZORPAY" && paymentConfig?.mode === "test" && (
            <p className="text-xs text-[#77776f]">
              Razorpay Test Mode — no real payment will be collected.
            </p>
          )}
          <button
            className="min-h-14 w-full rounded bg-[#715622] px-6 text-sm font-semibold uppercase tracking-wide text-white transition-colors hover:bg-[#584217] disabled:cursor-not-allowed disabled:opacity-60"
            disabled={
              working || accountChanged ||
              (method === "RAZORPAY" &&
                (!paymentConfig || !scriptReady || paymentStage === "checking"))
            }
            onClick={
              step === "payment" &&
              payment?.status === "PENDING" &&
              payment.providerOrderId
                ? handlePaymentClick
                : step === "payment" && payment?.status === "AUTHORIZED"
                  ? handlePaymentStatusClick
                  : undefined
            }
            type={
              step === "payment" &&
              payment?.status === "PENDING" &&
              payment.providerOrderId
                ? "button"
                : step === "payment" && payment?.status === "AUTHORIZED"
                  ? "button"
                  : "submit"
            }
          >
            {working
                ? method === "COD" ? "Preparing your order…" : "Preparing secure checkout…"
                : method === "COD"
                  ? order ? "Place cash on delivery order" : "Review final COD total"
                : paymentStage === "failed"
                  ? "Retry payment"
                  : payment?.status === "PENDING" && payment.providerOrderId
                    ? "Pay securely with Razorpay"
                    : payment?.status === "AUTHORIZED"
                      ? "Check payment status"
                      : "Prepare secure payment"}
          </button>
          {method === "RAZORPAY" && (
            <p className="text-center text-[11px] leading-5 text-[#85857d]">
              Your payment is confirmed only after our server receives a verified
              Razorpay notification.
            </p>
          )}
        </form>
      )}
    </CheckoutSummary>
    </>
  );
}
