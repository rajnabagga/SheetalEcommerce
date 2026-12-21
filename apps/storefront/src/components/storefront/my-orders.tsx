"use client";

import { Package, Search, User } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { useAccount } from "@/components/storefront/account-shell";
import { formatPrice } from "@/lib/products";
import { apiGetPage, apiPost, StorefrontApiError } from "@/lib/storefront-api";

const attributeSchema = z.object({
  key: z.string().optional(),
  name: z.string().optional(),
  value: z.string(),
});

const orderSchema = z.object({
  id: z.string(),
  userId: z.string().nullable(),
  orderNumber: z.string(),
  status: z.string(),
  createdAt: z.string(),
  grandTotal: z.string(),
  items: z.array(
    z.object({
      id: z.string(),
      productNameSnapshot: z.string(),
      variantNameSnapshot: z.string().nullable(),
      attributesSnapshot: z.unknown().nullable(),
      quantity: z.number(),
      lineTotal: z.string(),
      imageUrl: z.string().nullable().optional(),
      productSlug: z.string().nullable().optional(),
      processingAt: z.string().nullable().optional(),
      cancelledAt: z.string().nullable().optional(),
    }),
  ),
  payments: z.array(z.object({ status: z.string(), provider: z.string() })),
});
type Order = z.infer<typeof orderSchema>;

const PAGE_SIZE = 10;
const CANCELLABLE = new Set(["PENDING", "CONFIRMED", "PROCESSING"]);

const statusFilters = [
  { value: "", label: "All Orders", statuses: "" },
  {
    value: "active",
    label: "In progress",
    statuses: "PENDING,CONFIRMED,PROCESSING,SHIPPED",
  },
  { value: "delivered", label: "Delivered", statuses: "DELIVERED" },
  { value: "cancelled", label: "Cancelled", statuses: "CANCELLED" },
  {
    value: "returned",
    label: "Refunded",
    statuses: "REFUNDED,PARTIALLY_REFUNDED",
  },
];

function periodRange(value: string) {
  const now = new Date();
  const monthsAgo = (months: number) => {
    const date = new Date(now);
    date.setMonth(date.getMonth() - months);
    return date;
  };
  const year = now.getFullYear();
  switch (value) {
    case "30d":
      return { from: new Date(now.getTime() - 30 * 86_400_000) };
    case "3m":
      return { from: monthsAgo(3) };
    case "6m":
      return { from: monthsAgo(6) };
    case "this-year":
      return { from: new Date(year, 0, 1) };
    case "last-year":
      return { from: new Date(year - 1, 0, 1), to: new Date(year, 0, 1) };
    default:
      return {};
  }
}

const periods = [
  { value: "", label: "Any time" },
  { value: "30d", label: "Last 30 days" },
  { value: "3m", label: "Last 3 months" },
  { value: "6m", label: "Last 6 months" },
  { value: "this-year", label: String(new Date().getFullYear()) },
  { value: "last-year", label: String(new Date().getFullYear() - 1) },
];

function attributeValue(order: Order["items"][number], pattern: RegExp) {
  const parsed = z.array(attributeSchema).safeParse(order.attributesSnapshot);
  if (!parsed.success) return null;
  return (
    parsed.data.find((entry) => pattern.test(`${entry.key ?? ""} ${entry.name ?? ""}`))
      ?.value ?? null
  );
}

function statusMessage(status: string) {
  switch (status) {
    case "PENDING":
      return { text: "Order placed", tone: "text-[#a67c00]" };
    case "CONFIRMED":
      return { text: "Order confirmed", tone: "text-green-600" };
    case "PROCESSING":
      return { text: "Being prepared for dispatch", tone: "text-green-600" };
    case "SHIPPED":
      return { text: "Shipped and on its way", tone: "text-green-600" };
    case "DELIVERED":
      return { text: "Delivered", tone: "text-green-700" };
    case "CANCELLED":
      return { text: "Cancelled", tone: "text-red-600" };
    case "REFUNDED":
      return { text: "Refunded", tone: "text-[#6b7280]" };
    case "PARTIALLY_REFUNDED":
      return { text: "Partially refunded", tone: "text-[#6b7280]" };
    default:
      return { text: status.toLowerCase(), tone: "text-[#6b7280]" };
  }
}

