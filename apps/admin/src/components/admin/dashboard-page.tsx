"use client";

import { useEffect, useState, type FormEvent } from "react";
import { getAuthData } from "@/lib/auth-client";
import { DashboardPanels, money, type Analytics, type DateRange } from "./dashboard-panels";

const dayMs = 86_400_000;

function defaultRange() {
  const today = new Date();
  const end = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  return {
    from: new Date(end - 29 * dayMs).toISOString().slice(0, 10),
    to: new Date(end).toISOString().slice(0, 10),
  };
}

function TrendCard({ label, value, previous, values, currency = false }: {
  label: string;
  value: number;
  previous: number;
  values: number[];
  currency?: boolean;
}) {
  const max = Math.max(...values, 1);
  const points = values.map((point, index) =>
    `${values.length === 1 ? 50 : (index / (values.length - 1)) * 100},${35 - (point / max) * 30}`,
  ).join(" ");
  const change = previous === 0 ? (value === 0 ? 0 : null) : ((value - previous) / previous) * 100;
  return (
    <section className="rounded-2xl border border-[#e8ebf0] bg-white p-5">
      <p className="text-sm text-[#778296]">{label}</p>
      <p className="mt-3 text-2xl font-semibold text-[#202d3f]">{currency ? money(value) : value.toLocaleString("en-IN")}</p>
      <p className={`mt-2 text-xs ${change === null ? "text-[#778296]" : change < 0 ? "text-rose-700" : "text-emerald-700"}`}>
        {change === null ? "Previous period was zero" : `${change > 0 ? "+" : ""}${change.toFixed(1)}% vs previous period`}
      </p>
      <svg aria-hidden="true" viewBox="0 0 100 40" preserveAspectRatio="none" className="mt-4 h-14 w-full">
        {values.length === 1
          ? <circle cx="50" cy={35 - (values[0] / max) * 30} r="2" fill="#688b72" />
          : <polyline points={points} fill="none" stroke="#688b72" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />}
      </svg>
    </section>
  );
}

