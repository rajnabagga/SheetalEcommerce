"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { OrderShipping, type Shipment } from "@/components/admin/order-shipping";
import { DataTable, Modal, PageHeading, Pagination, StatusPill } from "@/components/admin/ui";
import { getAuthData, getAuthPage } from "@/lib/auth-client";

type ShipmentDetailsRecord = Shipment & {
  shippedAt: string | null;
  deliveredAt: string | null;
  service: string | null;
};
type ShipmentRow = ShipmentDetailsRecord & {
  createdAt: string;
  order: { id: string; orderNumber: string; email: string };
};
type Order = { id: string; status: string; shipments: ShipmentDetailsRecord[] };
type Capabilities = { canManage: boolean };

const pageSize = 20;
const fieldClass = "h-10 w-full rounded-lg border border-[#dfe4eb] bg-white px-3 text-sm text-[#344054]";
const buttonClass = "rounded-lg border border-[#dfe4eb] px-4 py-2 text-sm font-medium hover:bg-[#f5f7f8] disabled:opacity-50";
const label = (value: string) => value.replaceAll("_", " ");
const date = (value: string | null) => value ? new Date(value).toLocaleString("en-IN") : "Not recorded";
const errorMessage = (error: unknown) => error instanceof Error ? error.message : "The request failed.";

function ShipmentDetails({ shipment, canManage, onClose, onChanged }: {
  shipment: ShipmentRow; canManage: boolean; onClose: () => void; onChanged: () => void;
}) {
  const [order, setOrder] = useState<Order | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    getAuthData<Order>(`/orders/${encodeURIComponent(shipment.order.orderNumber)}`)
      .then((data) => { if (active) { setOrder(data); setError(""); } })
      .catch((caught: unknown) => { if (active) { setOrder(null); setError(errorMessage(caught)); } });
    return () => { active = false; };
  }, [shipment.order.orderNumber, reload]);

  async function refreshOrder() {
    try {
      const current = await getAuthData<Order>(`/orders/${encodeURIComponent(shipment.order.orderNumber)}`);
      setOrder(current);
      setError("");
    } catch (caught) {
      setOrder(null);
      setError(errorMessage(caught));
      throw caught;
    } finally {
      onChanged();
    }
  }

  const current = order?.shipments.find((entry) => entry.id === shipment.id) ?? shipment;
  return (
    <Modal title={`Shipment for ${shipment.order.orderNumber}`} description={`${label(current.provider)} · ${label(current.status)}`} onClose={onClose} closeDisabled={busy}>
      <div className="space-y-4 p-5 text-sm">
        <dl className="grid gap-3 sm:grid-cols-2">{[
          ["Customer email", shipment.order.email],
          ["Courier", current.carrier ?? "Not recorded"],
          ["Tracking / AWB", current.trackingNumber ?? "Not recorded"],
          ["Service", current.service ?? "Not recorded"],
          ["Created", date(shipment.createdAt)],
          ["Shipped", date(current.shippedAt)],
          ["Delivered", date(current.deliveredAt)],
        ].map(([name, value]) => <div key={name}><dt className="text-xs text-[#778296]">{name}</dt><dd className="mt-1 break-all font-medium">{value}</dd></div>)}</dl>
        {error ? <p role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-700">Could not load order details: {error} <button type="button" className="underline" onClick={() => setReload((value) => value + 1)}>Retry</button></p>
          : !order ? <p role="status">Loading shipping actions...</p>
            : !order.shipments.some((entry) => entry.id === shipment.id) ? <p role="alert" className="text-rose-700">This shipment is no longer listed on the order. Close this window and refresh before taking action.</p>
            : <>
              {!canManage && <p className="text-[#667085]">You have read-only access. Order-management permission is required for shipping actions.</p>}
              <OrderShipping order={order} onRefresh={refreshOrder} disabled={!canManage} onBusyChange={setBusy} />
            </>}
      </div>
    </Modal>
  );
}

