"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { DataTable, PageHeading, Pagination, StatusPill } from "@/components/admin/ui";
import { getAuthData, getAuthPage, patchAuthData } from "@/lib/auth-client";

type Customer = {
  id: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  status: "ACTIVE" | "SUSPENDED";
  emailVerifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
};
type Address = {
  id: string; label: string | null; recipientName: string; phone: string;
  addressLine1: string; addressLine2: string | null; locality: string; city: string;
  region: string; postalCode: string; countryCode: string;
  isDefaultShipping: boolean; isDefaultBilling: boolean;
};
type CustomerDetails = Customer & {
  addresses: Address[];
  permissions: { canEdit: boolean; canViewOrders: boolean; canViewReviews: boolean };
};
type Order = {
  id: string; orderNumber: string; status: string; grandTotal: string; currency: string;
  checkoutProvider: string | null; createdAt: string;
  items: { id: string; productNameSnapshot: string; variantNameSnapshot: string | null; quantity: number; cancelledAt: string | null }[];
};
type Review = {
  id: string; rating: number; title: string | null; body: string | null;
  status: string; createdAt: string; product: { name: string } | null;
};
type Return = {
  id: string; status: string; reason: string; decisionNote: string | null; requestedAt: string;
  order: { orderNumber: string };
  items: { quantity: number; reason: string | null; orderItem: { productNameSnapshot: string; variantNameSnapshot: string | null } }[];
};
type HistoryKind = "orders" | "reviews" | "returns";

const pageSize = 20;
const fieldClass = "h-10 w-full rounded-lg border border-[#dfe4eb] bg-white px-3 text-sm text-[#344054] focus:border-[#86a58e]";
const buttonClass = "rounded-lg border border-[#dfe4eb] px-4 py-2 text-sm font-medium hover:bg-[#f5f7f8] disabled:opacity-50";
const primaryClass = "rounded-lg bg-[#273c31] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1c3025] disabled:opacity-50";
const errorMessage = (error: unknown) => error instanceof Error ? error.message : "The request could not be completed.";
const displayName = (customer: Customer) => [customer.firstName, customer.lastName].filter(Boolean).join(" ") || customer.email || customer.phone || "Unnamed customer";
const date = (value: string) => new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const statusLabel = (value: string) => value.replaceAll("_", " ");