export function DashboardPage() {
  const [range, setRange] = useState(defaultRange);
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(range.to);
  const [formError, setFormError] = useState("");
  const [analytics, setAnalytics] = useState<Analytics | null>(null);
  const [error, setError] = useState(false);
  const [exportFormat, setExportFormat] = useState<"pdf" | "excel">("pdf");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [exportRange, setExportRange] = useState<DateRange | null>(null);

  async function exportReport() {
    if (!analytics || exporting) return;
    setExportError("");
    setExporting(true);
    setExportRange(range);
    try {
      const { exportDashboardReport } = await import("@/lib/dashboard-report");
      await exportDashboardReport(exportFormat, analytics, range);
    } catch (caught) {
      console.error("Could not export dashboard report:", caught);
      setExportError(caught instanceof Error ? caught.message : "The report could not be exported.");
    } finally {
      setExporting(false);
    }
  }

  useEffect(() => {
    let active = true;
    getAuthData<Analytics>(`/dashboard/analytics?${new URLSearchParams(range)}`)
      .then((data) => {
        if (active) setAnalytics(data);
      })
      .catch((caught: unknown) => {
        console.error("Could not load dashboard:", caught);
        if (active) setError(true);
      });
    return () => { active = false; };
  }, [range]);

  function selectRange(next: DateRange) {
    setFrom(next.from);
    setTo(next.to);
    setFormError("");
    setError(false);
    setAnalytics(null);
    setRange(next);
  }

  function applyRange(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const start = Date.parse(`${from}T00:00:00Z`);
    const end = Date.parse(`${to}T00:00:00Z`);
    if (!from || !to || !Number.isFinite(start) || !Number.isFinite(end) || end < start || end - start >= 366 * dayMs) {
      setFormError("Select a valid date range of up to 366 days.");
      return;
    }
    selectRange({ from, to });
  }

  return (
    <div>
      <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-[30px] font-semibold text-[#182334]">Overview Dashboard</h1>
          <p className="mt-1 text-sm text-[#778296]">Track your store performance over time.</p>
        </div>
        <form onSubmit={applyRange} className="flex flex-wrap items-end gap-3">
          <label className="text-xs font-medium text-[#4f5b6d]">From
            <input type="date" required min="1970-01-01" max="9998-12-31" value={from} onChange={(event) => setFrom(event.target.value)} className="mt-1 block rounded-lg border border-[#e5e9ef] bg-white px-3 py-2 text-sm" />
          </label>
          <label className="text-xs font-medium text-[#4f5b6d]">To
            <input type="date" required min="1970-01-01" max="9998-12-31" value={to} onChange={(event) => setTo(event.target.value)} className="mt-1 block rounded-lg border border-[#e5e9ef] bg-white px-3 py-2 text-sm" />
          </label>
          <button type="submit" className="rounded-lg bg-[#202d3f] px-4 py-2 text-sm font-medium text-white hover:bg-[#34445b]">Apply</button>
        </form>
      </div>
      {formError && <p role="alert" className="mt-3 text-sm text-rose-700">{formError}</p>}
      <p className="mt-4 text-xs text-[#778296]">Dates are inclusive and use UTC. Comparisons use the preceding period of equal length.</p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <label className="text-xs font-medium text-[#4f5b6d]">Report format
          <select value={exportFormat} onChange={(event) => setExportFormat(event.target.value === "excel" ? "excel" : "pdf")} disabled={exporting} className="mt-1 block rounded-lg border border-[#e5e9ef] bg-white px-3 py-2 text-sm">
            <option value="pdf">PDF</option>
            <option value="excel">Excel (.xlsx)</option>
          </select>
        </label>
        <button type="button" onClick={exportReport} disabled={!analytics || error || exporting} className="rounded-lg bg-[#202d3f] px-4 py-2 text-sm font-medium text-white hover:bg-[#34445b] disabled:cursor-not-allowed disabled:opacity-50">
          {exporting ? "Preparing report…" : "Export report"}
        </button>
      </div>
      {exporting && exportRange && <p role="status" className="mt-2 text-xs text-[#778296]">Preparing the {exportRange.from} to {exportRange.to} report. Large reports may take time.</p>}
      {analytics && (!analytics.permissions.canViewOrders || !analytics.permissions.canViewCustomers) && <p className="mt-2 text-xs text-[#778296]">Detailed order and customer sections require their respective read permissions; unavailable sections will be omitted.</p>}
      {exportError && <p role="alert" className="mt-2 text-sm text-rose-700">Report export failed: {exportError}</p>}
      {error ? (
        <p role="alert" className="mt-6 text-rose-700">Dashboard data could not be loaded. Check your permissions and try again.</p>
      ) : !analytics ? (
        <p role="status" className="mt-6">Loading dashboard…</p>
      ) : (
        <>
          <div className="mt-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {([
              ["Order revenue", "revenue", true],
              ["Total orders", "orders", false],
              ["New active accounts", "users", false],
              ["Pending orders", "pending", false],
            ] as const).map(([label, key, currency]) => (
              <TrendCard key={key} label={label} value={Number(analytics.current[key])} previous={Number(analytics.previous[key])} values={analytics.series.map((day) => Number(day[key]))} currency={currency} />
            ))}
          </div>
          <p className="mt-3 text-xs text-[#778296]">Revenue excludes orders currently pending or cancelled. Orders and accounts are grouped by creation date; account and order statuses are current, not historical.</p>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {([["Active products", analytics.totalProducts], ["Low-stock inventory records", analytics.lowStockProducts]] as const).map(([label, value]) => (
              <section key={label} className="rounded-2xl border border-[#e8ebf0] bg-white p-5">
                <p className="text-sm text-[#778296]">{label} <span className="text-xs">(current)</span></p>
                <p className="mt-3 text-2xl font-semibold text-[#202d3f]">{value.toLocaleString("en-IN")}</p>
              </section>
            ))}
          </div>
          <DashboardPanels analytics={analytics} range={range} onRangeChange={selectRange} />
          <details className="mt-5 rounded-2xl border border-[#e8ebf0] bg-white p-5">
            <summary className="cursor-pointer font-semibold">Daily trend data</summary>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead><tr className="border-b"><th className="p-2">Date (UTC)</th><th className="p-2">Revenue</th><th className="p-2">Orders</th><th className="p-2">New active accounts</th><th className="p-2">Pending orders</th></tr></thead>
                <tbody>{analytics.series.map((day) => <tr key={day.day} className="border-b border-[#edf0f4]"><td className="p-2">{day.day}</td><td className="p-2">{money(day.revenue)}</td><td className="p-2">{day.orders}</td><td className="p-2">{day.users}</td><td className="p-2">{day.pending}</td></tr>)}</tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </div>
  );
}
