"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { DataTable, Modal, PageHeading, Pagination, StatusPill } from "@/components/admin/ui";
import { getAuthData, getAuthPage, patchAuthData, postAuthData } from "@/lib/auth-client";

type Refund = {
  id: string; status: string; amount: string; currency: string; reason: string | null;
  providerRefundId: string | null; createdAt: string; processedAt: string | null;
};
type Payment = {
  id: string; provider: string; status: string; amount: string; currency: string;
  providerOrderId: string | null; providerPaymentId: string | null; failureCode: string | null;
  createdAt: string; updatedAt: string; refunds: Refund[];
  order: { id: string; orderNumber: string; email: string; status: string; grandTotal: string };
};
type Capabilities = { canRefund: boolean; canRecordCod: boolean };
type Action = "refund" | "cod" | null;

const pageSize = 20;
const fieldClass = "h-10 w-full rounded-lg border border-[#dfe4eb] bg-white px-3 text-sm text-[#344054] focus:border-[#86a58e]";
const buttonClass = "rounded-lg border border-[#dfe4eb] px-4 py-2 text-sm font-medium hover:bg-[#f5f7f8] disabled:opacity-50";
const primaryClass = "rounded-lg bg-[#273c31] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1c3025] disabled:opacity-50";
const statusLabel = (value: string) => value.replaceAll("_", " ");
const errorMessage = (error: unknown) => error instanceof Error ? error.message : "The request could not be completed.";
const date = (value: string) => new Date(value).toLocaleString("en-IN");
const money = (value: string, currency: string) => `${currency} ${Number(value).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function paise(value: string) {
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
}

function PaymentDetails({ payment, capabilities, onClose, onRefresh }: {
  payment: Payment; capabilities: Capabilities; onClose: () => void; onRefresh: (message?: string) => void;
}) {
  const [action, setAction] = useState<Action>(null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [reference, setReference] = useState("");
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const refundKey = useRef("");
  const paymentAmount = paise(payment.amount);
  const refundAmounts = payment.refunds.filter((refund) => ["PENDING", "PROCESSING", "SUCCEEDED"].includes(refund.status)).map((refund) => paise(refund.amount));
  const remaining = paymentAmount !== null && refundAmounts.every((value) => value !== null)
    ? paymentAmount - refundAmounts.reduce<bigint>((sum, value) => sum + (value ?? 0n), 0n)
    : null;
  const refundable = capabilities.canRefund && ["CAPTURED", "PARTIALLY_REFUNDED"].includes(payment.status) && remaining !== null && remaining > 0n;
  const canRecord = capabilities.canRecordCod && payment.provider === "COD" && payment.status === "PENDING" && payment.order.status === "DELIVERED" && paise(payment.order.grandTotal) === paymentAmount && paymentAmount !== null;

  function close() {
    onClose();
    if (uncertain) onRefresh();
  }

  function start(next: Action) {
    setError("");
    setUncertain(false);
    setAmount("");
    setReason("");
    setReference("");
    if (next === "refund") refundKey.current = crypto.randomUUID();
    setAction(next);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || uncertain || !action) return;
    if (action === "refund") {
      const requested = paise(amount.trim());
      if (requested === null || requested <= 0n || remaining === null || requested > remaining) {
        setError("Enter a valid amount within the remaining refundable balance, with up to two decimal places.");
        return;
      }
      if (!reason.trim()) { setError("Enter a reason for the refund."); return; }
      if (!window.confirm(payment.provider === "RAZORPAY"
        ? `Send a ${money(amount, payment.currency)} refund request to Razorpay?`
        : `Record a pending ${money(amount, payment.currency)} refund? Money must be returned outside this app.`)) return;
    } else {
      if (reference.trim().length < 3) { setError("Enter a collection reference of at least 3 characters."); return; }
      if (!window.confirm(`Confirm the full ${money(payment.amount, payment.currency)} was collected for this delivered order?`)) return;
    }
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      if (action === "refund") {
        const result = await postAuthData<{ status: string }>("/refunds", { paymentId: payment.id, amount: Number(amount), reason: reason.trim(), idempotencyKey: refundKey.current });
        onClose();
        onRefresh(`Refund request recorded: ${statusLabel(result.status)}. ${payment.provider === "RAZORPAY" ? "Provider confirmation may still be pending." : "Return the money outside the app before confirming repayment."}`);
      } else {
        await postAuthData(`/payments/${encodeURIComponent(payment.id)}/cod-collection`, { reference: reference.trim() });
        onClose();
        onRefresh("COD collection recorded.");
      }
    } catch (caught) {
      setError(`${errorMessage(caught)} Check the payment and refund history before trying again.`);
      setUncertain(true);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function confirmRepaid(refund: Refund) {
    if (inFlight.current || uncertain || !window.confirm(`Confirm ${money(refund.amount, refund.currency)} was already returned outside this app?`)) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    try {
      await patchAuthData(`/refunds/${encodeURIComponent(refund.id)}/status`, { status: "SUCCEEDED" });
      onClose();
      onRefresh("External repayment recorded as completed.");
    } catch (caught) {
      setError(`${errorMessage(caught)} Check refund history before trying again.`);
      setUncertain(true);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <Modal title={`Payment for ${payment.order.orderNumber}`} description={`${statusLabel(payment.provider)} · ${money(payment.amount, payment.currency)}`} onClose={close} closeDisabled={busy} width="max-w-3xl">
      <div className="space-y-5 p-5 text-sm">
        <dl className="grid gap-3 sm:grid-cols-2">{[
          ["Payment status", statusLabel(payment.status)],
          ["Order status", statusLabel(payment.order.status)],
          ["Customer email", payment.order.email],
          ["Created", date(payment.createdAt)],
          ["Provider order reference", payment.providerOrderId ?? "—"],
          ["Provider payment reference", payment.providerPaymentId ?? "—"],
          ["Failure code", payment.failureCode ?? "—"],
        ].map(([label, value]) => <div key={label} className="min-w-0"><dt className="text-xs text-[#778296]">{label}</dt><dd className="mt-1 break-all font-medium">{value}</dd></div>)}</dl>
        <section className="border-t border-[#edf0f4] pt-5">
          <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-semibold">Refund history</h2>{remaining !== null && <span className="text-xs text-[#667085]">{remaining < 0n ? "Refund balance unavailable: recorded refunds exceed payment." : `Remaining: ${money(`${remaining / 100n}.${String(remaining % 100n).padStart(2, "0")}`, payment.currency)}`}</span>}</div>
          {payment.refunds.length === 0 ? <p className="mt-3 text-[#667085]">No refunds recorded.</p> : <ul className="mt-3 divide-y divide-[#edf0f4]">{payment.refunds.map((refund) => <li key={refund.id} className="space-y-2 py-3"><div className="flex flex-wrap items-center justify-between gap-2"><strong>{money(refund.amount, refund.currency)}</strong><StatusPill status={statusLabel(refund.status)} /></div><p className="text-xs text-[#667085]">{date(refund.createdAt)} · {refund.reason || "No reason recorded"}{refund.providerRefundId ? ` · ${refund.providerRefundId}` : ""}</p>{capabilities.canRefund && payment.provider !== "RAZORPAY" && ["PENDING", "PROCESSING"].includes(refund.status) && <button type="button" className={buttonClass} disabled={busy || uncertain} onClick={() => void confirmRepaid(refund)}>Confirm external repayment</button>}</li>)}</ul>}
        </section>
        {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-700">{error}</p>}
        {uncertain && <p className="text-xs text-[#667085]">Close this window to refresh the payment list. Do not start another request until the outcome is verified.</p>}
        {!action && <div className="flex flex-wrap gap-2">{refundable && <button type="button" disabled={busy || uncertain} className={primaryClass} onClick={() => start("refund")}>Issue refund</button>}{canRecord && <button type="button" disabled={busy || uncertain} className={primaryClass} onClick={() => start("cod")}>Record COD collection</button>}</div>}
        {action && <form onSubmit={submit} className="space-y-4 rounded-xl border border-[#e5ebf3] p-4">
          {action === "refund" ? <>
            <h2 className="font-semibold">Issue refund</h2>
            <p className="text-xs text-[#667085]">{payment.provider === "RAZORPAY" ? "This sends a refund request to Razorpay. Processing is confirmed by the provider." : "This creates a pending record only. Return the money outside the app, then confirm external repayment."}</p>
            <label className="block text-xs font-medium text-[#475467]">Refund amount ({payment.currency})<input required type="text" inputMode="decimal" value={amount} maxLength={13} disabled={busy || uncertain} onChange={(event) => setAmount(event.target.value)} className={`mt-1 ${fieldClass}`} /></label>
            <label className="block text-xs font-medium text-[#475467]">Reason<textarea required maxLength={500} value={reason} disabled={busy || uncertain} onChange={(event) => setReason(event.target.value)} className="mt-1 min-h-20 w-full rounded-lg border border-[#dfe4eb] p-3 text-sm" /></label>
          </> : <>
            <h2 className="font-semibold">Record COD collection</h2>
            <p className="text-xs text-[#667085]">Record this only after the full amount was collected for the delivered order.</p>
            <label className="block text-xs font-medium text-[#475467]">Collection reference or note<input required minLength={3} maxLength={120} value={reference} disabled={busy || uncertain} onChange={(event) => setReference(event.target.value)} className={`mt-1 ${fieldClass}`} /></label>
          </>}
          <div className="flex gap-2"><button type="submit" disabled={busy || uncertain} className={primaryClass}>{busy ? "Saving..." : action === "refund" ? "Submit refund" : "Record collection"}</button><button type="button" className={buttonClass} disabled={busy || uncertain} onClick={() => start(null)}>Cancel</button></div>
        </form>}
      </div>
    </Modal>
  );
}

export function PaymentManagement() {
  const [items, setItems] = useState<Payment[] | null>(null);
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
  const [selected, setSelected] = useState<Payment | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    getAuthData<Capabilities>("/payments/manage/capabilities")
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
    getAuthPage<Payment>(`/payments?${params}`)
      .then(({ data, meta }) => { if (active) { setItems(data); setTotal(meta.total); setError(""); } })
      .catch((caught: unknown) => { if (active) { setItems(null); setError(errorMessage(caught)); } });
    return () => { active = false; };
  }, [page, query, status, provider, reload]);

  function refresh(nextMessage = "") { setMessage(nextMessage); setItems(null); setReload((value) => value + 1); }

  return (
    <>
      <PageHeading eyebrow="Sales" title="Payments" description="Review payment attempts, refunds and delivered COD collections.">
        <button type="button" className={buttonClass} onClick={() => refresh()}>Refresh</button>
      </PageHeading>
      {capabilityError && <p role="alert" className="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">Could not load payment permissions: {capabilityError} <button type="button" className="underline" onClick={() => refresh()}>Retry</button></p>}
      {message && <p role="status" className="mb-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p>}
      <section className="overflow-hidden rounded-2xl border border-[#e8ebf0] bg-white">
        <form className="flex flex-wrap items-end gap-3 p-5" onSubmit={(event) => { event.preventDefault(); setItems(null); setPage(1); setQuery(search.trim()); setReload((value) => value + 1); }}>
          <label className="min-w-52 flex-1 text-xs font-medium text-[#475467]">Search order, email or provider reference<input maxLength={120} value={search} onChange={(event) => setSearch(event.target.value)} className={`mt-1 ${fieldClass}`} /></label>
          <label className="min-w-40 text-xs font-medium text-[#475467]">Status<select value={status} onChange={(event) => { setItems(null); setPage(1); setStatus(event.target.value); }} className={`mt-1 ${fieldClass}`}><option value="">All statuses</option>{["PENDING", "AUTHORIZED", "CAPTURED", "FAILED", "CANCELLED", "PARTIALLY_REFUNDED", "REFUNDED"].map((value) => <option key={value} value={value}>{statusLabel(value)}</option>)}</select></label>
          <label className="min-w-40 text-xs font-medium text-[#475467]">Method<select value={provider} onChange={(event) => { setItems(null); setPage(1); setProvider(event.target.value); }} className={`mt-1 ${fieldClass}`}><option value="">All methods</option>{["RAZORPAY", "COD", "BANK_TRANSFER", "MANUAL"].map((value) => <option key={value} value={value}>{statusLabel(value)}</option>)}</select></label>
          <button type="submit" className={buttonClass}>Search</button>
        </form>
        {error ? <p role="alert" className="p-5 text-sm text-rose-700">{error} <button type="button" className="underline" onClick={() => refresh()}>Retry</button></p> : items === null ? <p role="status" className="p-5 text-sm text-[#667085]">Loading payments...</p> : items.length === 0 ? <p className="p-5 text-sm text-[#667085]">No payments found.</p> : <DataTable><thead className="bg-[#f8fafb] text-xs text-[#667085]"><tr>{["Order", "Customer", "Method", "Amount", "Status", "Date", "Action"].map((heading) => <th key={heading} scope="col" className="px-5 py-3 font-medium">{heading}</th>)}</tr></thead><tbody>{items.map((payment) => <tr key={payment.id} className="border-t border-[#edf0f4]"><td className="px-5 py-4 font-semibold">{payment.order.orderNumber}</td><td className="px-5 py-4">{payment.order.email}</td><td className="px-5 py-4">{statusLabel(payment.provider)}</td><td className="whitespace-nowrap px-5 py-4">{money(payment.amount, payment.currency)}</td><td className="px-5 py-4"><StatusPill status={statusLabel(payment.status)} /></td><td className="whitespace-nowrap px-5 py-4">{date(payment.createdAt)}</td><td className="px-5 py-4"><button type="button" className="text-[#273c31] underline disabled:opacity-50" disabled={!capabilities} aria-label={`View payment for ${payment.order.orderNumber}`} onClick={() => setSelected(payment)}>View</button></td></tr>)}</tbody></DataTable>}
        {items && <Pagination page={page} pageSize={pageSize} totalItems={total} onPageChange={(value) => { setItems(null); setPage(value); }} />}
      </section>
      {selected && capabilities && <PaymentDetails key={selected.id} payment={selected} capabilities={capabilities} onClose={() => setSelected(null)} onRefresh={refresh} />}
    </>
  );
}