function CustomerHistory({ customerId, kind }: { customerId: string; kind: HistoryKind }) {
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [items, setItems] = useState<(Order | Review | Return)[] | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let active = true;
    getAuthPage<Order | Review | Return>(`/customers/${encodeURIComponent(customerId)}/${kind}?page=${page}&limit=${pageSize}`)
      .then(({ data, meta }) => { if (active) { setItems(data); setTotal(meta.total); setError(""); } })
      .catch((caught: unknown) => { if (active) { setItems(null); setError(errorMessage(caught)); } });
    return () => { active = false; };
  }, [customerId, kind, page, reload]);

  return (
    <section aria-label={`Customer ${kind}`} className="rounded-2xl border border-[#e8ebf0] bg-white">
      <h2 className="border-b border-[#edf0f4] p-5 text-lg font-semibold capitalize">{kind}</h2>
      {error ? <p role="alert" className="p-5 text-sm text-rose-700">{error} <button type="button" className="underline" onClick={() => { setError(""); setReload((value) => value + 1); }}>Retry</button></p>
        : items === null ? <p role="status" className="p-5 text-sm text-[#667085]">Loading {kind}...</p>
        : items.length === 0 ? <p className="p-5 text-sm text-[#667085]">No {kind} found for this customer.</p>
        : <ul className="divide-y divide-[#edf0f4]">{items.map((item) => {
          if (kind === "orders") {
            const order = item as Order;
            return <li key={order.id} className="space-y-2 p-5 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><strong>{order.orderNumber}</strong><StatusPill status={statusLabel(order.status)} /></div><p className="text-[#667085]">{date(order.createdAt)} · {order.currency} {Number(order.grandTotal).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · {order.checkoutProvider ? statusLabel(order.checkoutProvider) : "Payment method not recorded"}</p><ul className="space-y-1 text-[#475467]">{order.items.map((line) => <li key={line.id}>{line.productNameSnapshot}{line.variantNameSnapshot ? ` · ${line.variantNameSnapshot}` : ""} × {line.quantity}{line.cancelledAt ? " (cancelled)" : ""}</li>)}</ul></li>;
          }
          if (kind === "reviews") {
            const review = item as Review;
            return <li key={review.id} className="space-y-2 p-5 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><strong>{review.product?.name ?? "Product no longer available"}</strong><StatusPill status={statusLabel(review.status)} /></div><p className="text-[#667085]">{review.rating} / 5 · {date(review.createdAt)}</p>{review.title && <p className="font-medium">{review.title}</p>}{review.body && <p className="whitespace-pre-wrap">{review.body}</p>}</li>;
          }
          const returned = item as Return;
          return <li key={returned.id} className="space-y-2 p-5 text-sm"><div className="flex flex-wrap items-center justify-between gap-2"><strong>Order {returned.order.orderNumber}</strong><StatusPill status={statusLabel(returned.status)} /></div><p className="text-[#667085]">{date(returned.requestedAt)}</p><p className="whitespace-pre-wrap">Reason: {returned.reason}</p><ul className="space-y-1 text-[#475467]">{returned.items.map((line, index) => <li key={index}>{line.orderItem.productNameSnapshot}{line.orderItem.variantNameSnapshot ? ` · ${line.orderItem.variantNameSnapshot}` : ""} × {line.quantity}{line.reason ? ` — ${line.reason}` : ""}</li>)}</ul>{returned.decisionNote && <p className="whitespace-pre-wrap">Decision: {returned.decisionNote}</p>}</li>;
        })}</ul>}
      {items && <Pagination page={page} pageSize={pageSize} totalItems={total} onPageChange={(value) => { setItems(null); setPage(value); }} />}
    </section>
  );
}

function CustomerProfile({ id, onBack, onChanged }: { id: string; onBack: () => void; onChanged: () => void }) {
  const [customer, setCustomer] = useState<CustomerDetails | null>(null);
  const [tab, setTab] = useState<"profile" | HistoryKind>("profile");
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [editing, setEditing] = useState(false);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [status, setStatus] = useState<"ACTIVE" | "SUSPENDED">("ACTIVE");
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);

  useEffect(() => {
    let active = true;
    getAuthData<CustomerDetails>(`/customers/${encodeURIComponent(id)}`)
      .then((data) => { if (active) { setCustomer(data); setError(""); } })
      .catch((caught: unknown) => { if (active) { setCustomer(null); setError(errorMessage(caught)); } });
    return () => { active = false; };
  }, [id, reload]);

  function startEditing() {
    if (!customer) return;
    setFirstName(customer.firstName ?? "");
    setLastName(customer.lastName ?? "");
    setPhone(customer.phone ?? "");
    setStatus(customer.status);
    setFormError("");
    setEditing(true);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!customer || inFlight.current) return;
    if (phone.trim() && phone.trim().length < 6) { setFormError("Phone number must be at least 6 characters."); return; }
    if (status !== customer.status && !window.confirm(status === "SUSPENDED"
      ? "Suspend this customer account? They will no longer be able to sign in."
      : "Reactivate this customer account?")) return;
    inFlight.current = true;
    setSaving(true);
    setFormError("");
    try {
      const updated = await patchAuthData<Customer>(`/customers/${encodeURIComponent(id)}`, {
        firstName: firstName.trim() || null,
        lastName: lastName.trim() || null,
        phone: phone.trim() || null,
        status,
      });
      setCustomer({ ...customer, ...updated });
      setEditing(false);
      onChanged();
    } catch (caught) {
      setFormError(errorMessage(caught));
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return (
    <>
      <button type="button" disabled={saving} className="mb-5 text-sm text-[#273c31] underline disabled:opacity-50" onClick={onBack}>Back to customers</button>
      {error ? <p role="alert" className="rounded-xl bg-rose-50 p-5 text-sm text-rose-700">{error} <button type="button" className="underline" onClick={() => { setError(""); setReload((value) => value + 1); }}>Retry</button></p> : !customer ? <p role="status">Loading customer...</p> : (
        <>
          <PageHeading eyebrow="Customers" title={displayName(customer)} description={`Customer since ${date(customer.createdAt)}`}>
            <StatusPill status={statusLabel(customer.status)} />
            {customer.permissions.canEdit && !editing && tab === "profile" && <button type="button" className={primaryClass} onClick={startEditing}>Edit profile</button>}
          </PageHeading>
          <div className="mb-5 flex flex-wrap gap-2" aria-label="Customer sections">
            {([["profile", "Profile & addresses"], ["orders", "Orders"], ["reviews", "Reviews"], ["returns", "Returns"]] as const).map(([key, label]) => (
              <button key={key} type="button" disabled={saving} aria-pressed={tab === key} className={tab === key ? primaryClass : buttonClass} onClick={() => { setEditing(false); setTab(key); }}>{label}</button>
            ))}
          </div>
          {tab === "profile" ? (
            <div className="grid gap-5 lg:grid-cols-2">
              <section className="rounded-2xl border border-[#e8ebf0] bg-white p-5"><h2 className="mb-4 text-lg font-semibold">Profile</h2>
                {editing ? <form onSubmit={save} className="space-y-4">
                  <label className="block text-xs font-medium text-[#475467]">First name<input value={firstName} maxLength={100} onChange={(event) => setFirstName(event.target.value)} className={`mt-1 ${fieldClass}`} /></label>
                  <label className="block text-xs font-medium text-[#475467]">Last name<input value={lastName} maxLength={100} onChange={(event) => setLastName(event.target.value)} className={`mt-1 ${fieldClass}`} /></label>
                  <label className="block text-xs font-medium text-[#475467]">Profile phone<input type="tel" value={phone} maxLength={32} onChange={(event) => setPhone(event.target.value)} className={`mt-1 ${fieldClass}`} /><span className="mt-1 block font-normal">Changing this does not change the customer&apos;s sign-in identity.</span></label>
                  <label className="block text-xs font-medium text-[#475467]">Account status<select value={status} onChange={(event) => setStatus(event.target.value as "ACTIVE" | "SUSPENDED")} className={`mt-1 ${fieldClass}`}><option value="ACTIVE">Active</option><option value="SUSPENDED">Suspended</option></select></label>
                  {formError && <p role="alert" className="text-sm text-rose-700">{formError}</p>}
                  <div className="flex gap-2"><button type="submit" disabled={saving} className={primaryClass}>{saving ? "Saving..." : "Save changes"}</button><button type="button" disabled={saving} className={buttonClass} onClick={() => setEditing(false)}>Cancel</button></div>
                </form> : <dl className="space-y-3 text-sm">{[["Name", [customer.firstName, customer.lastName].filter(Boolean).join(" ") || "Not provided"], ["Email", customer.email ?? "Not provided"], ["Email verified", customer.emailVerifiedAt ? date(customer.emailVerifiedAt) : "No"], ["Phone", customer.phone ?? "Not provided"], ["Last updated", date(customer.updatedAt)]].map(([label, value]) => <div key={label} className="flex justify-between gap-4"><dt className="text-[#778296]">{label}</dt><dd className="break-all text-right">{value}</dd></div>)}</dl>}
              </section>
              <section className="rounded-2xl border border-[#e8ebf0] bg-white p-5"><h2 className="mb-4 text-lg font-semibold">Saved addresses</h2>
                {customer.addresses.length === 0 ? <p className="text-sm text-[#667085]">No saved addresses.</p> : <ul className="divide-y divide-[#edf0f4]">{customer.addresses.map((address) => <li key={address.id} className="space-y-1 py-3 first:pt-0 text-sm"><p className="font-semibold">{address.label || "Address"}{address.isDefaultShipping ? " · Default delivery" : ""}{address.isDefaultBilling ? " · Default billing" : ""}</p><p>{address.recipientName} · {address.phone}</p><p className="text-[#667085]">{[address.addressLine1, address.addressLine2, address.locality, address.city, address.region, address.postalCode, address.countryCode].filter(Boolean).join(", ")}</p></li>)}</ul>}
              </section>
            </div>
          ) : (tab === "reviews" ? customer.permissions.canViewReviews : customer.permissions.canViewOrders)
            ? <CustomerHistory key={`${id}:${tab}`} customerId={id} kind={tab} />
            : <p role="status" className="rounded-xl border bg-white p-5 text-sm text-[#667085]">You do not have permission to view this section.</p>}
        </>
      )}
    </>
  );
}

export function CustomerManagement() {
  const [customers, setCustomers] = useState<Customer[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ page: String(page), limit: String(pageSize) });
    if (query) params.set("q", query);
    if (status) params.set("status", status);
    getAuthPage<Customer>(`/customers?${params}`)
      .then(({ data, meta }) => { if (active) { setCustomers(data); setTotal(meta.total); setError(""); } })
      .catch((caught: unknown) => { if (active) { setCustomers(null); setError(errorMessage(caught)); } });
    return () => { active = false; };
  }, [page, query, status, reload]);

  if (selectedId) return <CustomerProfile key={selectedId} id={selectedId} onBack={() => setSelectedId(null)} onChanged={() => setReload((value) => value + 1)} />;

  return (
    <>
      <PageHeading eyebrow="Sales" title="Customers" description="View customer accounts, addresses and related activity." />
      <section className="overflow-hidden rounded-2xl border border-[#e8ebf0] bg-white">
        <form className="flex flex-wrap items-end gap-3 p-5" onSubmit={(event) => { event.preventDefault(); setCustomers(null); setPage(1); setQuery(search.trim()); setReload((value) => value + 1); }}>
          <label className="min-w-52 flex-1 text-xs font-medium text-[#475467]">Search name, email or phone<input maxLength={120} value={search} onChange={(event) => setSearch(event.target.value)} className={`mt-1 ${fieldClass}`} /></label>
          <label className="min-w-40 text-xs font-medium text-[#475467]">Account status<select value={status} onChange={(event) => { setCustomers(null); setPage(1); setStatus(event.target.value); }} className={`mt-1 ${fieldClass}`}><option value="">All statuses</option><option value="ACTIVE">Active</option><option value="SUSPENDED">Suspended</option></select></label>
          <button type="submit" className={buttonClass}>Search</button>
        </form>
        {error ? <p role="alert" className="p-5 text-sm text-rose-700">{error} <button type="button" className="underline" onClick={() => { setError(""); setReload((value) => value + 1); }}>Retry</button></p> : customers === null ? <p role="status" className="p-5 text-sm text-[#667085]">Loading customers...</p> : customers.length === 0 ? <p className="p-5 text-sm text-[#667085]">No customers found.</p> : (
          <DataTable><thead className="bg-[#f8fafb] text-xs text-[#667085]"><tr>{["Customer", "Email", "Phone", "Status", "Joined", "Action"].map((heading) => <th key={heading} scope="col" className="px-5 py-3 font-medium">{heading}</th>)}</tr></thead><tbody>{customers.map((customer) => <tr key={customer.id} className="border-t border-[#edf0f4]"><td className="px-5 py-4 font-semibold">{displayName(customer)}</td><td className="px-5 py-4">{customer.email ?? "—"}</td><td className="px-5 py-4">{customer.phone ?? "—"}</td><td className="px-5 py-4"><StatusPill status={statusLabel(customer.status)} /></td><td className="px-5 py-4">{date(customer.createdAt)}</td><td className="px-5 py-4"><button type="button" className="text-[#273c31] underline" aria-label={`View ${displayName(customer)}`} onClick={() => setSelectedId(customer.id)}>View</button></td></tr>)}</tbody></DataTable>
        )}
        {customers && <Pagination page={page} pageSize={pageSize} totalItems={total} onPageChange={(value) => { setCustomers(null); setPage(value); }} />}
      </section>
    </>
  );
}