export function ShippingManagement() {
  const [items, setItems] = useState<ShipmentRow[] | null>(null);
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [provider, setProvider] = useState("");
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");
  const [capabilityError, setCapabilityError] = useState("");
  const [selected, setSelected] = useState<ShipmentRow | null>(null);

  useEffect(() => {
    let active = true;
    getAuthData<Capabilities>("/shipping/manage/capabilities")
      .then((data) => { if (active) { setCapabilities(data); setCapabilityError(""); } })
      .catch((caught: unknown) => { if (active) { setCapabilities(null); setCapabilityError(errorMessage(caught)); } });
    return () => { active = false; };
  }, [reload]);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ page: String(page), limit: String(pageSize) });
    if (query) params.set("q", query);
    if (status) params.set("status", status);
    if (provider) params.set("provider", provider);
    getAuthPage<ShipmentRow>(`/shipping?${params}`)
      .then(({ data, meta }) => { if (active) { setItems(data); setTotal(meta.total); setError(""); } })
      .catch((caught: unknown) => { if (active) { setItems(null); setError(errorMessage(caught)); } });
    return () => { active = false; };
  }, [page, query, status, provider, reload]);

  function refresh() { setItems(null); setReload((value) => value + 1); }

  return (
    <>
      <PageHeading eyebrow="Sales" title="Shipping" description="Review outgoing shipments, tracking and delivery hand-offs.">
        <Link href="/orders" className={buttonClass}>Create from orders</Link>
        <button type="button" className={buttonClass} onClick={refresh}>Refresh</button>
      </PageHeading>
      {capabilityError && <p role="alert" className="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">Could not load shipping permissions: {capabilityError} <button type="button" className="underline" onClick={refresh}>Retry</button></p>}
      <section className="overflow-hidden rounded-2xl border border-[#e8ebf0] bg-white">
        <form className="flex flex-wrap items-end gap-3 p-5" onSubmit={(event) => { event.preventDefault(); setItems(null); setPage(1); setQuery(search.trim()); setReload((value) => value + 1); }}>
          <label className="min-w-52 flex-1 text-xs font-medium text-[#475467]">Search order, email, courier or tracking number<input maxLength={120} value={search} onChange={(event) => setSearch(event.target.value)} className={`mt-1 ${fieldClass}`} /></label>
          <label className="min-w-40 text-xs font-medium text-[#475467]">Status<select value={status} onChange={(event) => { setItems(null); setPage(1); setStatus(event.target.value); }} className={`mt-1 ${fieldClass}`}><option value="">All statuses</option>{["PENDING", "PROCESSING", "SHIPPED", "IN_TRANSIT", "DELIVERED", "EXCEPTION", "RETURNED", "CANCELLED"].map((value) => <option key={value} value={value}>{label(value)}</option>)}</select></label>
          <label className="min-w-40 text-xs font-medium text-[#475467]">Provider<select value={provider} onChange={(event) => { setItems(null); setPage(1); setProvider(event.target.value); }} className={`mt-1 ${fieldClass}`}><option value="">All providers</option><option value="MANUAL">Manual</option><option value="SHIPROCKET">Shiprocket</option></select></label>
          <button type="submit" className={buttonClass}>Search</button>
        </form>
        {error ? <p role="alert" className="p-5 text-sm text-rose-700">{error} <button type="button" className="underline" onClick={refresh}>Retry</button></p> : items === null ? <p role="status" className="p-5 text-sm text-[#667085]">Loading shipments...</p> : items.length === 0 ? <p className="p-5 text-sm text-[#667085]">No shipments found. Create shipments from an order ready for shipping.</p> : <DataTable><thead className="bg-[#f8fafb] text-xs text-[#667085]"><tr>{["Order", "Customer", "Provider", "Courier / tracking", "Status", "Created", "Action"].map((heading) => <th key={heading} scope="col" className="px-5 py-3 font-medium">{heading}</th>)}</tr></thead><tbody>{items.map((shipment) => <tr key={shipment.id} className="border-t border-[#edf0f4]"><td className="px-5 py-4 font-semibold">{shipment.order.orderNumber}</td><td className="px-5 py-4">{shipment.order.email}</td><td className="px-5 py-4">{label(shipment.provider)}</td><td className="px-5 py-4">{shipment.carrier ?? "—"}<br /><span className="text-xs text-[#667085]">{shipment.trackingNumber ?? "No tracking number"}</span></td><td className="px-5 py-4"><StatusPill status={label(shipment.status)} /></td><td className="whitespace-nowrap px-5 py-4">{date(shipment.createdAt)}</td><td className="px-5 py-4"><button type="button" className="text-[#273c31] underline disabled:opacity-50" disabled={!capabilities} aria-label={`View shipment for ${shipment.order.orderNumber}`} onClick={() => setSelected(shipment)}>View</button></td></tr>)}</tbody></DataTable>}
        {items && <Pagination page={page} pageSize={pageSize} totalItems={total} onPageChange={(value) => { setItems(null); setPage(value); }} />}
      </section>
      {selected && capabilities && <ShipmentDetails key={selected.id} shipment={selected} canManage={capabilities.canManage} onClose={() => setSelected(null)} onChanged={() => setReload((value) => value + 1)} />}
    </>
  );
}
