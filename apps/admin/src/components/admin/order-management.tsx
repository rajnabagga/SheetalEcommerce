"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/admin/icon";
import { ManualOrderDialog } from "@/components/admin/manual-order-dialog";
import { OrderShipping, type Shipment } from "@/components/admin/order-shipping";
import { getAuthData, patchAuthData, postAuthData } from "@/lib/auth-client";

type OrderStatus = "PENDING" | "CONFIRMED" | "PROCESSING" | "SHIPPED" | "DELIVERED" | "CANCELLED" | "PARTIALLY_REFUNDED" | "REFUNDED";
type Order = {
  id: string;
  orderNumber: string;
  email: string;
  status: OrderStatus;
  grandTotal: string;
  createdAt: string;
  checkoutProvider: string | null;
  user?: { firstName: string | null; lastName: string | null } | null;
  shippingAddressSnapshot: unknown;
  items: { id: string; productNameSnapshot: string; quantity: number; processingAt: string | null; cancelledAt: string | null }[];
  payments: { status: string; provider: string }[];
  shipments?: Shipment[];
};
type Summary = { revenue: string; statuses: Partial<Record<OrderStatus, number>> };

const transitions: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ["CANCELLED"],
  CONFIRMED: ["PROCESSING", "CANCELLED"],
  PROCESSING: ["CANCELLED"],
  SHIPPED: [],
  DELIVERED: [],
  CANCELLED: [],
  PARTIALLY_REFUNDED: [],
  REFUNDED: [],
};
const statuses = Object.keys(transitions) as OrderStatus[];
const statusLabel = (status: string) => status.replaceAll("_", " ");
const money = (amount: string) => `₹${Number(amount).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const errorMessage = (error: unknown) => error instanceof Error ? error.message : "The request failed.";
const dateLabel = (date: Date) => date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

function customerName(order: Order) {
  const name = [order.user?.firstName, order.user?.lastName].filter(Boolean).join(" ");
  if (name) return name;
  const address = order.shippingAddressSnapshot;
  if (address && typeof address === "object") {
    const data = address as Record<string, unknown>;
    if (typeof data.recipientName === "string" && data.recipientName.trim()) return data.recipientName;
    const nameParts = [data.firstName, data.lastName].filter((part): part is string => typeof part === "string" && part.length > 0);
    if (nameParts.length) return nameParts.join(" ");
  }
  return order.email;
}

function csvCell(value: string) {
  const safe = /^[\s]*[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function OrderManagement() {
  const [days, setDays] = useState("365");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadedQuery, setLoadedQuery] = useState("");
  const [exporting, setExporting] = useState(false);
  const [selected, setSelected] = useState<Order | null>(null);
  const [nextStatus, setNextStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const [shippingBusy, setShippingBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsReady, setDetailsReady] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [createdOrder, setCreatedOrder] = useState<string | null>(null);
  const currentQuery = useRef("");
  const detailsRequest = useRef(0);

  const range = useMemo(() => {
    const end = new Date();
    end.setHours(0, 0, 0, 0);
    end.setDate(end.getDate() + 1);
    const start = new Date(end);
    start.setDate(start.getDate() - Number(days));
    const last = new Date(end);
    last.setDate(last.getDate() - 1);
    return { from: start.toISOString(), to: end.toISOString(), label: `${dateLabel(start)} - ${dateLabel(last)}` };
  }, [days]);
  const dateQuery = useMemo(() => new URLSearchParams({ from: range.from, to: range.to }).toString(), [range]);
  const listQuery = useMemo(() => {
    const query = new URLSearchParams(dateQuery);
    if (search.trim()) query.set("q", search.trim());
    if (status) query.set("status", status);
    return query.toString();
  }, [dateQuery, search, status]);

  useEffect(() => {
    let active = true;
    currentQuery.current = listQuery;
    Promise.all([
      getAuthData<Order[]>(`/orders?${listQuery}&limit=24&page=1`),
      getAuthData<Summary>(`/orders/summary?${dateQuery}`),
    ]).then(([data, totals]) => {
      if (!active) return;
      setOrders(data);
      setLoadedQuery(listQuery);
      setSummary(totals);
      setPage(1);
      setHasMore(data.length === 24);
      setError(null);
    }).catch((caught: unknown) => {
      if (active) {
        setOrders(null);
        setSummary(null);
        setError(errorMessage(caught));
      }
    });
    return () => { active = false; };
  }, [dateQuery, listQuery, refresh]);

  const reload = useCallback(() => setRefresh((value) => value + 1), []);

  async function loadMore() {
    setLoadingMore(true);
    try {
      const data = await getAuthData<Order[]>(`/orders?${listQuery}&limit=24&page=${page + 1}`);
      if (currentQuery.current !== listQuery) return;
      setOrders((current) => [...(current ?? []), ...data]);
      setPage((current) => current + 1);
      setHasMore(data.length === 24);
      setError(null);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoadingMore(false);
    }
  }

  async function downloadReport() {
    setExporting(true);
    setError(null);
    try {
      const all: Order[] = [];
      let batch: Order[];
      let currentPage = 1;
      do {
        batch = await getAuthData<Order[]>(`/orders?${listQuery}&limit=100&page=${currentPage++}`);
        all.push(...batch);
      } while (batch.length === 100);
      const rows = [
        ["Order number", "Customer", "Email", "Date", "Items", "Amount", "Payment", "Status", "Shipment provider", "AWB"],
        ...all.map((order) => [order.orderNumber, customerName(order), order.email, order.createdAt, String(order.items.reduce((sum, item) => sum + item.quantity, 0)), order.grandTotal, order.checkoutProvider ?? order.payments[0]?.provider ?? "", statusLabel(order.status), order.shipments?.[0]?.provider ?? "", order.shipments?.[0]?.trackingNumber ?? ""]),
      ];
      const url = URL.createObjectURL(new Blob(["\uFEFF", rows.map((row) => row.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "orders-report.csv";
      link.click();
      URL.revokeObjectURL(url);
    } catch (caught) {
      setError(`Could not download report: ${errorMessage(caught)}`);
    } finally {
      setExporting(false);
    }
  }

  async function updateStatus() {
    if (!selected || !nextStatus) return;
    if (nextStatus === "CANCELLED") {
      const paid = selected.payments.some((payment) => ["CAPTURED", "AUTHORIZED", "PARTIALLY_REFUNDED"].includes(payment.status));
      const warning = paid ? " This does not issue a refund; handle any refund separately." : "";
      if (!window.confirm(`Cancel order ${selected.orderNumber}?${warning}`)) return;
    }
    setSaving(true);
    setActionError(null);
    try {
      await patchAuthData(`/orders/${selected.id}/status`, { status: nextStatus });
      setSelected(null);
      reload();
    } catch (caught) {
      setActionError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  async function updateItem(item: Order["items"][number], status: "PROCESSING" | "CANCELLED") {
    if (!selected) return;
    if (status === "CANCELLED") {
      const paid = selected.payments.some((payment) => ["CAPTURED", "AUTHORIZED", "PARTIALLY_REFUNDED"].includes(payment.status));
      const warning = paid ? " This does not issue a refund; handle any refund separately." : "";
      if (!window.confirm(`Cancel ${item.productNameSnapshot} (all ${item.quantity} units)?${warning}`)) return;
    }
    setSaving(true);
    setActionError(null);
    let updatedItem = false;
    try {
      const path = `/orders/${encodeURIComponent(selected.orderNumber)}/items/${item.id}`;
      if (status === "CANCELLED") {
        await postAuthData(`${path}/cancel`, { reason: "Cancelled by administrator" });
      } else {
        await patchAuthData(`${path}/status`, { status });
      }
      updatedItem = true;
      reload();
      const updated = await getAuthData<Order>(`/orders/${encodeURIComponent(selected.orderNumber)}`);
      setSelected((current) => current?.id === selected.id ? { ...current, ...updated } : current);
      setNextStatus("");
    } catch (caught) {
      setActionError(updatedItem ? `The item was updated, but details could not be refreshed: ${errorMessage(caught)}. Close and reopen the order.` : errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  async function showOrder(order: Order) {
    const request = ++detailsRequest.current;
    setSelected(order);
    setNextStatus("");
    setActionError(null);
    setDetailsReady(false);
    setDetailsLoading(true);
    try {
      const detailed = await getAuthData<Order>(`/orders/${encodeURIComponent(order.orderNumber)}`);
      if (request === detailsRequest.current) {
        setSelected((current) => current?.id === order.id ? { ...current, ...detailed } : current);
        setDetailsReady(true);
      }
    } catch (caught) {
      if (request === detailsRequest.current) setActionError(`Order details could not be loaded: ${errorMessage(caught)}`);
    } finally {
      if (request === detailsRequest.current) setDetailsLoading(false);
    }
  }

  async function refreshSelected(order: Order) {
    reload();
    const detailed = await getAuthData<Order>(`/orders/${encodeURIComponent(order.orderNumber)}`);
    setSelected((current) => current?.id === order.id ? { ...current, ...detailed } : current);
    setNextStatus("");
  }

  const cards = [
    { label: "Total revenue", value: summary ? money(summary.revenue) : "—", icon: "payments" as const },
    { label: "Processing", value: summary?.statuses.PROCESSING ?? (summary ? 0 : "—"), icon: "orders" as const },
    { label: "In transit", value: summary?.statuses.SHIPPED ?? (summary ? 0 : "—"), icon: "shipping" as const },
    { label: "Delivered", value: summary?.statuses.DELIVERED ?? (summary ? 0 : "—"), icon: "dashboard" as const },
  ];
  const visibleOrders = loadedQuery === listQuery ? orders : null;

  return (
    <div className="space-y-7 text-[#101b36]">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div><h1 className="text-3xl font-bold tracking-tight">Order Management</h1><p className="mt-1 text-sm text-[#71839f]">Track, manage and update customer orders and shipping status</p></div>
        <button type="button" onClick={downloadReport} disabled={exporting || !visibleOrders} className="flex items-center gap-2 rounded-xl border border-[#e1e8f1] bg-white px-5 py-3 text-sm font-semibold shadow-sm disabled:opacity-50"><Icon name="download" className="h-4 w-4" />{exporting ? "Preparing report…" : "Download Report"}</button>
      </div>
      <div className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-[#e1e8f1] bg-white p-5 shadow-sm">
        <label className="space-y-2"><span className="block text-xs font-bold uppercase tracking-wider text-[#91a3bd]">Date range</span><select value={days} onChange={(event) => setDays(event.target.value)} className="rounded-xl border border-[#e1e8f1] bg-white px-4 py-3 text-sm font-semibold"><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last 365 days</option></select></label>
        <span className="rounded-full border border-[#e6edf5] bg-[#f7f9fc] px-5 py-3 text-sm text-[#617796]">{range.label}</span>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => <div key={card.label} className="flex items-center gap-5 rounded-2xl border border-[#e1e8f1] bg-white p-5"><span className="rounded-xl bg-[#eef1ff] p-4 text-[#635bff]"><Icon name={card.icon} className="h-6 w-6" /></span><div><p className="text-xs font-semibold uppercase tracking-wide text-[#7186a4]">{card.label}</p><p className="mt-1 text-2xl font-bold">{card.value}</p></div></div>)}
      </div>
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      {createdOrder && <p role="status" className="text-sm text-green-700">Order {createdOrder} created.</p>}
      <section className="overflow-hidden rounded-2xl border border-[#e1e8f1] bg-white shadow-sm">
        <div className="flex flex-wrap items-center gap-3 p-5">
          <label className="relative min-w-[220px] flex-1 sm:max-w-md"><span className="sr-only">Search orders</span><Icon name="search" className="absolute left-4 top-3.5 h-5 w-5 text-[#9aabc1]" /><input value={search} onChange={(event) => setSearch(event.target.value)} maxLength={120} placeholder="Search ID, customer or product..." className="w-full rounded-xl border border-[#e1e8f1] bg-[#f8fafc] py-3 pl-11 pr-4 text-sm outline-none focus:border-[#8193b0]" /></label>
          <label><span className="sr-only">Order status</span><select value={status} onChange={(event) => setStatus(event.target.value)} className="rounded-xl border border-[#e1e8f1] bg-[#f8fafc] px-4 py-3 text-sm"><option value="">All Status</option>{statuses.map((item) => <option key={item} value={item}>{statusLabel(item)}</option>)}</select></label>
          <button type="button" onClick={reload} className="rounded-lg p-2 text-[#8094b2] hover:bg-slate-100" aria-label="Refresh orders">↻</button>
          <button type="button" onClick={() => { setCreatedOrder(null); setManualOpen(true); }} className="ml-auto rounded-xl bg-[#101b36] px-5 py-3 text-sm font-bold text-white">+ Add Manual Order</button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left text-sm">
            <thead className="border-y border-[#eef1f5] bg-[#fafbfc] text-xs font-bold uppercase tracking-wider text-[#91a3bd]"><tr><th className="px-5 py-4">Info</th><th className="px-5 py-4">Order details</th><th className="px-5 py-4">Amount</th><th className="px-5 py-4">Status</th><th className="px-5 py-4">Shipping</th><th className="px-5 py-4">AWB</th><th className="px-5 py-4">Actions</th></tr></thead>
            <tbody className="divide-y divide-[#eef1f5]">
              {visibleOrders?.map((order) => <tr key={order.id} className="hover:bg-[#f9fbfe]">
                <td className="px-5 py-4"><span className="inline-flex rounded-full bg-[#101b36] p-3 text-white"><Icon name="inventory" className="h-4 w-4" /></span></td>
                <td className="px-5 py-4"><div className="font-bold">{order.orderNumber}</div><div className="mt-1 text-xs text-[#91a3bd]">{customerName(order)} · {order.items.reduce((sum, item) => sum + item.quantity, 0)} items</div><div className="mt-1 text-xs text-[#91a3bd]">{new Date(order.createdAt).toLocaleDateString()}</div></td>
                <td className="px-5 py-4"><div className="font-bold">{money(order.grandTotal)}</div><div className="text-xs text-[#91a3bd]">{order.checkoutProvider ?? order.payments[0]?.provider ?? "Not recorded"}</div></td>
                <td className="px-5 py-4"><span className={`inline-block rounded-full px-3 py-1 text-xs font-bold ${order.status === "DELIVERED" ? "bg-green-100 text-green-700" : order.status === "CANCELLED" || order.status.includes("REFUND") ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-700"}`}>{statusLabel(order.status)}</span></td>
                <td className="px-5 py-4 text-[#71839f]">{order.shipments?.[0] ? `${order.shipments[0].provider} · ${statusLabel(order.shipments[0].status)}` : "—"}</td>
                <td className="px-5 py-4 text-[#71839f]">{order.shipments?.[0]?.trackingNumber ?? "—"}</td>
                <td className="px-5 py-4"><button type="button" onClick={() => void showOrder(order)} className="font-semibold text-[#566e94] hover:underline">View / edit</button></td>
              </tr>)}
            </tbody>
          </table>
        </div>
        {!visibleOrders && !error && <p role="status" className="p-6 text-sm text-[#71839f]">Loading orders…</p>}
        {visibleOrders?.length === 0 && <p className="p-6 text-sm text-[#71839f]">No orders match your filters.</p>}
        {visibleOrders && hasMore && <button type="button" disabled={loadingMore} onClick={loadMore} className="m-5 rounded-lg border px-4 py-2 text-sm disabled:opacity-50">{loadingMore ? "Loading…" : "Load more"}</button>}
      </section>
      <p className="text-xs text-[#71839f]">Revenue excludes cancelled and fully refunded orders. Open an order to manage its shipping; refunds are not available from this screen.</p>
      {manualOpen && <ManualOrderDialog onClose={() => setManualOpen(false)} onCreated={(orderNumber) => { setManualOpen(false); setCreatedOrder(orderNumber); reload(); }} />}
      {selected && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setSelected(null)}>
        <div role="dialog" aria-modal="true" aria-labelledby="order-dialog-title" onClick={(event) => event.stopPropagation()} className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
          <div className="flex justify-between gap-4"><div><h2 id="order-dialog-title" className="text-xl font-bold">Order {selected.orderNumber}</h2><p className="mt-1 text-sm text-[#71839f]">{customerName(selected)} · {selected.email}</p></div><button type="button" aria-label="Close order details" onClick={() => setSelected(null)} className="text-2xl">×</button></div>
          <div className="mt-5 space-y-2 text-sm"><p>Status: <strong>{statusLabel(selected.status)}</strong></p><p>Payment: {selected.payments[0]?.status ? statusLabel(selected.payments[0].status) : "Not recorded"}</p><p>Total: <strong>{money(selected.grandTotal)}</strong></p>
            <h3 className="pt-3 font-semibold">Individual items</h3>
            <ul className="space-y-3">{selected.items.map((item) => {
              const cancelled = Boolean(item.cancelledAt) || selected.status === "CANCELLED";
              const itemStatus = cancelled ? "CANCELLED" : item.processingAt && selected.status === "CONFIRMED" ? "PROCESSING" : selected.status;
              const canCancel = !cancelled && ["PENDING", "CONFIRMED", "PROCESSING"].includes(selected.status) && !selected.shipments?.length;
              const canProcess = !cancelled && selected.status === "CONFIRMED" && !item.processingAt && !selected.shipments?.length;
              return <li key={item.id} className="rounded-lg border border-[#e1e8f1] p-3">
                <p className="font-semibold">{item.productNameSnapshot} × {item.quantity}</p>
                <p className="mt-1 text-[#71839f]">Status: {statusLabel(itemStatus)}</p>
                {(canProcess || canCancel) && <div className="mt-2 flex flex-wrap gap-3">
                  {canProcess && <button type="button" disabled={saving || shippingBusy || !detailsReady} onClick={() => updateItem(item, "PROCESSING")} aria-label={`Mark ${item.productNameSnapshot} processing`} className="font-semibold text-[#566e94] hover:underline disabled:opacity-50">Mark processing</button>}
                  {canCancel && <button type="button" disabled={saving || shippingBusy || !detailsReady} onClick={() => updateItem(item, "CANCELLED")} aria-label={`Cancel ${item.productNameSnapshot}`} className="font-semibold text-rose-700 hover:underline disabled:opacity-50">Cancel item</button>}
                </div>}
              </li>;
            })}</ul>
          </div>
          {detailsLoading && <p role="status" className="mt-4 text-sm text-[#71839f]">Loading shipping details...</p>}
          {detailsReady && transitions[selected.status].filter((item) => item !== "CANCELLED" || !selected.shipments?.length).length > 0 && <div className="mt-6 border-t pt-5"><label className="block text-sm font-semibold">Update all active items<select value={nextStatus} onChange={(event) => setNextStatus(event.target.value)} disabled={saving || shippingBusy} className="mt-2 block w-full rounded-lg border border-[#e1e8f1] p-3"><option value="">Choose a status</option>{transitions[selected.status].filter((item) => item !== "CANCELLED" || !selected.shipments?.length).map((item) => <option key={item} value={item}>{statusLabel(item)}</option>)}</select></label><button type="button" onClick={updateStatus} disabled={!nextStatus || saving || shippingBusy} className="mt-3 rounded-lg bg-[#101b36] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Saving…" : "Update all"}</button></div>}
          {detailsReady && <OrderShipping key={selected.id} order={selected} onRefresh={() => refreshSelected(selected)} disabled={saving} onBusyChange={setShippingBusy} />}
          {actionError && <p role="alert" className="mt-3 text-sm text-rose-700">{actionError}</p>}
        </div>
      </div>}
    </div>
  );
}
