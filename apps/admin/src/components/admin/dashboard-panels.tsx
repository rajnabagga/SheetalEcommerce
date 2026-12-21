"use client";

import Link from "next/link";
import { useState } from "react";
import { ReviewStars, StatusPill } from "@/components/admin/ui";

export type Metrics = { revenue: string; orders: number; users: number; pending: number };
type Day = Metrics & { day: string };
export type DateRange = { from: string; to: string };
export type Analytics = {
  current: Metrics;
  previous: Metrics;
  series: Day[];
  totalProducts: number;
  lowStockProducts: number;
  recentOrders: {
    id: string;
    orderNumber: string;
    status: string;
    grandTotal: string;
    customerName?: string;
  }[];
  newUsers: { id: string; firstName: string | null; lastName: string | null; createdAt: string }[] | null;
  topProducts: { id: string | null; name: string; image: string | null; units: number; revenue: string }[];
  topReviews: { id: string; rating: number; title: string | null; body: string | null; productName: string | null; reviewerName: string }[] | null;
  permissions: { canViewCustomers: boolean; canViewOrders: boolean; canViewProducts: boolean };
};

const dayMs = 86_400_000;
export const money = (value: string | number) =>
  `₹${Number(value).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const shortDate = (date: string) =>
  new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date.slice(0, 10)}T00:00:00Z`));
const isoDay = (time: number) => new Date(time).toISOString().slice(0, 10);
const panelClass = "rounded-2xl border border-[#e5ebf3] bg-white p-5 shadow-sm sm:p-7";
const linkClass = "text-sm font-semibold text-[#625cff] hover:underline";

