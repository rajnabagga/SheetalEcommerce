"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { getAuthData, putAuthData } from "@/lib/auth-client";

type Settings = {
  platformFee: string;
  shippingFee: string;
  codFee: string;
  freeShippingAbove: string | null;
  globalHsnCode: string | null;
};

export function CheckoutChargesManagement() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    return getAuthData<Settings>("/settings/checkout/charges")
      .then(setSettings)
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Could not load checkout settings."));
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!settings) return;
    setSaving(true);
    setMessage("");
    setError("");
    try {
      const saved = await putAuthData<Settings>("/settings/checkout/charges", {
        ...settings,
        freeShippingAbove: settings.freeShippingAbove || null,
        globalHsnCode: settings.globalHsnCode?.trim() || null,
      });
      setSettings(saved);
      setMessage("Checkout settings saved.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save checkout settings.");
    } finally {
      setSaving(false);
    }
  }

  const input = "mt-2 h-11 w-full rounded-lg border border-[#dfe5ee] bg-[#f7f9fb] px-4 text-sm text-[#29364a]";
  return (
    <section className="mb-6 rounded-xl border border-[#e7eaf0] bg-white p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Payments &amp; Shipping Settings</h2>
        <button type="button" disabled={saving} onClick={() => { setError(""); setMessage(""); void load(); }} className="rounded-lg border px-4 py-2 text-sm disabled:opacity-50">Refresh</button>
      </div>
      {settings && (
        <form onSubmit={save} className="mt-4 space-y-4">
          <div className="grid gap-5 sm:grid-cols-2">
            <label className="text-sm font-medium">Platform fee (₹)
              <input required type="number" min="0" max="9999999999.99" step="0.01" value={settings.platformFee} onChange={(event) => setSettings({ ...settings, platformFee: event.target.value })} className={input} />
              <span className="mt-1 block text-xs font-normal text-[#667085]">Fixed fee applied to every order.</span>
            </label>
            <label className="text-sm font-medium">Shipping fee (₹)
              <input required type="number" min="0" max="9999999999.99" step="0.01" value={settings.shippingFee} onChange={(event) => setSettings({ ...settings, shippingFee: event.target.value })} className={input} />
            </label>
            <label className="text-sm font-medium">Cash on delivery charge (₹)
              <input required type="number" min="0" max="9999999999.99" step="0.01" value={settings.codFee} onChange={(event) => setSettings({ ...settings, codFee: event.target.value })} className={input} />
              <span className="mt-1 block text-xs font-normal text-[#667085]">Applied only to cash on delivery orders.</span>
            </label>
            <label className="text-sm font-medium">Free shipping above (₹)
              <input type="number" min="0" max="9999999999.99" step="0.01" value={settings.freeShippingAbove ?? ""} onChange={(event) => setSettings({ ...settings, freeShippingAbove: event.target.value || null })} className={input} />
              <span className="mt-1 block text-xs font-normal text-[#667085]">Merchandise total after discounts. Leave blank to disable free shipping.</span>
            </label>
            <label className="text-sm font-medium">Global HSN code
              <input maxLength={20} value={settings.globalHsnCode ?? ""} onChange={(event) => setSettings({ ...settings, globalHsnCode: event.target.value || null })} className={input} />
              <span className="mt-1 block text-xs font-normal text-[#667085]">Saved for future HSN reporting; category HSN codes remain unchanged.</span>
            </label>
          </div>
          <button disabled={saving} className="h-10 rounded-lg bg-[#273c31] px-4 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Saving…" : "Save checkout settings"}</button>
        </form>
      )}
      {!settings && !error && <p role="status" className="mt-3 text-sm">Loading checkout settings…</p>}
      {error && <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p>}
      {message && <p role="status" className="mt-3 text-sm text-emerald-700">{message}</p>}
    </section>
  );
}
