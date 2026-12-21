"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Check, ChevronLeft, Copy, Headphones, Info, X } from "lucide-react";
import { z } from "zod";
import {
  checkoutSessionSchema,
  isCustomerOrderSession,
  ordersBelongToCustomer,
} from "@/lib/checkout-session";
import { formatPrice } from "@/lib/products";
import { apiGet, StorefrontApiError } from "@/lib/storefront-api";

const attributeSchema = z.object({
  key: z.string().optional(),
  name: z.string().optional(),
  value: z.string(),
});

type Item = {
  id: string;
  productNameSnapshot: string;
  variantNameSnapshot: string | null;
  attributesSnapshot: unknown;
  quantity: number;
  unitPrice: string;
  lineTotal: string;
  imageUrl?: string | null;
  productSlug?: string | null;
  processingAt?: string | null;
  cancelledAt?: string | null;
};

type Order = {
  id: string;
  userId: string | null;
  orderNumber: string;
  status: string;
  createdAt: string;
  itemsSubtotal: string;
  discountTotal: string;
  shippingTotal: string;
  platformTotal: string;
  codTotal: string;
  grandTotal: string;
  items: Item[];
  payments: { status: string; provider: string }[];
  shippingAddressSnapshot: Record<string, string | null | undefined> | null;
  shipments?: {
    id: string;
    carrier: string | null;
    status: string;
    trackingNumber: string | null;
    trackingUrl?: string | null;
    shippedAt: string | null;
    deliveredAt: string | null;
  }[];
  statusHistory?: { status: string; createdAt: string }[];
};

function attribute(item: Item, pattern: RegExp) {
  const parsed = z.array(attributeSchema).safeParse(item.attributesSnapshot);
  if (!parsed.success) return null;
  return (
    parsed.data.find((entry) => pattern.test(`${entry.key ?? ""} ${entry.name ?? ""}`))
      ?.value ?? null
  );
}

const shortDate = (value: string) =>
  new Date(value).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
const longDate = (value: string) =>
  new Date(value)
    .toLocaleDateString("en-GB", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
    })
    .replace(/^(\w+) /, "$1, ");

type Step = {
  title: string;
  body: string;
  done: boolean;
  date?: string | null;
};

function buildTimeline(order: Order) {
  const shipment = order.shipments?.[0];
  const rank: Record<string, number> = {
    PENDING: 0,
    CONFIRMED: 1,
    PROCESSING: 2,
    SHIPPED: 3,
    DELIVERED: 5,
  };
  const level = rank[order.status] ?? 0;
  const historyDate = (status: string) =>
    order.statusHistory?.find((entry) => entry.status === status)?.createdAt;
  const delivered = order.status === "DELIVERED" || shipment?.status === "DELIVERED";
  const outForDelivery =
    delivered || shipment?.status === "IN_TRANSIT" || shipment?.status === "EXCEPTION";
  const shipped = level >= 3 || Boolean(shipment?.shippedAt) || outForDelivery;
  const packed = shipped || Boolean(shipment);
  const steps: Step[] = [
    {
      title: "Order Placed",
      body: "We have received your order.",
      done: true,
      date: order.createdAt,
    },
    {
      title: "Packed & Ready",
      body: "Your order has been packed.",
      done: packed,
      date: shipment?.shippedAt ? undefined : historyDate("PROCESSING"),
    },
    {
      title: "Shipped",
      body: shipment?.carrier
        ? `Your order is on the way with ${shipment.carrier}.`
        : "Your order is on the way.",
      done: shipped,
      date: shipment?.shippedAt ?? historyDate("SHIPPED"),
    },
    {
      title: "Out for Delivery",
      body: outForDelivery
        ? "Your order is out for delivery."
        : "Delivery Executive details will be available once out for delivery.",
      done: outForDelivery,
    },
    {
      title: "Delivered",
      body: "Your order has been delivered.",
      done: delivered,
      date: shipment?.deliveredAt ?? historyDate("DELIVERED"),
    },
  ];
  const summary = {
    confirmed: level >= 1,
    confirmedDate: historyDate("CONFIRMED") ?? order.createdAt,
    shipped,
    shippedDate: shipment?.shippedAt ?? historyDate("SHIPPED"),
    delivered,
    deliveredDate: shipment?.deliveredAt ?? historyDate("DELIVERED"),
  };
  return { steps, summary };
}