function SalesTrends({ analytics, range, onRangeChange }: {
  analytics: Analytics;
  range: DateRange;
  onRangeChange: (range: DateRange) => void;
}) {
  const [metric, setMetric] = useState<"orders" | "revenue">("orders");
  const [selected, setSelected] = useState(0);
  const series = analytics.series;
  const currentIndex = Math.min(selected, series.length - 1);
  const currentDay = series[currentIndex];
  const values = series.map((entry) => Number(entry[metric]));
  const max = Math.max(...values, 1);
  const points = values.map((value, index) => ({
    x: values.length === 1 ? 50 : index * 100 / (values.length - 1),
    y: 90 - value / max * 80,
  }));
  const line = points.map(({ x, y }) => `${x},${y}`).join(" ");
  const area = `0,90 ${line} 100,90`;
  const days = series.length;
  const start = Date.parse(`${range.from}T00:00:00Z`);
  const end = Date.parse(`${range.to}T00:00:00Z`);
  const minDate = Date.parse("1970-01-01T00:00:00Z");
  const maxDate = Date.parse("9998-12-31T00:00:00Z");

  function shift(direction: number) {
    const newStart = start + direction * days * dayMs;
    const newEnd = end + direction * days * dayMs;
    if (newStart >= minDate && newEnd <= maxDate) {
      onRangeChange({ from: isoDay(newStart), to: isoDay(newEnd) });
      setSelected(0);
    }
  }

  function preset(length: number) {
    const newStart = end - (length - 1) * dayMs;
    if (newStart >= minDate) {
      onRangeChange({ from: isoDay(newStart), to: range.to });
      setSelected(0);
    }
  }

  return (
    <section className={panelClass}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-[#142039]">Sales &amp; Revenue Trends</h2>
          <p className="mt-1 text-sm text-[#8a9bb5]">Daily totals for the selected period</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-lg border border-[#e5ebf3] text-sm font-medium text-[#526783]">
            <button type="button" aria-label="Previous date range" disabled={start - days * dayMs < minDate} onClick={() => shift(-1)} className="px-3 py-2 disabled:opacity-30">‹</button>
            <span>{shortDate(range.from)}{range.from.slice(0, 4) !== range.to.slice(0, 4) ? ` ${range.from.slice(0, 4)}` : ""} – {shortDate(range.to)} {range.to.slice(0, 4)} UTC</span>
            <button type="button" aria-label="Next date range" disabled={end + days * dayMs > maxDate} onClick={() => shift(1)} className="px-3 py-2 disabled:opacity-30">›</button>
          </div>
          <div role="group" aria-label="Date range presets" className="flex rounded-lg bg-[#f0f3f8] p-1">
            {([["Week", 7], ["Month", 30], ["Year", 365]] as const).map(([label, length]) => (
              <button key={label} type="button" aria-pressed={days === length} disabled={end - (length - 1) * dayMs < minDate} onClick={() => preset(length)} className={`rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-30 ${days === length ? "bg-white text-[#625cff] shadow-sm" : "text-[#637590]"}`}>{label}</button>
            ))}
          </div>
        </div>
      </div>
      <div role="group" aria-label="Chart metric" className="mt-6 inline-flex rounded-lg bg-[#f0f3f8] p-1">
        {([["orders", "Sales"], ["revenue", "Revenue"]] as const).map(([key, label]) => (
          <button type="button" key={key} aria-pressed={metric === key} onClick={() => setMetric(key)} className={`rounded-md px-4 py-1.5 text-sm font-medium ${metric === key ? "bg-white text-[#625cff] shadow-sm" : "text-[#637590]"}`}>{label}</button>
        ))}
      </div>
      <div className="mt-5 flex items-center justify-between gap-3 text-xs text-[#778ba7]">
        <span>{shortDate(currentDay.day)}: <strong className="text-[#273753]">{metric === "orders" ? `${currentDay.orders} orders` : money(currentDay.revenue)}</strong></span>
        <span>{metric === "orders" ? "All orders" : "Excludes pending and cancelled orders"}</span>
      </div>
      <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className="mt-2 h-52 w-full"
        onMouseMove={(event) => {
          const bounds = event.currentTarget.getBoundingClientRect();
          setSelected(Math.max(0, Math.min(series.length - 1, Math.round((event.clientX - bounds.left) / bounds.width * (series.length - 1)))));
        }}>
        <line x1="0" x2="100" y1="90" y2="90" stroke="#e9eef6" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        <polygon points={area} fill="#625cff" opacity="0.08" />
        {points.length === 1
          ? <circle cx={points[0].x} cy={points[0].y} r="1.5" fill="#625cff" />
          : <polyline points={line} fill="none" stroke="#625cff" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />}
        <line x1={points[currentIndex].x} x2={points[currentIndex].x} y1="5" y2="90" stroke="#aab7ca" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="flex justify-between text-xs text-[#8a9bb5]"><span>{shortDate(range.from)}</span><span>{shortDate(range.to)}</span></div>
      <label className="mt-4 block text-xs text-[#778ba7]">Explore daily values
        <input aria-label="Select day in chart" type="range" min={0} max={series.length - 1} value={currentIndex} onChange={(event) => setSelected(Number(event.target.value))} className="mt-1 block w-full accent-[#625cff]" />
      </label>
    </section>
  );
}

export function DashboardPanels({ analytics, range, onRangeChange }: {
  analytics: Analytics;
  range: DateRange;
  onRangeChange: (range: DateRange) => void;
}) {
  return (
    <div className="mt-6 space-y-5">
      <div className="grid gap-5 xl:grid-cols-[2fr_1fr]">
        <SalesTrends analytics={analytics} range={range} onRangeChange={onRangeChange} />
        <section className={panelClass}>
          <div className="flex justify-between gap-3">
            <h2 className="text-xl font-semibold text-[#142039]">New Users</h2>
            {analytics.permissions.canViewCustomers && <Link href="/customers" className={linkClass}>View all →</Link>}
          </div>
          <p className="mt-1 text-xs text-[#8a9bb5]">Currently active accounts created in this range</p>
          {analytics.newUsers === null ? (
            <p className="mt-12 text-center text-sm text-[#8a9bb5]">Customer permission required to view users.</p>
          ) : analytics.newUsers.length === 0 ? (
            <p className="mt-12 text-center text-sm text-[#8a9bb5]">No new users in this date range.</p>
          ) : (
            <ul className="mt-5 divide-y divide-[#edf1f6]">{analytics.newUsers.map((user) => (
              <li key={user.id} className="flex items-center justify-between gap-3 py-4 text-sm">
                <span className="font-medium text-[#273753]">{[user.firstName, user.lastName].filter(Boolean).join(" ") || "Unnamed account"}</span>
                <span className="text-xs text-[#8a9bb5]">{shortDate(user.createdAt)} UTC</span>
              </li>
            ))}</ul>
          )}
        </section>
      </div>
      <div className="grid gap-5 xl:grid-cols-2">
        <section className={panelClass}>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div><p className="text-xs font-semibold uppercase tracking-wider text-[#625cff]">● Top performers</p><h2 className="mt-2 text-xl font-semibold text-[#142039]">Best Selling Products</h2></div>
            {analytics.permissions.canViewProducts && <Link href="/products" className={linkClass}>See all products →</Link>}
          </div>
          <p className="mt-2 text-xs text-[#8a9bb5]">By units sold; excludes cancelled items and pending or cancelled orders. Revenue is item line totals.</p>
          {analytics.topProducts.length === 0 ? <p className="mt-8 text-sm text-[#8a9bb5]">No products sold in this date range.</p> : (
            <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[400px] text-left text-sm">
              <thead className="border-b border-[#edf1f6] text-xs uppercase text-[#9aabc1]"><tr><th className="py-3">Product</th><th className="py-3">Units sold</th><th className="py-3 text-right">Revenue</th></tr></thead>
              <tbody>{analytics.topProducts.map((product, index) => (
                <tr key={`${product.id ?? "removed"}-${product.name}`} className="border-b border-[#f1f3f7]">
                  <td className="py-3"><div className="flex items-center gap-3"><span className="text-xs font-semibold text-[#625cff]">{String(index + 1).padStart(2, "0")}</span>
                    <span className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#f0f3f8] text-xs text-[#8a9bb5]">
                      {product.image ? (
                        // eslint-disable-next-line @next/next/no-img-element -- product images may use admin-provided URLs
                        <img src={product.image} alt="" className="h-full w-full object-cover" />
                      ) : "—"}
                    </span><span className="font-medium text-[#273753]">{product.name}</span></div></td>
                  <td className="py-3 text-[#526783]">{product.units.toLocaleString("en-IN")}</td><td className="py-3 text-right font-semibold text-[#625cff]">{money(product.revenue)}</td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </section>
        <section className={panelClass}>
          <div className="flex justify-between gap-3"><h2 className="text-xl font-semibold text-[#142039]">Recent Orders</h2>{analytics.permissions.canViewOrders && <Link href="/orders" className={linkClass}>See all orders →</Link>}</div>
          <p className="mt-2 text-xs text-[#8a9bb5]">Most recent orders created in this date range</p>
          {analytics.recentOrders.length === 0 ? <p className="mt-8 text-sm text-[#8a9bb5]">No orders in this date range.</p> : (
            <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[450px] text-left text-sm">
              <thead className="border-b border-[#edf1f6] text-xs uppercase text-[#9aabc1]"><tr><th className="py-3">Order ID</th>{analytics.permissions.canViewOrders && <th className="py-3">Customer</th>}<th className="py-3">Amount</th><th className="py-3 text-right">Status</th></tr></thead>
              <tbody>{analytics.recentOrders.map((order) => (
                <tr key={order.id} className="border-b border-[#f1f3f7]"><td className="py-4 font-semibold text-[#625cff]">{order.orderNumber}</td>{analytics.permissions.canViewOrders && <td className="py-4 text-[#273753]">{order.customerName}</td>}<td className="py-4 font-medium">{money(order.grandTotal)}</td><td className="py-4 text-right"><span className="inline-flex"><StatusPill status={order.status.replaceAll("_", " ")} /></span></td></tr>
              ))}</tbody>
            </table></div>
          )}
        </section>
      </div>
      <section className={panelClass}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-3 text-xl font-semibold text-[#142039]">
            <span aria-hidden="true" className="rounded-lg bg-amber-50 px-2 py-1 text-[#f6a900]">★</span>
            Top Reviews
          </h2>
          {analytics.topReviews !== null && <Link href="/reviews" className={linkClass}>See all reviews →</Link>}
        </div>
        <p className="mt-2 text-xs text-[#8a9bb5]">Highest-rated published reviews in this date range</p>
        {analytics.topReviews === null ? (
          <p className="mt-8 text-sm text-[#8a9bb5]">Review permission required to view reviews.</p>
        ) : analytics.topReviews.length === 0 ? (
          <p className="mt-8 text-sm text-[#8a9bb5]">No published reviews in this date range.</p>
        ) : (
          <ul className="mt-4 divide-y divide-[#edf1f6]">
            {analytics.topReviews.map((review) => (
              <li key={review.id} className="flex gap-4 py-5">
                <span aria-hidden="true" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-[#e6f8ed] text-sm font-semibold text-[#19834c]">
                  {review.reviewerName.split(/\s+/).slice(0, 2).map((part) => part.charAt(0)).join("").toUpperCase()}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="font-semibold text-[#142039]">{review.reviewerName}</p>
                    <ReviewStars rating={review.rating} />
                  </div>
                  {review.title && <p className="mt-1 text-sm font-medium text-[#526783]">{review.title}</p>}
                  {review.body && <p className="mt-1 whitespace-pre-wrap break-words text-sm text-[#778ba7]">{review.body}</p>}
                  <p className="mt-2 text-xs text-[#8a9bb5]">{review.productName ?? "Product unavailable"}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
