"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { DataTable, Modal, PageHeading, Pagination, StatusPill } from "@/components/admin/ui";
import { getAuthData, getAuthPage, patchAuthData, postAuthData } from "@/lib/auth-client";

type Refund = { id: string; status: string; amount: string; currency: string; reason: string | null };
type Payment = { id: string; provider: string; status: string; amount: string; currency: string };
type ReturnRow = {
  id: string; status: string; reason: string; decisionNote: string | null; requestedAt: string;
  provider: string | null; providerOrderId: string | null; providerShipmentId: string | null;
  trackingNumber: string | null; pickupScheduledAt: string | null;
  packageWeight: string | null; packageLength: string | null; packageBreadth: string | null; packageHeight: string | null;
  order: { id: string; orderNumber: string; email: string };
};
type ReturnDetail = ReturnRow & {
  order: ReturnRow["order"] & { payments: Payment[] };
  items: { id: string; quantity: number; reason: string | null; orderItem: { productNameSnapshot: string; variantNameSnapshot: string | null; skuSnapshot: string } }[];
  refunds: Refund[];
  trackingEvents: { id: string; status: string | null; description: string | null; occurredAt: string | null; receivedAt: string }[];
};
type Capabilities = { canManage: boolean };
type Action = "APPROVED" | "REJECTED" | "RECEIVED";
const fieldClass = "h-10 w-full rounded-lg border border-[#dfe4eb] bg-white px-3 text-sm text-[#344054]";
const buttonClass = "rounded-lg border border-[#dfe4eb] px-4 py-2 text-sm font-medium hover:bg-[#f5f7f8] disabled:opacity-50";
const primaryClass = "rounded-lg bg-[#273c31] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1c3025] disabled:opacity-50";
const label = (value: string) => value.replaceAll("_", " ");
const date = (value: string) => new Date(value).toLocaleString("en-IN");
const errorMessage = (error: unknown) => error instanceof Error ? error.message : "The request could not be completed.";
const money = (value: string, currency: string) => `${currency} ${Number(value).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pageSize = 20;

function ReturnDetails({ row, canManage, onClose, onChanged }: {
  row: ReturnRow; canManage: boolean; onClose: () => void; onChanged: () => void;
}) {
  const [detail, setDetail] = useState<ReturnDetail | null>(null);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [decisionNote, setDecisionNote] = useState("");
  const [weight, setWeight] = useState("");
  const [length, setLength] = useState("");
  const [breadth, setBreadth] = useState("");
  const [height, setHeight] = useState("");
  const [pickupDate, setPickupDate] = useState("");
  const [paymentId, setPaymentId] = useState("");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const inFlight = useRef(false);
  const refundKey = useRef("");

  useEffect(() => {
    let active = true;
    getAuthData<ReturnDetail>(`/returns/manage/${encodeURIComponent(row.id)}`)
      .then((data) => {
        if (!active) return;
        setDetail(data); setLoadError("");
        setWeight(data.packageWeight ?? ""); setLength(data.packageLength ?? "");
        setBreadth(data.packageBreadth ?? ""); setHeight(data.packageHeight ?? "");
      })
      .catch((caught: unknown) => { if (active) { setDetail(null); setLoadError(errorMessage(caught)); } });
    return () => { active = false; };
  }, [row.id, reload]);

  async function perform(action: () => Promise<unknown>, success: string) {
    if (inFlight.current || uncertain) return;
    inFlight.current = true; setBusy(true); setError(""); setNotice("");
    try {
      await action();
      const current = await getAuthData<ReturnDetail>(`/returns/manage/${encodeURIComponent(row.id)}`);
      setDetail(current); setNotice(success); onChanged();
    } catch (caught) {
      setError(`${errorMessage(caught)} The outcome may be uncertain. Check the return and provider before retrying.`);
      setUncertain(true); onChanged();
    } finally { inFlight.current = false; setBusy(false); }
  }

  function decide(status: Action) {
    const text = status === "RECEIVED" ? "Mark these returned items as received? This does not add stock or issue a refund." : `${status === "APPROVED" ? "Approve" : "Reject"} this return request?`;
    if (!window.confirm(text)) return;
    void perform(() => patchAuthData(`/returns/${encodeURIComponent(row.id)}/status`, {
      status, ...(status !== "RECEIVED" && decisionNote.trim() ? { decisionNote: decisionNote.trim() } : {}),
    }), `Return marked ${label(status).toLowerCase()}.`);
  }

  function book(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!window.confirm("Book this return with Shiprocket? Carrier charges may apply.")) return;
    void perform(() => postAuthData(`/shipping/returns/${encodeURIComponent(row.id)}/order`, {
      weight: Number(weight), length: Number(length), breadth: Number(breadth), height: Number(height),
    }), "Return shipment booked. Assign an AWB to continue.");
  }

  function refund(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail) return;
    const payment = detail.order.payments.find((entry) => entry.id === paymentId);
    if (!payment || !/^\d{1,10}(\.\d{1,2})?$/.test(amount) || Number(amount) <= 0 || !reason.trim()) {
      setError("Choose a payment and enter a positive amount with up to two decimals and a reason."); return;
    }
    if (!window.confirm(payment.provider === "RAZORPAY"
      ? `Send a ${money(amount, payment.currency)} refund to Razorpay for this return?`
      : `Record a pending ${money(amount, payment.currency)} refund? Repayment must be made outside this app.`)) return;
    if (!refundKey.current) refundKey.current = crypto.randomUUID();
    void perform(() => postAuthData("/refunds", { paymentId, amount: Number(amount), reason: reason.trim(), returnRequestId: row.id, idempotencyKey: refundKey.current }),
      payment.provider === "RAZORPAY" ? "Refund request recorded. Provider confirmation may still be pending." : "Refund recorded as pending. Return the money externally and confirm repayment in Payments.");
  }

  const eligible = detail?.order.payments.filter((entry) => ["CAPTURED", "PARTIALLY_REFUNDED"].includes(entry.status)) ?? [];
  const hasRefund = detail?.refunds.some((entry) => ["PENDING", "PROCESSING", "SUCCEEDED"].includes(entry.status)) ?? false;
  return (
    <Modal title={`Return for ${row.order.orderNumber}`} description={`Requested ${date(row.requestedAt)}`} onClose={onClose} closeDisabled={busy} width="max-w-3xl">
      <div className="space-y-5 p-5 text-sm">
        {loadError ? <p role="alert" className="text-rose-700">Could not load return: {loadError} <button type="button" className="underline" onClick={() => setReload((value) => value + 1)}>Retry</button></p> : !detail ? <p role="status">Loading return...</p> : <>
          <div className="flex flex-wrap items-center gap-3"><StatusPill status={label(detail.status)} /><span>{detail.order.email}</span></div>
          <section><h2 className="font-semibold">Returned items</h2><ul className="mt-2 space-y-2">{detail.items.map((item) => <li key={item.id} className="rounded-lg bg-[#f8fafb] p-3">{item.orderItem.productNameSnapshot}{item.orderItem.variantNameSnapshot ? ` · ${item.orderItem.variantNameSnapshot}` : ""} × {item.quantity}<span className="block text-xs text-[#667085]">SKU: {item.orderItem.skuSnapshot}{item.reason ? ` · ${item.reason}` : ""}</span></li>)}</ul><p className="mt-3 whitespace-pre-wrap">Reason: {detail.reason}</p>{detail.decisionNote && <p className="mt-2 whitespace-pre-wrap">Decision note: {detail.decisionNote}</p>}</section>
          {!canManage && <p className="text-[#667085]">Read-only access. Order-management permission is required for actions.</p>}
          {canManage && detail.status === "REQUESTED" && <section className="space-y-3 border-t pt-4"><h2 className="font-semibold">Review request</h2><label className="block text-xs font-medium">Decision note (optional)<textarea value={decisionNote} maxLength={1000} disabled={busy || uncertain} onChange={(event) => setDecisionNote(event.target.value)} className="mt-1 min-h-20 w-full rounded-lg border border-[#dfe4eb] p-3 text-sm" /></label><div className="flex gap-2"><button type="button" disabled={busy || uncertain} className={primaryClass} onClick={() => decide("APPROVED")}>Approve</button><button type="button" disabled={busy || uncertain} className={buttonClass} onClick={() => decide("REJECTED")}>Reject</button></div></section>}
          {canManage && detail.status === "APPROVED" && <section className="space-y-3 border-t pt-4"><h2 className="font-semibold">Return pickup</h2><p className="text-xs text-[#667085]">Shiprocket requires configured return warehouse details. Booking and pickup may incur charges.</p>
            <p>Provider: {detail.provider ?? "Not booked"} · AWB: {detail.trackingNumber ?? "Not assigned"}</p>{detail.pickupScheduledAt && <p>Pickup scheduled: {date(detail.pickupScheduledAt)}</p>}
            {!detail.providerShipmentId && (!detail.provider || detail.provider === "SHIPROCKET") && <form onSubmit={book} className="space-y-3"><p className="text-xs text-[#667085]">If booking was previously uncertain, verify it with Shiprocket before retrying.</p><div className="grid grid-cols-2 gap-3">{([["Weight (kg)", weight, setWeight, "0.001", "1000"], ["Length (cm)", length, setLength, "0.01", "500"], ["Breadth (cm)", breadth, setBreadth, "0.01", "500"], ["Height (cm)", height, setHeight, "0.01", "500"]] as const).map(([name, value, setValue, min, max]) => <label key={name} className="text-xs font-medium">{name}<input required type="number" min={min} max={max} step={min} value={value} onChange={(event) => setValue(event.target.value)} disabled={busy || uncertain} className={`mt-1 ${fieldClass}`} /></label>)}</div><button type="submit" className={buttonClass} disabled={busy || uncertain}>Book Shiprocket return</button></form>}
            {detail.provider === "SHIPROCKET" && detail.providerShipmentId && !detail.trackingNumber && <button type="button" className={buttonClass} disabled={busy || uncertain} onClick={() => { if (window.confirm("Assign an AWB with Shiprocket?")) void perform(() => postAuthData(`/shipping/returns/${encodeURIComponent(row.id)}/awb`), "AWB assigned."); }}>Assign AWB</button>}
            {detail.provider === "SHIPROCKET" && detail.trackingNumber && !detail.pickupScheduledAt && <div className="flex flex-wrap items-end gap-2"><label className="text-xs font-medium">Pickup date (optional)<input type="date" value={pickupDate} disabled={busy || uncertain} onChange={(event) => setPickupDate(event.target.value)} className={`mt-1 ${fieldClass}`} /></label><button type="button" className={buttonClass} disabled={busy || uncertain} onClick={() => { if (window.confirm("Schedule this return pickup? Carrier charges may apply.")) void perform(() => postAuthData(`/shipping/returns/${encodeURIComponent(row.id)}/pickup`, pickupDate ? { pickupDate } : {}), "Pickup scheduled."); }}>Schedule pickup</button></div>}
            {detail.provider === "SHIPROCKET" && detail.trackingNumber && <button type="button" className={buttonClass} disabled={busy || uncertain} onClick={() => void perform(() => getAuthData(`/shipping/returns/${encodeURIComponent(row.id)}/track`), "Tracking refreshed.")}>Refresh tracking</button>}
            <div><button type="button" disabled={busy || uncertain} className={primaryClass} onClick={() => decide("RECEIVED")}>Mark received</button><p className="mt-1 text-xs text-[#667085]">Only mark received after the items arrive. Stock is not automatically added.</p></div>
          </section>}
          {detail.trackingEvents.length > 0 && <section className="border-t pt-4"><h2 className="font-semibold">Tracking history</h2><ul className="mt-2 space-y-2">{detail.trackingEvents.map((event) => <li key={event.id} className="text-[#667085]">{date(event.occurredAt ?? event.receivedAt)} · {event.status ?? "Update"}{event.description ? ` — ${event.description}` : ""}</li>)}</ul></section>}
          <section className="space-y-3 border-t pt-4"><h2 className="font-semibold">Refunds</h2>{detail.refunds.length === 0 ? <p className="text-[#667085]">No linked refunds.</p> : <ul className="space-y-2">{detail.refunds.map((entry) => <li key={entry.id}>{money(entry.amount, entry.currency)} · {label(entry.status)}{entry.reason ? ` · ${entry.reason}` : ""}</li>)}</ul>}
            {canManage && detail.status === "RECEIVED" && !hasRefund && <form onSubmit={refund} className="space-y-3 rounded-lg border border-[#dfe4eb] p-4"><p className="text-xs text-[#667085]">One refund may be linked to this return. The amount is chosen by staff and checked against the remaining payment balance. A successful refund marks the return refunded.</p>
              {eligible.length === 0 ? <p>No captured payment is available for refund.</p> : <><label className="block text-xs font-medium">Payment<select required value={paymentId} onChange={(event) => setPaymentId(event.target.value)} disabled={busy || uncertain} className={`mt-1 ${fieldClass}`}><option value="">Select payment</option>{eligible.map((payment) => <option key={payment.id} value={payment.id}>{payment.provider} · {money(payment.amount, payment.currency)} · {label(payment.status)} · {payment.id.slice(0, 8)}</option>)}</select></label><label className="block text-xs font-medium">Refund amount<input required inputMode="decimal" maxLength={13} value={amount} onChange={(event) => setAmount(event.target.value)} disabled={busy || uncertain} className={`mt-1 ${fieldClass}`} /></label><label className="block text-xs font-medium">Refund reason<textarea required maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} disabled={busy || uncertain} className="mt-1 min-h-20 w-full rounded-lg border border-[#dfe4eb] p-3 text-sm" /></label><button type="submit" disabled={busy || uncertain} className={primaryClass}>Issue linked refund</button></>}
            </form>}
            {hasRefund && <p className="text-xs text-[#667085]">For pending manual refunds, return money externally and confirm repayment in Payments.</p>}
          </section>
        </>}
        {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-emerald-700">{notice}</p>}
        {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-700">{error}</p>}
        {uncertain && <p className="text-xs text-[#667085]">Close and refresh this return after verifying the outcome. Do not repeat a carrier or refund request blindly.</p>}
      </div>
    </Modal>
  );
}

export function ReturnsManagement() {
  const [items, setItems] = useState<ReturnRow[] | null>(null);
  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");
  const [capabilityError, setCapabilityError] = useState("");
  const [selected, setSelected] = useState<ReturnRow | null>(null);

  useEffect(() => {
    let active = true;
    getAuthData<Capabilities>("/returns/manage/capabilities")
      .then((data) => { if (active) { setCapabilities(data); setCapabilityError(""); } })
      .catch((caught: unknown) => { if (active) { setCapabilities(null); setCapabilityError(errorMessage(caught)); } });
    return () => { active = false; };
  }, [reload]);
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ page: String(page), limit: String(pageSize) });
    if (query) params.set("q", query);
    if (status) params.set("status", status);
    getAuthPage<ReturnRow>(`/returns?${params}`)
      .then(({ data, meta }) => { if (active) { setItems(data); setTotal(meta.total); setError(""); } })
      .catch((caught: unknown) => { if (active) { setItems(null); setError(errorMessage(caught)); } });
    return () => { active = false; };
  }, [page, query, status, reload]);
  function refresh() { setItems(null); setReload((value) => value + 1); }
  return <>
    <PageHeading eyebrow="Sales" title="Returns" description="Review return requests, pickup and linked refunds."><Link href="/payments" className={buttonClass}>Payments</Link><button type="button" className={buttonClass} onClick={refresh}>Refresh</button></PageHeading>
    {capabilityError && <p role="alert" className="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">Could not load permissions: {capabilityError} <button type="button" className="underline" onClick={refresh}>Retry</button></p>}
    <section className="overflow-hidden rounded-2xl border border-[#e8ebf0] bg-white">
      <form className="flex flex-wrap items-end gap-3 p-5" onSubmit={(event) => { event.preventDefault(); setItems(null); setPage(1); setQuery(search.trim()); setReload((value) => value + 1); }}>
        <label className="min-w-52 flex-1 text-xs font-medium text-[#475467]">Search order, email or tracking number<input maxLength={120} value={search} onChange={(event) => setSearch(event.target.value)} className={`mt-1 ${fieldClass}`} /></label>
        <label className="min-w-40 text-xs font-medium text-[#475467]">Status<select value={status} onChange={(event) => { setItems(null); setPage(1); setStatus(event.target.value); }} className={`mt-1 ${fieldClass}`}><option value="">All statuses</option>{["REQUESTED", "APPROVED", "REJECTED", "RECEIVED", "REFUNDED", "CANCELLED"].map((value) => <option key={value} value={value}>{label(value)}</option>)}</select></label><button type="submit" className={buttonClass}>Search</button>
      </form>
      {error ? <p role="alert" className="p-5 text-sm text-rose-700">{error} <button type="button" className="underline" onClick={refresh}>Retry</button></p> : items === null ? <p role="status" className="p-5 text-sm text-[#667085]">Loading returns...</p> : items.length === 0 ? <p className="p-5 text-sm text-[#667085]">No return requests found.</p> : <DataTable><thead className="bg-[#f8fafb] text-xs text-[#667085]"><tr>{["Order", "Customer", "Status", "Tracking", "Requested", "Action"].map((heading) => <th key={heading} scope="col" className="px-5 py-3 font-medium">{heading}</th>)}</tr></thead><tbody>{items.map((entry) => <tr key={entry.id} className="border-t border-[#edf0f4]"><td className="px-5 py-4 font-semibold">{entry.order.orderNumber}</td><td className="px-5 py-4">{entry.order.email}</td><td className="px-5 py-4"><StatusPill status={label(entry.status)} /></td><td className="px-5 py-4">{entry.trackingNumber ?? "—"}</td><td className="whitespace-nowrap px-5 py-4">{date(entry.requestedAt)}</td><td className="px-5 py-4"><button type="button" className="text-[#273c31] underline disabled:opacity-50" disabled={!capabilities} aria-label={`View return for ${entry.order.orderNumber}, requested ${date(entry.requestedAt)}, ${entry.id}`} onClick={() => setSelected(entry)}>View</button></td></tr>)}</tbody></DataTable>}
      {items && <Pagination page={page} pageSize={pageSize} totalItems={total} onPageChange={(value) => { setItems(null); setPage(value); }} />}
    </section>
    {selected && capabilities && <ReturnDetails key={selected.id} row={selected} canManage={capabilities.canManage} onClose={() => setSelected(null)} onChanged={() => setReload((value) => value + 1)} />}
  </>;
}