const headline: Record<string, [string, string]> = {
  PENDING: [
    "Order placed",
    "We have received your order and it is awaiting confirmation.",
  ],
  CONFIRMED: ["Confirmed", "Your order is confirmed."],
  PROCESSING: ["Processing", "Your order is processing."],
  SHIPPED: ["Shipped", "Your order is on the way."],
  DELIVERED: ["Delivered", "Your order has been delivered."],
  CANCELLED: ["Cancelled", "This order was cancelled."],
  REFUNDED: ["Refunded", "This order has been refunded."],
  PARTIALLY_REFUNDED: ["Partially refunded", "Part of this order has been refunded."],
};

const gold = "#a67c00";

function Dot({ done, large = false }: { done: boolean; large?: boolean }) {
  const size = large ? "size-6" : "size-4";
  return (
    <span
      aria-hidden="true"
      className={`flex ${size} shrink-0 items-center justify-center rounded-full border-2 bg-white ${
        done ? "text-white" : "border-[#d0d3d9]"
      }`}
      style={done ? { background: gold, borderColor: gold } : undefined}
    >
      {done && <Check className={large ? "size-3.5" : "size-2.5"} strokeWidth={3} />}
    </span>
  );
}

export function OrderDetail({
  orderNumber,
  tracking = false,
}: {
  orderNumber: string;
  tracking?: boolean;
}) {
  const [order, setOrder] = useState<Order | null>(null);
  const [message, setMessage] = useState("");
  const [signIn, setSignIn] = useState(false);
  const [showUpdates, setShowUpdates] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const session = checkoutSessionSchema.parse(await apiGet<unknown>("/auth/me"));
        if (!isCustomerOrderSession(session)) {
          if (active) {
            setSignIn(true);
            setMessage("Sign in with a customer account to see your orders.");
          }
          return;
        }
        const data = await apiGet<Order>(`/orders/${encodeURIComponent(orderNumber)}`);
        if (!ordersBelongToCustomer([data], session))
          throw new Error("This order does not belong to your account.");
        if (active) setOrder(data);
      } catch (caught) {
        if (!active) return;
        if (caught instanceof StorefrontApiError && caught.status === 401) {
          setSignIn(true);
          setMessage("Sign in to see your orders.");
        } else if (
          caught instanceof StorefrontApiError &&
          (caught.status === 404 || caught.status === 403)
        ) {
          setMessage("This order could not be found in your account.");
        } else {
          console.error("Could not load order:", caught);
          setMessage("The order could not be loaded. Please try again later.");
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [orderNumber]);

  if (!order) {
    return (
      <p role={message ? "alert" : "status"} className="text-sm">
        {message || "Loading order…"}{" "}
        {signIn && (
          <Link className="underline" href="/login">
            Sign in
          </Link>
        )}
      </p>
    );
  }

  const { steps, summary } = buildTimeline(order);
  const cancelled = ["CANCELLED", "REFUNDED"].includes(order.status);
  const [title, subtitle] = headline[order.status] ?? [order.status, ""];
  const address = order.shippingAddressSnapshot;
  const shipment = order.shipments?.[0];
  const fees = [
    ["Items", Number(order.itemsSubtotal)],
    ["Discount", -Number(order.discountTotal)],
    ["Shipping", Number(order.shippingTotal)],
    ["Platform fee", Number(order.platformTotal)],
    ["COD charge", Number(order.codTotal)],
  ] as const;

  async function copyId() {
    try {
      await navigator.clipboard.writeText(order!.orderNumber);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  const topSteps = [
    {
      label: "Order Confirmed",
      done: summary.confirmed,
      sub: summary.confirmed ? shortDate(summary.confirmedDate) : "Pending",
    },
    {
      label: "Shipped",
      done: summary.shipped,
      sub:
        summary.shipped && summary.shippedDate
          ? shortDate(summary.shippedDate)
          : "Pending",
    },
    {
      label: "Delivery",
      done: summary.delivered,
      sub:
        summary.delivered && summary.deliveredDate
          ? shortDate(summary.deliveredDate)
          : "Expected soon",
    },
  ];

  return (
    <div className="text-[#29364a]">
      <div className="flex justify-end">
        <Link
          href="/contact"
          className="flex items-center gap-2 rounded border px-5 py-1.5 text-sm font-semibold"
          style={{ borderColor: gold, color: "#3b2f12" }}
        >
          Help{" "}
          <Headphones aria-hidden="true" className="size-4" style={{ color: gold }} />
        </Link>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link
            href="/my-account/orders"
            aria-label="Back to orders"
            className="text-[#6b7280] hover:text-[#111]"
          >
            <ChevronLeft aria-hidden="true" className="size-5" />
          </Link>
          <p className="text-sm">
            <strong>Order ID #</strong>{" "}
            <span className="break-all font-mono text-[#4b5563]">
              {order.orderNumber}
            </span>
          </p>
          <button
            type="button"
            onClick={() => void copyId()}
            aria-label="Copy order ID"
            className="text-[#6b7280] hover:text-[#111]"
          >
            {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
          </button>
        </div>
        <p className="text-sm text-[#6b7280]">{shortDate(order.createdAt)}</p>
      </div>

      <ul className="mt-5 space-y-4">
        {order.items.map((item) => {
          const color = attribute(item, /colou?r/i);
          const size = attribute(item, /size/i);
          const itemCancelled = Boolean(item.cancelledAt);
          return (
            <li key={item.id} className="flex gap-4">
              <span className="h-[110px] w-[90px] shrink-0 overflow-hidden rounded bg-[#efece4]">
                {item.imageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element -- admin-supplied image
                  <img src={item.imageUrl} alt="" className="size-full object-cover" />
                )}
              </span>
              <div className="min-w-0">
                {item.productSlug ? (
                  <Link
                    href={`/products/${encodeURIComponent(item.productSlug)}`}
                    className="text-base font-semibold hover:underline"
                  >
                    {item.productNameSnapshot}
                  </Link>
                ) : (
                  <p className="text-base font-semibold">{item.productNameSnapshot}</p>
                )}
                <p className="mt-1 text-sm text-[#4b5563]">
                  {color && (
                    <>
                      <strong>Color:</strong> {color}
                    </>
                  )}
                  {color && size && " | "}
                  {size && (
                    <>
                      <strong>Size:</strong> {size}
                    </>
                  )}
                  {!color && !size && item.variantNameSnapshot}
                </p>
                <p className="mt-1 text-sm text-[#6b7280]">
                  Qty: {item.quantity} · {formatPrice(Number(item.unitPrice))}
                </p>
                {itemCancelled && (
                  <p className="mt-1 text-sm font-semibold text-red-600">
                    Item cancelled
                  </p>
                )}
                {!itemCancelled && item.processingAt && order.status === "CONFIRMED" && (
                  <p className="mt-1 text-sm font-semibold text-[#715622]">Item processing</p>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <section
        aria-label="Order status"
        className="mt-6 rounded-lg border border-[#e5e2da] bg-[#fafafa] p-5 sm:p-6"
      >
        <h2 className={`text-lg font-semibold ${cancelled ? "text-red-600" : ""}`}>
          {title}
        </h2>
        <p className="text-sm text-[#6b7280]">{subtitle}</p>

        {cancelled ? (
          <p className="mt-4 flex items-start gap-2 rounded border border-[#e5e2da] bg-white px-3 py-2 text-sm text-[#4b5563]">
            <X aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-red-600" />
            {order.status === "CANCELLED"
              ? "Any amount paid online is refunded to your original payment method after review."
              : "The refund has been issued to your original payment method."}
          </p>
        ) : (
          <>
            <ol className="relative mt-6 grid grid-cols-3 text-xs">
              <span
                aria-hidden="true"
                className="absolute left-3 right-3 top-3 h-px bg-[#d0d3d9]"
              />
              {topSteps.map((step, index) => (
                <li
                  key={step.label}
                  className={`relative flex flex-col ${
                    index === 0
                      ? "items-start"
                      : index === 1
                        ? "items-center"
                        : "items-end"
                  }`}
                >
                  <Dot done={step.done} large />
                  <span className="mt-2 font-semibold">{step.label}</span>
                  <span className="mt-0.5 text-[#9ca3af]">{step.sub}</span>
                </li>
              ))}
            </ol>
            <p className="mt-4 flex items-center gap-2 rounded border border-[#e5e2da] bg-white px-3 py-2 text-xs text-[#4b5563]">
              <Info aria-hidden="true" className="size-3.5 shrink-0" />
              {summary.delivered
                ? "Your order has been delivered."
                : "Delivery Executive details will be available once the order is out for delivery."}
            </p>
            {shipment?.trackingNumber && (
              <p className="mt-2 text-xs text-[#4b5563]">
                {shipment.carrier ? `${shipment.carrier} · ` : ""}Tracking number:{" "}
                {shipment.trackingUrl ? (
                  <a
                    href={shipment.trackingUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="underline"
                  >
                    {shipment.trackingNumber}
                  </a>
                ) : (
                  shipment.trackingNumber
                )}
              </p>
            )}
            <div className="mt-5 text-center">
              <button
                type="button"
                aria-expanded={showUpdates}
                onClick={() => setShowUpdates((current) => !current)}
                className="text-sm font-semibold underline"
                style={{ color: gold }}
              >
                {showUpdates ? "Hide updates" : "Show updates"}
              </button>
            </div>
            {showUpdates && (
              <ol className="mt-5 space-y-0">
                {steps.map((step, index) => (
                  <li key={step.title} className="relative flex gap-4 pb-6 last:pb-0">
                    {index < steps.length - 1 && (
                      <span
                        aria-hidden="true"
                        className="absolute left-2 top-5 h-[calc(100%-1rem)] w-px"
                        style={{
                          background:
                            step.done && steps[index + 1].done ? gold : "#d0d3d9",
                        }}
                      />
                    )}
                    <Dot done={step.done} />
                    <div className={step.done ? "" : "opacity-60"}>
                      <p className="text-base font-semibold leading-4">{step.title}</p>
                      <p className="mt-1.5 text-sm text-[#6b7280]">{step.body}</p>
                      {step.done && step.date && (
                        <p className="mt-0.5 text-sm text-[#4b5563]">
                          {longDate(step.date)}
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
      </section>

      {!tracking && (
        <div className="mt-6 grid gap-6 sm:grid-cols-2">
          {address && (
            <section className="rounded-lg border border-[#e5e2da] p-5">
              <h2 className="font-semibold">Delivery address</h2>
              <p className="mt-2 text-sm leading-6 text-[#4b5563]">
                {[
                  address.recipientName,
                  address.addressLine1,
                  address.addressLine2,
                  address.locality,
                  address.city,
                  address.region,
                  address.postalCode,
                  address.countryCode,
                ]
                  .filter(Boolean)
                  .join(", ")}
              </p>
            </section>
          )}
          <section className="rounded-lg border border-[#e5e2da] p-5">
            <h2 className="font-semibold">Payment &amp; price details</h2>
            <p className="mt-2 text-sm text-[#4b5563]">
              {order.payments.length
                ? order.payments
                    .map(
                      (payment) =>
                        `${payment.provider === "COD" ? "Cash on delivery" : "Online payment"} (${payment.status
                          .replaceAll("_", " ")
                          .toLowerCase()})`,
                    )
                    .join(", ")
                : "No payment recorded"}
            </p>
            <dl className="mt-3 space-y-1 text-sm">
              {fees
                .filter(([label, amount]) => amount !== 0 || label === "Items")
                .map(([label, amount]) => (
                  <div key={label} className="flex justify-between">
                    <dt className="text-[#6b7280]">{label}</dt>
                    <dd>
                      {amount < 0 ? "−" : ""}
                      {formatPrice(Math.abs(amount))}
                    </dd>
                  </div>
                ))}
              <div className="flex justify-between border-t border-[#e5e2da] pt-2 font-semibold">
                <dt>Total</dt>
                <dd>{formatPrice(Number(order.grandTotal))}</dd>
              </div>
            </dl>
          </section>
        </div>
      )}
    </div>
  );
}
