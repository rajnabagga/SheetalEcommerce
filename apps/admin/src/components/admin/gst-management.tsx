"use client";

import { useEffect, useState, type FormEvent } from "react";
import { getAuthData, putAuthData } from "@/lib/auth-client";

export function GstManagement() {
  const [rate, setRate] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    getAuthData<{ rate: number }>("/settings/tax/gst")
      .then((data) => {
        if (active) setRate(String(data.rate));
      })
      .catch((caught: unknown) => {
        if (active)
          setError(
            caught instanceof Error ? caught.message : "Could not load GST settings.",
          );
      });
    return () => {
      active = false;
    };
  }, []);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (rate === null || rate === "") return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      await putAuthData("/settings/tax/gst", { rate: Number(rate) });
      setMessage("Global GST saved.");
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Could not save GST settings.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mb-6 rounded-xl border border-[#e7eaf0] bg-white p-5">
      <h2 className="text-lg font-semibold">Global GST</h2>
      <p className="mt-1 text-sm text-[#667085]">
        Default inclusive GST rate. Category overrides take precedence; if a product has
        multiple categories, the lowest applicable rate is used. GST is calculated
        before discounts.
      </p>
      {rate !== null && (
        <form onSubmit={save} className="mt-4 flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-sm font-medium">
            GST %
            <input
              required
              type="number"
              min="0"
              max="100"
              step="0.01"
              value={rate}
              onChange={(event) => setRate(event.target.value)}
              className="h-10 w-32 rounded-lg border px-3"
            />
          </label>
          <button
            disabled={saving}
            className="h-10 rounded-lg bg-[#273c31] px-4 text-sm font-semibold text-white disabled:opacity-50"
          >
            {saving ? "Saving…" : "Save GST"}
          </button>
        </form>
      )}
      {rate === null && !error && (
        <p role="status" className="mt-3 text-sm">
          Loading GST settings…
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-rose-700">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="mt-3 text-sm text-emerald-700">
          {message}
        </p>
      )}
    </section>
  );
}
