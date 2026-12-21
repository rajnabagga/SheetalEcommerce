"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Icon } from "@/components/admin/icon";
import {
  ApiRequestError,
  deleteAuthData,
  getAuthData,
  patchAuthData,
  postAuthData,
} from "@/lib/auth-client";

type CouponType = "PERCENTAGE" | "FIXED_AMOUNT" | "BUY_ONE_GET_ONE";
type CouponStatus = "LIVE" | "EXPIRED" | "SCHEDULED" | "INACTIVE";
type PaymentMode = "BOTH" | "PREPAID" | "COD";

type Coupon = {
  id: string;
  code: string;
  name: string | null;
  description: string | null;
  type: CouponType;
  value: string;
  scope: "ALL" | "CATEGORY";
  categoryIds: string[];
  paymentMode: PaymentMode;
  minimumSubtotal: string | null;
  maximumDiscount: string | null;
  startsAt: string | null;
  endsAt: string | null;
  totalLimit: number | null;
  perUserLimit: number | null;
  isActive: boolean;
  usedCount: number;
  status: CouponStatus;
};
type CategoryOption = { id: string; name: string };

type FormState = {
  name: string;
  code: string;
  description: string;
  type: CouponType;
  value: string;
  scope: "ALL" | "CATEGORY";
  categoryIds: string[];
  paymentMode: PaymentMode;
  minimumSubtotal: string;
  maximumDiscount: string;
  startsAt: string;
  endsAt: string;
  totalLimit: string;
  perUserLimit: string;
  isActive: boolean;
};

const emptyForm: FormState = {
  name: "",
  code: "",
  description: "",
  type: "PERCENTAGE",
  value: "",
  scope: "ALL",
  categoryIds: [],
  paymentMode: "BOTH",
  minimumSubtotal: "",
  maximumDiscount: "",
  startsAt: "",
  endsAt: "",
  totalLimit: "",
  perUserLimit: "",
  isActive: true,
};

