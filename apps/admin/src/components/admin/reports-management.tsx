"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { DataTable, PageHeading } from "@/components/admin/ui";
import { getAuthData } from "@/lib/auth-client";

const reports = [
  { kind: "orders", group: "Sales", label: "Orders", note: "Orders created in the range, including all statuses. Totals are order amounts, not collected payments." },
  { kind: "products", group: "Products & inventory", label: "Products", note: "Current non-deleted products and base prices; the date range does not apply." },
  { kind: "inventory", group: "Products & inventory", label: "Inventory", note: "Current inventory by variant and location, including inactive locations; the date range does not apply." },
  { kind: "customers", group: "Customers", label: "Customers", note: "Active and suspended customer-only accounts created in the range; excludes deleted accounts." },
  { kind: "payments", group: "Payments & refunds", label: "Payments", note: "Payment attempts created in the range, including pending and failed attempts." },
  { kind: "refunds", group: "Payments & refunds", label: "Refunds", note: "Refund requests created in the range, including pending, failed and successful refunds." },
  { kind: "shipments", group: "Shipping & returns", label: "Shipments", note: "Shipments created in the range; status and dates reflect current records." },
  { kind: "returns", group: "Shipping & returns", label: "Returns", note: "Return requests made in the range; statuses reflect current records." },
] as const;
type Kind = typeof reports[number]["kind"];
type Capabilities = Record<Kind, boolean>;
type Page = { columns: string[]; rows: string[][]; next: string | null };
type Range = { from: string; to: string };
const dayMs = 86_400_000;
const buttonClass = "rounded-lg border border-[#dfe4eb] px-4 py-2 text-sm font-medium hover:bg-[#f5f7f8] disabled:opacity-50";
const fieldClass = "mt-1 block h-10 w-full rounded-lg border border-[#dfe4eb] bg-white px-3 text-sm text-[#344054]";
const errorMessage = (error: unknown) => error instanceof Error ? error.message : "The request failed.";
function defaultRange(): Range {
  const now = new Date();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return { from: new Date(today - 29 * dayMs).toISOString().slice(0, 10), to: new Date(today).toISOString().slice(0, 10) };
}
function validDate(value: string) {
  const date = new Date(`${value}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= "1970-01-01" && value <= "9998-12-31" &&
    !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function path(kind: Kind, range: Range, after?: string | null) {
  const params = new URLSearchParams({ kind, ...range });
  if (after) params.set("after", after);
  return `/reports?${params}`;
}

export function ReportsManagement() {
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [capabilityError, setCapabilityError] = useState("");
  const [kind, setKind] = useState<Kind>("orders");
  const [range, setRange] = useState<Range>(defaultRange);
  const [from, setFrom] = useState(range.from);
  const [to, setTo] = useState(range.to);
  const [formError, setFormError] = useState("");
  const [page, setPage] = useState<Page | null>(null);
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [pageIndex, setPageIndex] = useState(0);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState("");
  const [progress, setProgress] = useState(0);
  const exportInFlight = useRef(false);
  const selected = reports.find((report) => report.kind === kind)!;

  useEffect(() => {
    let active = true;
    getAuthData<Capabilities>("/reports/capabilities")
      .then((data) => { if (active) { setCapabilities(data); setCapabilityError(""); } })
      .catch((caught: unknown) => { if (active) { setCapabilities(null); setCapabilityError(errorMessage(caught)); } });
    return () => { active = false; };
  }, [reload]);
  useEffect(() => {
    if (!capabilities?.[kind]) return;
    let active = true;
    getAuthData<Page>(path(kind, range, cursors[pageIndex]))
      .then((data) => { if (active) { setPage(data); setError(""); } })
      .catch((caught: unknown) => { if (active) { setPage(null); setError(errorMessage(caught)); } });
    return () => { active = false; };
  }, [kind, range, capabilities, cursors, pageIndex, reload]);

  function reset() { setPage(null); setError(""); setCursors([null]); setPageIndex(0); }
  function changeKind(next: Kind) { reset(); setKind(next); setExportError(""); }
  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / dayMs;
    if (!validDate(from) || !validDate(to) || days < 0 || days >= 366) {
      setFormError("Select a valid inclusive UTC date range of up to 366 days."); return;
    }
    setFormError(""); setExportError(""); reset(); setRange({ from, to });
  }
  async function download(format: "csv" | "excel") {
    if (!page || exportInFlight.current) return;
    exportInFlight.current = true; setExporting(true); setExportError(""); setProgress(0);
    try {
      const rows: string[][] = [];
      let after: string | null = null;
      const seen = new Set<string>();
      let columns: string[] | null = null;
      do {
        const batch: Page = await getAuthData(path(kind, range, after));
        if (columns && JSON.stringify(columns) !== JSON.stringify(batch.columns)) throw new Error("Report columns changed during export.");
        columns = batch.columns;
        rows.push(...batch.rows);
        if (rows.length > 100_000) throw new Error("Export exceeds 100,000 rows. Choose a smaller date range.");
        setProgress(rows.length);
        if (batch.next && seen.has(batch.next)) throw new Error("Report pagination did not advance.");
        if (batch.next) seen.add(batch.next);
        after = batch.next;
      } while (after);
      const { exportReport } = await import("@/lib/reports-export");
      await exportReport(format, `sheetal-${kind}-${range.from}-${range.to}`, columns ?? [], rows);
    } catch (caught) { setExportError(errorMessage(caught)); }
    finally { exportInFlight.current = false; setExporting(false); }
  }

  return <>
    <PageHeading eyebrow="Analytics" title="Reports" description="Review and download store reports by area and date." />
    {capabilityError ? <p role="alert" className="rounded-lg bg-rose-50 p-4 text-sm text-rose-700">Could not load report permissions: {capabilityError} <button type="button" className="underline" onClick={() => setReload((value) => value + 1)}>Retry</button></p> : !capabilities ? <p role="status">Loading report permissions...</p> : <>
      <form className="mb-5 flex flex-wrap items-end gap-3" onSubmit={apply}>
        <label className="text-xs font-medium text-[#475467]">From (UTC)<input type="date" required min="1970-01-01" max="9998-12-31" value={from} disabled={exporting} onChange={(event) => setFrom(event.target.value)} className={fieldClass} /></label>
        <label className="text-xs font-medium text-[#475467]">To (UTC)<input type="date" required min="1970-01-01" max="9998-12-31" value={to} disabled={exporting} onChange={(event) => setTo(event.target.value)} className={fieldClass} /></label>
        <button type="submit" className={buttonClass} disabled={exporting}>Apply dates</button>
      </form>
      {formError && <p role="alert" className="mb-4 text-sm text-rose-700">{formError}</p>}
      <p className="mb-4 text-xs text-[#667085]">Applied range: {range.from} to {range.to}, inclusive UTC. Current statuses may change after the selected dates.</p>
      <div role="group" aria-label="Report type" className="mb-5 flex flex-wrap gap-2">{reports.map((report) => <button key={report.kind} type="button" aria-pressed={kind === report.kind} disabled={exporting} onClick={() => changeKind(report.kind)} className={`${buttonClass} ${kind === report.kind ? "border-[#273c31] bg-[#edf4ee] text-[#273c31]" : "bg-white"}`}>{report.label}</button>)}</div>
      <section className="overflow-hidden rounded-2xl border border-[#e8ebf0] bg-white">
        <div className="flex flex-wrap items-start justify-between gap-4 p-5"><div><p className="text-xs font-medium uppercase text-[#778296]">{selected.group}</p><h2 className="mt-1 text-lg font-semibold">{selected.label}</h2><p className="mt-2 max-w-2xl text-xs text-[#667085]">{selected.note}</p></div><div className="flex gap-2"><button type="button" className={buttonClass} disabled={!page || !capabilities[kind] || exporting} onClick={() => void download("csv")}>Download CSV</button><button type="button" className={buttonClass} disabled={!page || !capabilities[kind] || exporting} onClick={() => void download("excel")}>Download Excel</button></div></div>
        {exporting && <p role="status" className="px-5 pb-3 text-xs text-[#667085]">Preparing export: {progress.toLocaleString("en-IN")} rows. Records may change while exporting.</p>}
        {exportError && <p role="alert" className="px-5 pb-3 text-sm text-rose-700">Export failed: {exportError}</p>}
        {!capabilities[kind] ? <p role="alert" className="p-5 text-sm text-[#667085]">You do not have permission to view this report.</p> : error ? <p role="alert" className="p-5 text-sm text-rose-700">{error} <button type="button" className="underline" onClick={() => setReload((value) => value + 1)}>Retry</button></p> : !page ? <p role="status" className="p-5 text-sm text-[#667085]">Loading report...</p> : page.rows.length === 0 ? <p className="p-5 text-sm text-[#667085]">No records found.</p> : <DataTable><thead className="bg-[#f8fafb] text-xs text-[#667085]"><tr>{page.columns.map((column) => <th key={column} scope="col" className="whitespace-nowrap px-5 py-3 font-medium">{column}</th>)}</tr></thead><tbody>{page.rows.map((row, index) => <tr key={index} className="border-t border-[#edf0f4]">{row.map((cell, cellIndex) => <td key={cellIndex} className="max-w-80 break-words px-5 py-3">{cell || "—"}</td>)}</tr>)}</tbody></DataTable>}
        {page && <div className="flex items-center justify-between border-t border-[#edf0f4] p-5 text-xs text-[#667085]"><span>Page {pageIndex + 1} · {page.rows.length} rows</span><div className="flex gap-2"><button type="button" className={buttonClass} disabled={exporting || pageIndex === 0} onClick={() => { setPage(null); setPageIndex((value) => value - 1); }}>Previous</button><button type="button" className={buttonClass} disabled={exporting || !page.next} onClick={() => { if (!page.next) return; setCursors((value) => [...value.slice(0, pageIndex + 1), page.next]); setPage(null); setPageIndex((value) => value + 1); }}>Next</button></div></div>}
      </section>
    </>}
  </>;
}