const selectClass =
  "min-h-12 rounded-lg border border-[#e5e2da] bg-white px-4 text-base text-[#29364a]";

export function MyOrders({ onReturn }: { onReturn?: () => void }) {
  const { user } = useAccount();
  const [orders, setOrders] = useState<Order[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [period, setPeriod] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const requestId = useRef(0);

  const isCustomer =
    user.roles.length > 0 && user.roles.every(({ role }) => role.key === "CUSTOMER");

  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(search.trim()), 350);
    return () => window.clearTimeout(timer);
  }, [search]);

  const load = useCallback(
    async (nextPage: number, replace: boolean) => {
      const id = ++requestId.current;
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams({
          limit: String(PAGE_SIZE),
          page: String(nextPage),
        });
        if (query) params.set("q", query);
        const range = periodRange(period);
        if (range.from) params.set("from", range.from.toISOString());
        if (range.to) params.set("to", range.to.toISOString());
        const statuses = statusFilters.find(
          (item) => item.value === statusFilter,
        )?.statuses;
        if (statuses) params.set("statuses", statuses);
        const { data, meta } = await apiGetPage<unknown>(`/orders?${params}`);
        if (id !== requestId.current) return;
        const parsed = z.array(orderSchema).parse(data);
        if (parsed.some((order) => order.userId !== user.id)) {
          throw new Error("Order list contained another account's order.");
        }
        setOrders((current) => (replace ? parsed : [...current, ...parsed]));
        setTotal(meta.total);
        setPage(meta.page);
        setTotalPages(meta.totalPages);
      } catch (caught) {
        if (id !== requestId.current) return;
        console.error("Could not load orders:", caught);
        setError(
          caught instanceof StorefrontApiError && caught.status === 401
            ? "Your session has expired. Please sign in again."
            : "Your orders could not be loaded. Please try again.",
        );
      } finally {
        if (id === requestId.current) setLoading(false);
      }
    },
    [query, period, statusFilter, user.id],
  );

  useEffect(() => {
    if (!isCustomer) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(1, true);
  }, [load, isCustomer]);

  async function cancel(order: Order, item?: Order["items"][number]) {
    const lastActive =
      !item || order.items.filter((candidate) => !candidate.cancelledAt).length === 1;
    const message = !item
      ? `Cancel order ${order.orderNumber}? This cannot be undone and the whole order will be cancelled.`
      : lastActive
        ? `Cancel ${item.productNameSnapshot}? It is the last item, so the whole order will be cancelled. This cannot be undone.`
        : `Cancel ${item.productNameSnapshot}? This cannot be undone. The other items stay in the order.`;
    if (!window.confirm(message)) return;
    setCancelling(item ? item.id : order.orderNumber);
    setNotice("");
    setError("");
    try {
      const path = item
        ? `/orders/${encodeURIComponent(order.orderNumber)}/items/${item.id}/cancel`
        : `/orders/${encodeURIComponent(order.orderNumber)}/cancel`;
      await apiPost(path, {});
      const now = new Date().toISOString();
      setOrders((current) =>
        current.map((candidate) => {
          if (candidate.id !== order.id) return candidate;
          const items = candidate.items.map((entry) =>
            !item || entry.id === item.id ? { ...entry, cancelledAt: now } : entry,
          );
          const allCancelled = items.every((entry) => entry.cancelledAt);
          return {
            ...candidate,
            items,
            status: allCancelled || lastActive ? "CANCELLED" : candidate.status,
          };
        }),
      );
      setNotice(
        item && !lastActive
          ? `${item.productNameSnapshot} has been cancelled.`
          : `Order ${order.orderNumber} has been cancelled.`,
      );
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "The order could not be cancelled.",
      );
    } finally {
      setCancelling(null);
    }
  }

  if (!isCustomer) {
    return <p role="alert">Sign in with a customer account to see your orders.</p>;
  }

  const detailsHref = (order: Order) =>
    `/my-account/orders/${encodeURIComponent(order.orderNumber)}`;
  const filtered = Boolean(query || period || statusFilter);
  const buttonClass =
    "flex min-h-10 items-center justify-center gap-2 rounded border border-[#d6d9de] bg-white px-4 text-sm text-[#29364a] hover:border-[#a67c00] disabled:opacity-50";

  return (
    <div>
      <h3 className="text-3xl font-semibold text-[#111]">My Orders</h3>
      <p className="mt-2 text-lg text-[#6b7280]">Track or buy things again</p>

      <div className="relative mt-6">
        <label htmlFor="order-search" className="sr-only">
          Search in orders
        </label>
        <input
          id="order-search"
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="search in orders"
          className="min-h-14 w-full rounded-xl border border-[#e5e2da] bg-white px-5 pr-12 text-lg outline-none focus:border-[#a67c00]"
        />
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute right-5 top-1/2 size-5 -translate-y-1/2 text-[#6b7280]"
        />
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-3 text-lg text-[#29364a]">
        <span aria-live="polite">
          <strong>{total ?? "–"}</strong> {total === 1 ? "order" : "orders"} placed in
        </span>
        <label className="sr-only" htmlFor="order-period">
          Time period
        </label>
        <select
          id="order-period"
          className={selectClass}
          value={period}
          onChange={(event) => setPeriod(event.target.value)}
        >
          {periods.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
        <label className="sr-only" htmlFor="order-status">
          Order status
        </label>
        <select
          id="order-status"
          className={selectClass}
          value={statusFilter}
          onChange={(event) => setStatusFilter(event.target.value)}
        >
          {statusFilters.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      </div>

      {notice && (
        <p
          role="status"
          className="mt-5 border border-green-200 bg-green-50 p-3 text-sm text-green-800"
        >
          {notice}
        </p>
      )}
      {error && (
        <div
          role="alert"
          className="mt-5 flex flex-wrap items-center gap-4 border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          <span>{error}</span>
          <button
            type="button"
            className="underline"
            onClick={() => void load(1, true)}
          >
            Try again
          </button>
        </div>
      )}

      <div className="mt-6 space-y-6">
        {orders.map((order) => {
          const cancellable = CANCELLABLE.has(order.status);
          const activeCount = order.items.filter((entry) => !entry.cancelledAt).length;
          const status = statusMessage(order.status);
          return (
            <article
              key={order.id}
              aria-label={`Order ${order.orderNumber}`}
              className="rounded-lg border border-[#8f98a8] bg-[#fafafa] p-5 sm:p-7"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-sm text-[#29364a]">
                    <strong>Order ID #</strong>{" "}
                    <span className="break-all text-[#6b7280]">
                      {order.orderNumber}
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-[#6b7280]">
                    Placed {new Date(order.createdAt).toLocaleDateString()} ·{" "}
                    {formatPrice(Number(order.grandTotal))}
                    {order.payments[0] && (
                      <>
                        {" "}
                        ·{" "}
                        {order.payments[0].provider === "COD"
                          ? "Cash on delivery"
                          : "Paid online"}
                      </>
                    )}
                  </p>
                </div>
                {cancellable && activeCount > 1 && (
                  <button
                    type="button"
                    disabled={cancelling !== null}
                    onClick={() => void cancel(order)}
                    className="rounded border border-red-400 bg-white px-4 py-2 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                  >
                    {cancelling === order.orderNumber
                      ? "Cancelling…"
                      : "Cancel Entire Order"}
                  </button>
                )}
              </div>
              <div className="mt-5 space-y-6">
                {order.items.map((item) => {
                  const color = attributeValue(item, /colou?r/i);
                  const size = attributeValue(item, /size/i);
                  const itemCancelled = Boolean(item.cancelledAt);
                  const itemStatus = itemCancelled
                    ? { text: "Item cancelled", tone: "text-red-600" }
                    : item.processingAt && order.status === "CONFIRMED"
                      ? statusMessage("PROCESSING")
                      : status;
                  const itemCancellable = cancellable && !itemCancelled;
                  return (
                    <div key={item.id}>
                      <p
                        className={`flex items-center gap-3 text-lg ${itemStatus.tone}`}
                      >
                        <Package
                          aria-hidden="true"
                          className="size-8"
                          strokeWidth={1.5}
                        />
                        <span className="text-[#29364a]">
                          <strong className={itemStatus.tone}>{itemStatus.text}</strong>
                        </span>
                      </p>
                      <div className="mt-3 rounded-xl border border-[#e5e2da] bg-white p-3">
                        <Link
                          href={detailsHref(order)}
                          className="flex items-center gap-4"
                          aria-label={`View details for ${item.productNameSnapshot}`}
                        >
                          <span className="size-[90px] shrink-0 overflow-hidden rounded-lg bg-[#efece4]">
                            {item.imageUrl && (
                              // eslint-disable-next-line @next/next/no-img-element -- admin-supplied image
                              <img
                                src={item.imageUrl}
                                alt=""
                                loading="lazy"
                                className="size-full object-cover"
                              />
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-lg text-[#29364a]">
                              {item.productNameSnapshot}
                            </span>
                            <span className="mt-1 block text-sm text-[#6b7280]">
                              {color && (
                                <>
                                  <strong className="text-[#29364a]">Color:</strong>{" "}
                                  {color}
                                </>
                              )}
                              {color && size && " | "}
                              {size && (
                                <>
                                  <strong className="text-[#29364a]">Size:</strong>{" "}
                                  {size}
                                </>
                              )}
                              {!color && !size && item.variantNameSnapshot}
                            </span>
                            <span className="mt-1 block text-sm text-[#6b7280]">
                              Qty {item.quantity} ·{" "}
                              {formatPrice(Number(item.lineTotal))}
                            </span>
                          </span>
                          <span aria-hidden="true" className="text-2xl text-[#8f98a8]">
                            ›
                          </span>
                        </Link>
                        <div className="mt-3 grid gap-3 sm:grid-cols-2">
                          {itemCancellable && (
                            <button
                              type="button"
                              className={buttonClass}
                              disabled={cancelling !== null}
                              onClick={() => void cancel(order, item)}
                            >
                              {cancelling === item.id ? "Cancelling…" : "Cancel"}
                            </button>
                          )}
                          {!itemCancelled &&
                            ["PENDING", "CONFIRMED", "PROCESSING", "SHIPPED"].includes(
                              order.status,
                            ) && (
                              <Link
                                href={`${detailsHref(order)}/tracking`}
                                className={`${buttonClass} ${itemCancellable ? "" : "sm:col-span-2"}`}
                              >
                                <User aria-hidden="true" className="size-4" /> Track
                              </Link>
                            )}
                          {!itemCancelled && order.status === "DELIVERED" && (
                            <>
                              {onReturn && (
                                <button
                                  type="button"
                                  className={buttonClass}
                                  onClick={onReturn}
                                >
                                  Return
                                </button>
                              )}
                              {item.productSlug ? (
                                <>
                                  <Link
                                    href={`/products/${encodeURIComponent(item.productSlug)}#reviews`}
                                    className={buttonClass}
                                  >
                                    Write a review
                                  </Link>
                                  <Link
                                    href={`/products/${encodeURIComponent(item.productSlug)}`}
                                    className={buttonClass}
                                  >
                                    Buy again
                                  </Link>
                                </>
                              ) : (
                                <Link href={detailsHref(order)} className={buttonClass}>
                                  View details
                                </Link>
                              )}
                            </>
                          )}
                          {(itemCancelled ||
                            ["CANCELLED", "REFUNDED", "PARTIALLY_REFUNDED"].includes(
                              order.status,
                            )) && (
                            <Link
                              href={detailsHref(order)}
                              className={`${buttonClass} sm:col-span-2`}
                            >
                              View details
                            </Link>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </article>
          );
        })}
      </div>

      {loading && (
        <p role="status" className="mt-6">
          Loading orders…
        </p>
      )}
      {!loading && !error && orders.length === 0 && (
        <div className="mt-8 rounded-lg border border-[#e5e2da] bg-white p-8 text-center">
          <p className="text-lg">
            {filtered
              ? "No orders match your search."
              : "You have not placed any orders yet."}
          </p>
          {filtered ? (
            <button
              type="button"
              className="mt-4 underline"
              onClick={() => {
                setSearch("");
                setPeriod("");
                setStatusFilter("");
              }}
            >
              Clear filters
            </button>
          ) : (
            <Link href="/products" className="mt-4 inline-block underline">
              Start shopping
            </Link>
          )}
        </div>
      )}
      {!loading && page < totalPages && (
        <button
          type="button"
          onClick={() => void load(page + 1, false)}
          className="mt-6 rounded border border-[#35483a] px-6 py-3 text-sm"
        >
          Load more orders
        </button>
      )}
    </div>
  );
}