const money = (value: string | number) =>
  `₹${Number(value).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

const paymentLabel: Record<PaymentMode, string> = {
  BOTH: "Both",
  PREPAID: "Prepaid orders",
  COD: "Cash on delivery",
};

function offerTitle(coupon: Pick<Coupon, "type" | "value">) {
  if (coupon.type === "BUY_ONE_GET_ONE") return "Buy 1 Get 1";
  if (coupon.type === "PERCENTAGE") return `${Number(coupon.value)}% OFF`;
  return `${money(coupon.value)} OFF`;
}

function scopeLabel(coupon: Pick<Coupon, "scope" | "categoryIds">) {
  return coupon.scope === "ALL"
    ? "All Products"
    : `Category (${coupon.categoryIds.length})`;
}

function dateInput(value: string | null) {
  if (!value) return "";
  const date = new Date(value);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function formatExpiry(value: string | null) {
  if (!value) return { day: "No expiry", year: "" };
  const date = new Date(value);
  return {
    day: date.toLocaleDateString("en-IN", { day: "2-digit", month: "short" }),
    year: String(date.getFullYear()),
  };
}

function toForm(coupon: Coupon): FormState {
  return {
    name: coupon.name ?? "",
    code: coupon.code,
    description: coupon.description ?? "",
    type: coupon.type,
    value: coupon.type === "BUY_ONE_GET_ONE" ? "" : String(Number(coupon.value)),
    scope: coupon.scope,
    categoryIds: coupon.categoryIds,
    paymentMode: coupon.paymentMode,
    minimumSubtotal: coupon.minimumSubtotal
      ? String(Number(coupon.minimumSubtotal))
      : "",
    maximumDiscount: coupon.maximumDiscount
      ? String(Number(coupon.maximumDiscount))
      : "",
    startsAt: dateInput(coupon.startsAt),
    endsAt: dateInput(coupon.endsAt),
    totalLimit: coupon.totalLimit ? String(coupon.totalLimit) : "",
    perUserLimit: coupon.perUserLimit ? String(coupon.perUserLimit) : "",
    isActive: coupon.isActive,
  };
}

function toPayload(form: FormState) {
  const number = (value: string) => (value.trim() === "" ? null : Number(value));
  return {
    name: form.name.trim() || null,
    code: form.code.trim(),
    description: form.description.trim() || null,
    type: form.type,
    value: form.type === "BUY_ONE_GET_ONE" ? 1 : Number(form.value),
    scope: form.scope,
    categoryIds: form.scope === "CATEGORY" ? form.categoryIds : [],
    paymentMode: form.paymentMode,
    minimumSubtotal: number(form.minimumSubtotal),
    maximumDiscount: form.type === "PERCENTAGE" ? number(form.maximumDiscount) : null,
    startsAt: form.startsAt
      ? new Date(`${form.startsAt}T00:00:00`).toISOString()
      : null,
    endsAt: form.endsAt ? new Date(`${form.endsAt}T23:59:59`).toISOString() : null,
    totalLimit: number(form.totalLimit),
    perUserLimit: number(form.perUserLimit),
    isActive: form.isActive,
  };
}

const statusStyles: Record<CouponStatus, string> = {
  LIVE: "border-emerald-200 bg-emerald-50 text-emerald-700",
  EXPIRED: "border-amber-200 bg-amber-50 text-amber-700",
  SCHEDULED: "border-sky-200 bg-sky-50 text-sky-700",
  INACTIVE: "border-slate-200 bg-slate-100 text-slate-600",
};

const inputClass =
  "mt-1 w-full rounded-lg border border-[#d0d5dd] bg-white px-3 py-2 text-sm text-[#101828] outline-none focus:border-[#4f46e5]";
const labelClass = "block text-xs font-semibold uppercase tracking-wide text-[#475467]";

function errorMessage(caught: unknown, fallback: string) {
  if (caught instanceof ApiRequestError && caught.issues.length) {
    return caught.issues.map((issue) => `${issue.path}: ${issue.message}`).join(" · ");
  }
  return caught instanceof Error ? caught.message : fallback;
}

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/40 p-4 sm:p-8"
    >
      <div className="w-full max-w-2xl rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-[#eaecf0] px-6 py-4">
          <h2 className="text-lg font-semibold text-[#101828]">{title}</h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="rounded-md p-1 text-[#667085] hover:bg-[#f2f4f7]"
          >
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function CouponForm({
  initial,
  categories,
  editing,
  onCancel,
  onSaved,
}: {
  initial: FormState;
  categories: CategoryOption[];
  editing: Coupon | null;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const payload = toPayload(form);
      if (editing) await patchAuthData(`/coupons/${editing.id}`, payload);
      else await postAuthData("/coupons", payload);
      onSaved();
    } catch (caught) {
      setError(errorMessage(caught, "Could not save the coupon."));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)}>
      <div className="grid gap-4 px-6 py-5 sm:grid-cols-2">
        <label className={labelClass}>
          Campaign name
          <input
            className={inputClass}
            value={form.name}
            maxLength={180}
            placeholder="e.g. Diwali Sale"
            onChange={(e) => set("name", e.target.value)}
          />
        </label>
        <label className={labelClass}>
          Coupon code *
          <input
            required
            className={`${inputClass} uppercase`}
            value={form.code}
            maxLength={80}
            placeholder="DIWALI-20"
            onChange={(e) => set("code", e.target.value)}
          />
        </label>
        <label className={labelClass}>
          Offer type *
          <select
            className={inputClass}
            value={form.type}
            onChange={(e) => set("type", e.target.value as CouponType)}
          >
            <option value="PERCENTAGE">Percentage off</option>
            <option value="FIXED_AMOUNT">Flat amount off</option>
            <option value="BUY_ONE_GET_ONE">Buy 1 Get 1 (cheapest free)</option>
          </select>
        </label>
        {form.type !== "BUY_ONE_GET_ONE" && (
          <label className={labelClass}>
            {form.type === "PERCENTAGE" ? "Discount %" : "Discount amount (₹)"} *
            <input
              required
              type="number"
              min="0.01"
              max={form.type === "PERCENTAGE" ? 100 : undefined}
              step="0.01"
              className={inputClass}
              value={form.value}
              onChange={(e) => set("value", e.target.value)}
            />
          </label>
        )}
        <label className={labelClass}>
          Minimum cart value (₹)
          <input
            type="number"
            min="0"
            step="0.01"
            className={inputClass}
            value={form.minimumSubtotal}
            onChange={(e) => set("minimumSubtotal", e.target.value)}
          />
        </label>
        {form.type === "PERCENTAGE" && (
          <label className={labelClass}>
            Maximum discount (₹)
            <input
              type="number"
              min="0.01"
              step="0.01"
              className={inputClass}
              value={form.maximumDiscount}
              onChange={(e) => set("maximumDiscount", e.target.value)}
            />
          </label>
        )}
        <label className={labelClass}>
          Applies to
          <select
            className={inputClass}
            value={form.scope}
            onChange={(e) => set("scope", e.target.value as "ALL" | "CATEGORY")}
          >
            <option value="ALL">All products</option>
            <option value="CATEGORY">Selected categories</option>
          </select>
        </label>
        <label className={labelClass}>
          Payment
          <select
            className={inputClass}
            value={form.paymentMode}
            onChange={(e) => set("paymentMode", e.target.value as PaymentMode)}
          >
            <option value="BOTH">Both (prepaid &amp; COD)</option>
            <option value="PREPAID">Prepaid orders only</option>
            <option value="COD">Cash on delivery only</option>
          </select>
        </label>
        {form.scope === "CATEGORY" && (
          <fieldset className="sm:col-span-2">
            <legend className={labelClass}>Categories *</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {categories.map((category) => {
                const checked = form.categoryIds.includes(category.id);
                return (
                  <label
                    key={category.id}
                    className={`cursor-pointer rounded-full border px-3 py-1 text-sm ${checked ? "border-[#4f46e5] bg-[#eef0ff] text-[#4f46e5]" : "border-[#d0d5dd] text-[#475467]"}`}
                  >
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={checked}
                      onChange={() =>
                        set(
                          "categoryIds",
                          checked
                            ? form.categoryIds.filter((id) => id !== category.id)
                            : [...form.categoryIds, category.id],
                        )
                      }
                    />
                    {category.name}
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}
        <label className={labelClass}>
          Starts on
          <input
            type="date"
            className={inputClass}
            value={form.startsAt}
            onChange={(e) => set("startsAt", e.target.value)}
          />
        </label>
        <label className={labelClass}>
          Expires on
          <input
            type="date"
            className={inputClass}
            value={form.endsAt}
            min={form.startsAt || undefined}
            onChange={(e) => set("endsAt", e.target.value)}
          />
        </label>
        <label className={labelClass}>
          Total usage limit
          <input
            type="number"
            min="1"
            step="1"
            className={inputClass}
            value={form.totalLimit}
            placeholder="Unlimited"
            onChange={(e) => set("totalLimit", e.target.value)}
          />
        </label>
        <label className={labelClass}>
          Uses per customer
          <input
            type="number"
            min="1"
            step="1"
            className={inputClass}
            value={form.perUserLimit}
            placeholder="Unlimited"
            onChange={(e) => set("perUserLimit", e.target.value)}
          />
        </label>
        <label className={`${labelClass} sm:col-span-2`}>
          Description
          <textarea
            rows={2}
            maxLength={500}
            className={inputClass}
            value={form.description}
            onChange={(e) => set("description", e.target.value)}
          />
        </label>
        <label className="flex items-center gap-2 text-sm text-[#344054] sm:col-span-2">
          <input
            type="checkbox"
            checked={form.isActive}
            onChange={(e) => set("isActive", e.target.checked)}
          />
          Coupon is active
        </label>
      </div>
      {error && (
        <p
          role="alert"
          className="mx-6 mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700"
        >
          {error}
        </p>
      )}
      <div className="flex justify-end gap-3 border-t border-[#eaecf0] px-6 py-4">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-[#d0d5dd] px-4 py-2 text-sm font-medium text-[#344054]"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={busy}
          className="rounded-lg bg-[#101828] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
        >
          {busy ? "Saving…" : editing ? "Save changes" : "Create coupon"}
        </button>
      </div>
    </form>
  );
}

function Details({
  coupon,
  categories,
}: {
  coupon: Coupon;
  categories: CategoryOption[];
}) {
  const names = coupon.categoryIds
    .map((id) => categories.find((category) => category.id === id)?.name)
    .filter(Boolean)
    .join(", ");
  const rows: [string, string][] = [
    ["Campaign", coupon.name || "—"],
    ["Code", coupon.code],
    ["Offer", offerTitle(coupon)],
    [
      "Minimum cart value",
      coupon.minimumSubtotal ? money(coupon.minimumSubtotal) : "None",
    ],
    [
      "Maximum discount",
      coupon.maximumDiscount ? money(coupon.maximumDiscount) : "None",
    ],
    [
      "Applies to",
      coupon.scope === "ALL" ? "All products" : names || "Selected categories",
    ],
    ["Payment", paymentLabel[coupon.paymentMode]],
    [
      "Starts",
      coupon.startsAt
        ? new Date(coupon.startsAt).toLocaleDateString("en-IN")
        : "Immediately",
    ],
    [
      "Expires",
      coupon.endsAt ? new Date(coupon.endsAt).toLocaleDateString("en-IN") : "Never",
    ],
    ["Usage", `${coupon.usedCount} / ${coupon.totalLimit ?? "∞"}`],
    ["Per customer", coupon.perUserLimit ? String(coupon.perUserLimit) : "Unlimited"],
    ["Status", coupon.status],
    ["Description", coupon.description || "—"],
  ];
  return (
    <dl className="grid gap-x-6 gap-y-3 px-6 py-5 text-sm sm:grid-cols-2">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt className="text-xs font-semibold uppercase tracking-wide text-[#667085]">
            {label}
          </dt>
          <dd className="mt-0.5 break-words text-[#101828]">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function CouponManagement() {
  const [coupons, setCoupons] = useState<Coupon[] | null>(null);
  const [summary, setSummary] = useState({ total: 0, active: 0 });
  const [categories, setCategories] = useState<CategoryOption[]>([]);
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [modal, setModal] = useState<
    { mode: "create" } | { mode: "edit" | "view"; coupon: Coupon } | null
  >(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({ limit: "100" });
    if (debounced) params.set("q", debounced);
    if (status) params.set("status", status);
    Promise.all([
      getAuthData<Coupon[]>(`/coupons?${params.toString()}`),
      getAuthData<{ total: number; active: number }>("/coupons/summary"),
    ])
      .then(([list, counts]) => {
        if (cancelled) return;
        setCoupons(list);
        setSummary(counts);
        setError("");
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(errorMessage(caught, "Could not load coupons."));
      });
    return () => {
      cancelled = true;
    };
  }, [debounced, status, reload]);

  useEffect(() => {
    getAuthData<CategoryOption[]>("/categories/manage")
      .then(setCategories)
      .catch(() => setCategories([]));
  }, []);

  const refresh = useCallback(() => setReload((value) => value + 1), []);
  const closeModal = useCallback(() => setModal(null), []);

  async function remove(coupon: Coupon) {
    if (
      !window.confirm(`Delete coupon ${coupon.code}? Past orders keep their discount.`)
    )
      return;
    try {
      await deleteAuthData(`/coupons/${coupon.id}`);
      refresh();
    } catch (caught) {
      setError(errorMessage(caught, "Could not delete the coupon."));
    }
  }

  const formInitial = useMemo(
    () => (modal && modal.mode === "edit" ? toForm(modal.coupon) : emptyForm),
    [modal],
  );

  return (
    <div>
      <p className="mb-6 text-sm text-[#667085]">
        Manage discount codes, BOGO offers, and festive sales.
      </p>
      <div className="mb-6 flex flex-wrap gap-4">
        {(
          [
            ["Total", summary.total, "coupons"],
            ["Active now", summary.active, "chart"],
          ] as const
        ).map(([label, value, icon]) => (
          <div
            key={label}
            className="flex min-w-56 items-center gap-4 rounded-2xl border border-[#e4e7ec] bg-white px-6 py-5"
          >
            <span className="flex size-12 items-center justify-center rounded-xl bg-[#eef0ff] text-[#4f46e5]">
              <Icon name={icon} size={22} />
            </span>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-widest text-[#667085]">
                {label}
              </p>
              <p className="text-2xl font-bold text-[#101828]">{value}</p>
            </div>
          </div>
        ))}
      </div>

      <section className="rounded-2xl border border-[#e4e7ec] bg-white">
        <div className="flex flex-wrap items-center gap-3 p-4">
          <div className="relative min-w-60 flex-1 sm:max-w-md">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#98a2b3]">
              <Icon name="search" size={16} />
            </span>
            <input
              type="search"
              aria-label="Search coupons"
              placeholder="Search coupons..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full rounded-lg border border-[#d0d5dd] py-2 pl-9 pr-3 text-sm outline-none focus:border-[#4f46e5]"
            />
          </div>
          <select
            aria-label="Filter by status"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="rounded-lg border border-[#d0d5dd] px-3 py-2 text-sm font-semibold"
          >
            <option value="">All Status</option>
            <option value="LIVE">Live</option>
            <option value="SCHEDULED">Scheduled</option>
            <option value="EXPIRED">Expired</option>
            <option value="INACTIVE">Inactive</option>
          </select>
          <button
            type="button"
            aria-label="Refresh"
            onClick={refresh}
            className="rounded-lg p-2 text-[#475467] hover:bg-[#f2f4f7]"
          >
            <Icon name="refresh" />
          </button>
          <button
            type="button"
            onClick={() => setModal({ mode: "create" })}
            className="ml-auto rounded-lg bg-[#101828] px-4 py-2.5 text-sm font-semibold text-white hover:bg-black"
          >
            + Add Coupon
          </button>
        </div>

        {error && (
          <p
            role="alert"
            className="mx-4 mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700"
          >
            {error}
          </p>
        )}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-sm">
            <thead className="bg-[#f9fafb] text-[11px] font-semibold uppercase tracking-widest text-[#475467]">
              <tr>
                <th className="px-5 py-4">#</th>
                <th className="px-3 py-4">Campaign / Code</th>
                <th className="px-3 py-4">Offer details</th>
                <th className="px-3 py-4">Usage progress</th>
                <th className="px-3 py-4">Expiry</th>
                <th className="px-3 py-4">Status</th>
                <th className="px-5 py-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eaecf0]">
              {coupons === null && !error && (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-[#667085]">
                    Loading coupons…
                  </td>
                </tr>
              )}
              {coupons?.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-5 py-10 text-center text-[#667085]">
                    No coupons found.
                  </td>
                </tr>
              )}
              {coupons?.map((coupon, index) => {
                const expiry = formatExpiry(coupon.endsAt);
                const percent = coupon.totalLimit
                  ? Math.min(100, (coupon.usedCount / coupon.totalLimit) * 100)
                  : 0;
                return (
                  <tr key={coupon.id}>
                    <td className="px-5 py-5 text-[#98a2b3]">{index + 1}</td>
                    <td className="px-3 py-5">
                      <div className="flex items-center gap-3">
                        <span className="flex size-9 items-center justify-center rounded-lg bg-[#f2f4f7] text-[#667085]">
                          <Icon name="coupons" size={16} />
                        </span>
                        <div>
                          <p className="font-bold text-[#101828]">
                            {coupon.name || coupon.code}
                          </p>
                          <p className="text-[11px] uppercase text-[#98a2b3]">
                            {coupon.name ? coupon.code : "couponcode"}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-5">
                      <p className="font-bold text-[#101828]">{offerTitle(coupon)}</p>
                      {coupon.minimumSubtotal && (
                        <p className="text-[11px] text-[#98a2b3]">
                          Min: {money(coupon.minimumSubtotal)}
                        </p>
                      )}
                      <p className="text-[11px] font-semibold text-blue-600">
                        Scope: {scopeLabel(coupon)}
                      </p>
                      <p className="text-[11px] font-semibold text-emerald-600">
                        Payment: {paymentLabel[coupon.paymentMode]}
                      </p>
                    </td>
                    <td className="px-3 py-5">
                      <p className="text-xs font-bold text-[#101828]">
                        {coupon.usedCount} / {coupon.totalLimit ?? "∞"} Used
                      </p>
                      <div className="mt-1.5 h-1.5 w-24 overflow-hidden rounded-full bg-[#e4e7ec]">
                        <div
                          className="h-full rounded-full bg-[#101828]"
                          style={{ width: `${percent}%` }}
                        />
                      </div>
                    </td>
                    <td className="px-3 py-5">
                      <p className="text-xs font-bold text-[#101828]">{expiry.day}</p>
                      <p className="text-[11px] text-[#98a2b3]">{expiry.year}</p>
                    </td>
                    <td className="px-3 py-5">
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${statusStyles[coupon.status]}`}
                      >
                        {coupon.status}
                      </span>
                    </td>
                    <td className="px-5 py-5">
                      <div className="flex items-center justify-end gap-3 text-[#667085]">
                        <button
                          type="button"
                          aria-label={`View ${coupon.code}`}
                          onClick={() => setModal({ mode: "view", coupon })}
                          className="hover:text-[#101828]"
                        >
                          <Icon name="eye" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Edit ${coupon.code}`}
                          onClick={() => setModal({ mode: "edit", coupon })}
                          className="hover:text-[#101828]"
                        >
                          <Icon name="edit" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${coupon.code}`}
                          onClick={() => void remove(coupon)}
                          className="hover:text-rose-600"
                        >
                          <Icon name="trash" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {modal && modal.mode === "view" && (
        <Modal title={`Coupon ${modal.coupon.code}`} onClose={closeModal}>
          <Details coupon={modal.coupon} categories={categories} />
        </Modal>
      )}
      {modal && modal.mode !== "view" && (
        <Modal
          title={modal.mode === "edit" ? "Edit coupon" : "Add coupon"}
          onClose={closeModal}
        >
          <CouponForm
            initial={formInitial}
            categories={categories}
            editing={modal.mode === "edit" ? modal.coupon : null}
            onCancel={closeModal}
            onSaved={() => {
              closeModal();
              refresh();
            }}
          />
        </Modal>
      )}
    </div>
  );
}
