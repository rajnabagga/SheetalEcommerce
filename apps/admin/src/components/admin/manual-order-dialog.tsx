"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Check, Package, Search, UserRound, X } from "lucide-react";
import { z } from "zod";
import { ApiRequestError, getAuthData, postAuthData } from "@/lib/auth-client";

type Customer = { id: string; email: string | null; firstName: string | null; lastName: string | null };
type Product = { id: string; name: string; sku: string; productName: string; price: string; available: number; imageUrl: string | null };
type Line = Product & { quantity: number };
type Quote = {
  lines: { variantId: string; productName: string; variantName: string; quantity: number; lineTotal: string }[];
  subtotal: string; tax: string; shipping: string; platform: string; cod: string; total: string; discount: string; couponCode: string | null; fingerprint: string;
};
type Address = { recipientName: string; phone: string; addressLine1: string; addressLine2: string; locality: string; city: string; region: string; postalCode: string; countryCode: "IN" };
const initialAddress: Address = { recipientName: "", phone: "", addressLine1: "", addressLine2: "", locality: "", city: "", region: "", postalCode: "", countryCode: "IN" };
const money = (value: string) => `₹${Number(value).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const message = (error: unknown) => error instanceof Error ? error.message : "The request could not be completed.";
const inputClass = "w-full rounded-xl border border-[#e5ebf3] bg-white px-4 py-3.5 text-sm text-[#16233d] placeholder:text-[#9aa8bb] focus:border-[#93a7c3] focus:outline-none disabled:bg-[#f5f7fa]";
const detailsSchema = z.object({
  email: z.string().trim().email("Enter a valid contact email.").max(320),
  recipientName: z.string().trim().min(1, "Enter a recipient name.").max(200),
  phone: z.string().trim().min(6, "Enter a valid phone number.").max(32),
  addressLine1: z.string().trim().min(1, "Enter an address.").max(255),
  city: z.string().trim().min(1, "Enter a city.").max(120),
  region: z.string().trim().min(1, "Enter a state.").max(120),
  postalCode: z.string().trim().min(1, "Enter a postal code.").max(24),
  reference: z.string().trim().max(120),
}).refine((value) => value.reference.length > 0, { path: ["reference"], message: "Enter the prepaid payment reference." });

export function ManualOrderDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (orderNumber: string) => void }) {
  const [customerQuery, setCustomerQuery] = useState("");
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customerSearched, setCustomerSearched] = useState(false);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [productQuery, setProductQuery] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [productSearched, setProductSearched] = useState(false);
  const [productLoading, setProductLoading] = useState(true);
  const [productError, setProductError] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState<Address>(initialAddress);
  const [paymentMethod, setPaymentMethod] = useState<"COD" | "MANUAL">("COD");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [couponCode, setCouponCode] = useState("");
  const [couponPreview, setCouponPreview] = useState<{ signature: string; quote: Quote } | null>(null);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [key, setKey] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    getAuthData<Product[]>("/orders/manual/products")
      .then((data) => { if (active) setProducts(data); })
      .catch((caught: unknown) => { if (active) setProductError(message(caught)); })
      .finally(() => { if (active) setProductLoading(false); });
    return () => { active = false; };
  }, []);

  function close() {
    if (busy) return;
    if (attempted && !window.confirm("The order may have been created. Check the order list before starting another request. Close this form?")) return;
    onClose();
  }

  async function searchCustomers() {
    setError(null);
    if (customerQuery.trim().length < 2) { setError("Enter at least two characters to search customers."); return; }
    setBusy(true);
    try {
      setCustomers(await getAuthData<Customer[]>(`/orders/manual/customers?q=${encodeURIComponent(customerQuery.trim())}`));
      setCustomerSearched(true);
    } catch (caught) { setError(message(caught)); } finally { setBusy(false); }
  }

  async function searchProducts() {
    setError(null);
    setProductError(null);
    const query = productQuery.trim();
    if (query && query.length < 2) { setProductError("Enter at least two characters to search products."); return; }
    setProductLoading(true);
    try {
      setProducts(await getAuthData<Product[]>(`/orders/manual/products${query ? `?q=${encodeURIComponent(query)}` : ""}`));
      setProductSearched(true);
    } catch (caught) { setProductError(message(caught)); } finally { setProductLoading(false); }
  }

  const quoteInput = {
    items: lines.map((line) => ({ variantId: line.id, quantity: line.quantity })),
    paymentMethod,
    customerId: customer?.id ?? null,
    couponCode: couponCode.trim() || null,
  };
  const quoteSignature = JSON.stringify(quoteInput);
  const validPreview = couponPreview?.signature === quoteSignature ? couponPreview.quote : null;

  async function applyCoupon() {
    setError(null);
    if (!couponCode.trim()) { setError("Enter a coupon code."); return; }
    if (!lines.length) { setError("Add at least one product before applying a coupon."); return; }
    setBusy(true);
    try {
      const result = await postAuthData<Quote>("/orders/manual/quote", quoteInput);
      setCouponPreview({ signature: quoteSignature, quote: result });
    } catch (caught) {
      setCouponPreview(null);
      setError(message(caught));
    } finally { setBusy(false); }
  }

  async function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!lines.length) { setError("Add at least one product."); return; }
    if (lines.length > 50) { setError("An order can contain at most 50 product variants."); return; }
    if (lines.some((line) => !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 100)) {
      setError("Each quantity must be between 1 and 100."); return;
    }
    const details = detailsSchema.safeParse({
      email, ...address, reference: paymentMethod === "MANUAL" ? reference : "COD",
    });
    if (!details.success) { setError(details.error.issues[0]?.message ?? "Check the order details."); return; }
    setBusy(true);
    try {
      const result = await postAuthData<Quote>("/orders/manual/quote", quoteInput);
      setQuote(result);
      setKey(crypto.randomUUID());
      setConfirmed(false);
    } catch (caught) { setError(message(caught)); } finally { setBusy(false); }
  }

  async function createOrder() {
    if (!quote || (paymentMethod === "MANUAL" && !confirmed)) return;
    setBusy(true);
    setAttempted(true);
    setError(null);
    try {
      const result = await postAuthData<{ orderNumber: string }>("/orders/manual", {
        customerId: customer?.id ?? null,
        email, address,
        items: lines.map((line) => ({ variantId: line.id, quantity: line.quantity })),
        couponCode: couponCode.trim() || null,
        paymentMethod, paymentReference: paymentMethod === "MANUAL" ? reference : "",
        customerNote: note, quoteFingerprint: quote.fingerprint, idempotencyKey: key,
      });
      onCreated(result.orderNumber);
    } catch (caught) {
      if (caught instanceof ApiRequestError &&
          ((!attempted && [400, 403].includes(caught.status)) || ["QUOTE_CHANGED", "INSUFFICIENT_STOCK", "PRODUCT_UNAVAILABLE", "CUSTOMER_UNAVAILABLE"].includes(caught.code ?? ""))) {
        setAttempted(false);
        setQuote(null);
        setError(caught.issues[0]?.message ?? caught.message);
      } else {
        setError(`${message(caught)} Retry this same request, or close and check the order list before starting another.`);
      }
    } finally { setBusy(false); }
  }

  const locked = Boolean(quote) || busy;
  const addressFields: { key: Exclude<keyof Address, "countryCode">; label: string; required: boolean; max: number }[] = [
    { key: "recipientName", label: "Recipient name", required: true, max: 200 },
    { key: "phone", label: "Phone", required: true, max: 32 },
    { key: "addressLine1", label: "Address line 1", required: true, max: 255 },
    { key: "addressLine2", label: "Address line 2", required: false, max: 255 },
    { key: "locality", label: "Locality", required: false, max: 120 },
    { key: "city", label: "City", required: true, max: 120 },
    { key: "region", label: "State", required: true, max: 120 },
    { key: "postalCode", label: "Postal code", required: true, max: 24 },
  ];

  const displayedQuote = quote ?? validPreview;
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#101b36]/55 p-3 sm:p-5">
    <div role="dialog" aria-modal="true" aria-labelledby="manual-order-title" onKeyDown={(event) => { if (event.key === "Escape") close(); }} className="flex h-[min(94vh,960px)] w-full max-w-[1335px] flex-col overflow-hidden rounded-2xl bg-white text-[#101b36] shadow-2xl">
      <header className="flex shrink-0 items-center justify-between gap-4 border-b border-[#e4e9f1] px-5 py-5 sm:px-7">
        <div className="flex items-center gap-4"><span className="h-10 w-2 rounded-full bg-[#101b36]" /><div><h2 id="manual-order-title" className="text-xl font-bold">New Manual Order</h2><p className="mt-0.5 text-xs font-semibold uppercase text-[#91a4be]">Inventory &amp; customer management</p></div></div>
        <button type="button" onClick={close} disabled={busy} aria-label="Close manual order" className="rounded-lg p-2 text-[#91a4be] hover:bg-slate-100 disabled:opacity-50"><X size={21} /></button>
      </header>
      <form onSubmit={review} className="min-h-0 flex-1 overflow-y-auto lg:grid lg:grid-cols-[1.14fr_1fr] lg:overflow-hidden">
        <section aria-label="Products" className="border-b border-[#e7edf4] p-5 sm:p-7 lg:overflow-y-auto lg:border-b-0 lg:border-r">
          <fieldset disabled={locked}>
            <div className="flex gap-2">
              <div className="relative flex-1"><Search aria-hidden="true" className="absolute left-4 top-4 h-5 w-5 text-[#9aacbf]" /><input aria-label="Search products by name or SKU" value={productQuery} onChange={(event) => setProductQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void searchProducts(); } }} placeholder="Search by name or SKU..." className={`${inputClass} border-transparent bg-[#f5f7fa] pl-12`} /></div>
              <button type="button" onClick={searchProducts} disabled={productLoading} className="rounded-xl border border-[#e5ebf3] px-4 text-sm font-semibold text-[#536b8e] disabled:opacity-50">Search</button>
            </div>
            {productLoading && <p role="status" className="mt-5 text-sm text-[#71839f]">Loading products…</p>}
            {productError && <p role="alert" className="mt-5 text-sm text-rose-700">{productError} <button type="button" onClick={searchProducts} className="underline">Retry</button></p>}
            {!productLoading && !productError && !products.length && <p className="mt-5 text-sm text-[#71839f]">{productSearched ? "No products found." : "No products available."}</p>}
            <ul className="mt-5 space-y-3">
              {products.map((product) => {
                const selected = lines.some((line) => line.id === product.id);
                return <li key={product.id} className={`flex items-center gap-3 rounded-2xl border p-4 ${selected ? "border-[#b8c5db] bg-[#f8faff]" : "border-[#edf1f6] bg-white"}`}>
                  <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#f1f4f8] text-[#a3b2c5]">
                    {product.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- product images may use admin-provided URLs
                      <img src={product.imageUrl} alt="" className="h-full w-full object-cover" />
                    ) : <Package size={23} aria-hidden="true" />}
                  </span>
                  <span className="min-w-0 flex-1"><span className="block truncate text-sm font-bold">{product.productName}</span><span className="block truncate text-xs text-[#91a4be]">{product.name} · Stock: {product.available} | SKU: {product.sku}</span></span>
                  <span className="shrink-0 text-sm font-bold">{money(product.price)}</span>
                  <button type="button" aria-label={`${selected ? "Remove" : "Add"} ${product.productName}, ${product.name}`} aria-pressed={selected} disabled={!selected && product.available < 1} onClick={() => setLines((current) => selected ? current.filter((item) => item.id !== product.id) : [...current, { ...product, quantity: 1 }])} className={`rounded-xl p-2.5 ${selected ? "bg-[#101b36] text-white" : "bg-[#f5f7fa] text-[#8fa3bd]"} disabled:cursor-not-allowed disabled:opacity-40`}><Check size={18} /></button>
                </li>;
              })}
            </ul>
            {products.length === 30 && <p className="mt-3 text-xs text-[#91a4be]">Showing the first 30 variants. Search to narrow the results.</p>}
            {lines.length > 0 && <div className="mt-7"><h3 className="text-xs font-bold uppercase tracking-[0.16em] text-[#91a4be]">Selected items ({lines.length})</h3><ul className="mt-3 space-y-2">{lines.map((line) => <li key={line.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-[#e5ebf3] p-3 text-sm"><span className="min-w-[140px] flex-1 font-semibold">{line.productName} · {line.name}<span className="block text-xs font-normal text-[#91a4be]">{line.sku}</span></span><label className="text-[#71839f]">Qty <input type="number" min={1} max={Math.min(100, line.available)} required value={line.quantity} onChange={(event) => setLines((current) => current.map((item) => item.id === line.id ? { ...item, quantity: Number(event.target.value) } : item))} className="w-16 rounded-lg border border-[#dbe3ee] p-1.5 text-[#101b36]" /></label><button type="button" onClick={() => setLines((current) => current.filter((item) => item.id !== line.id))} className="text-xs font-semibold text-rose-700">Remove</button></li>)}</ul></div>}
          </fieldset>
        </section>
        <section aria-label="Customer and order summary" className="space-y-6 bg-[#fafbfd] p-5 sm:p-7 lg:overflow-y-auto">
          <fieldset disabled={locked} className="space-y-3">
            <legend className="mb-4 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.16em] text-[#91a4be]"><UserRound size={15} /> Customer profile</legend>
            {customer ? <div className="flex items-center justify-between gap-3 rounded-xl border border-[#e5ebf3] bg-white p-4 text-sm"><span>{[customer.firstName, customer.lastName].filter(Boolean).join(" ") || "Customer"} · {customer.email ?? "No account email"}</span><button type="button" onClick={() => setCustomer(null)} className="font-semibold text-[#566e94] underline">Remove</button></div> : <>
              <div className="flex gap-2"><input aria-label="Search customers" value={customerQuery} onChange={(event) => setCustomerQuery(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void searchCustomers(); } }} placeholder="Search customer by email or name..." className={inputClass} /><button type="button" onClick={searchCustomers} className="rounded-xl border border-[#e5ebf3] bg-white px-4 text-sm font-semibold text-[#536b8e]">Search</button></div>
              {customerSearched && !customers.length && <p className="text-sm text-[#71839f]">No customers found.</p>}
              {customers.length > 0 && <ul className="max-h-36 overflow-y-auto rounded-xl border border-[#e5ebf3] bg-white">{customers.map((entry) => <li key={entry.id}><button type="button" onClick={() => { setCustomer(entry); if (entry.email) setEmail(entry.email); setCustomers([]); setCustomerSearched(false); }} className="w-full px-4 py-2 text-left text-sm hover:bg-[#f5f7fa]">{[entry.firstName, entry.lastName].filter(Boolean).join(" ") || "Customer"} · {entry.email ?? "No email"}</button></li>)}</ul>}
            </>}
            <p className="text-xs text-[#91a4be]">Leave the customer unselected to enter new details without creating an account.</p>
            <label className="block"><span className="sr-only">Contact email</span><input type="email" required maxLength={320} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="Contact email" className={inputClass} /></label>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {addressFields.map((field) => <label key={field.key} className={["city", "region", "postalCode"].includes(field.key) ? "" : "sm:col-span-3"}><span className="sr-only">{field.label}</span><input required={field.required} maxLength={field.max} minLength={field.key === "phone" ? 6 : undefined} value={address[field.key]} onChange={(event) => setAddress((current) => ({ ...current, [field.key]: event.target.value }))} placeholder={field.label} className={inputClass} /></label>)}
            </div>
            <p className="text-xs text-[#91a4be]">Country: India. This address is also used for billing.</p>
          </fieldset>
          <section aria-label="Order summary" className="space-y-4 rounded-2xl border border-[#e5ebf3] bg-white p-5 shadow-sm sm:p-7">
            <h3 className="border-b border-[#f1f4f7] pb-5 text-xs font-bold uppercase tracking-[0.16em] text-[#91a4be]">Order summary</h3>
            <fieldset disabled={locked} className="space-y-3">
              <span className="block text-xs font-bold uppercase text-[#91a4be]">Apply coupon / discount</span>
              <div className="flex gap-2"><input aria-label="Coupon code" maxLength={80} value={couponCode} onChange={(event) => setCouponCode(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void applyCoupon(); } }} placeholder="Code" className={`${inputClass} bg-[#f6f8fb]`} /><button type="button" onClick={applyCoupon} className="rounded-xl border border-[#e5ebf3] px-4 text-sm font-semibold text-[#536b8e]">Apply</button></div>
              {validPreview && <p role="status" className="text-xs font-semibold text-emerald-700">{validPreview.couponCode} applied · {money(validPreview.discount)} discount</p>}
              {couponPreview && !validPreview && couponCode.trim() && <p className="text-xs text-[#71839f]">Order changed; apply the coupon again or review the order.</p>}
              <label className="block text-sm font-medium">Payment method<select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value === "MANUAL" ? "MANUAL" : "COD")} className={`${inputClass} mt-1`}><option value="COD">Cash on delivery</option><option value="MANUAL">Prepaid — recorded manually</option></select></label>
              {paymentMethod === "MANUAL" && <label className="block text-sm font-medium">Payment reference<input required maxLength={120} value={reference} onChange={(event) => setReference(event.target.value)} className={`${inputClass} mt-1`} /><span className="mt-1 block text-xs font-normal text-[#71839f]">Record a payment already received outside this system. Do not enter card details; no payment is collected here.</span></label>}
              <label className="block text-sm font-medium">Customer note (optional)<textarea maxLength={1000} value={note} onChange={(event) => setNote(event.target.value)} rows={2} className={`${inputClass} mt-1`} /></label>
            </fieldset>
            {displayedQuote ? <>
              {quote && <ul className="space-y-1 border-t border-[#f1f4f7] pt-4 text-sm">{quote.lines.map((line) => <li key={line.variantId} className="flex justify-between gap-3"><span>{line.productName} · {line.variantName} × {line.quantity}</span><span>{money(line.lineTotal)}</span></li>)}</ul>}
              <dl className="space-y-2 border-t border-[#f1f4f7] pt-4 text-sm text-[#71839f]">{([["Subtotal", displayedQuote.subtotal], ["Coupon discount", displayedQuote.discount], ["Shipping", displayedQuote.shipping], ["Platform fee", displayedQuote.platform], ["COD fee", displayedQuote.cod], ["GST included", displayedQuote.tax], ["Total", displayedQuote.total]] as const).map(([label, amount]) => <div key={label} className={`flex justify-between ${label === "Total" ? "pt-2 text-base font-bold text-[#101b36]" : ""}`}><dt>{label}</dt><dd>{label === "Coupon discount" && Number(amount) > 0 ? "−" : ""}{money(amount)}</dd></div>)}</dl>
            </> : <p className="text-sm text-[#91a4be]">Totals are calculated when you apply a coupon or review the order.</p>}
            {quote && paymentMethod === "MANUAL" && <label className="flex gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={busy || attempted} onChange={(event) => setConfirmed(event.target.checked)} />I confirm the full amount was received outside this system.</label>}
            {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
            {!quote ? <button type="submit" disabled={busy} className="w-full rounded-xl bg-[#101b36] px-5 py-3.5 text-sm font-bold text-white disabled:opacity-50">{busy ? "Loading…" : "Review order"}</button> :
              <div className="flex flex-wrap gap-3"><button type="button" disabled={busy || attempted} onClick={() => setQuote(null)} className="flex-1 rounded-xl border border-[#e5ebf3] px-4 py-3 text-sm font-semibold disabled:opacity-50">Edit details</button><button type="button" onClick={createOrder} disabled={busy || (paymentMethod === "MANUAL" && !confirmed)} className="flex-1 rounded-xl bg-[#101b36] px-4 py-3 text-sm font-bold text-white disabled:opacity-50">{busy ? "Creating…" : attempted ? "Retry same order" : "Create order"}</button></div>}
          </section>
        </section>
      </form>
    </div>
  </div>;
}
