"use client";

import { useEffect, useState, type FormEvent } from "react";
import { getAuthData, putAuthData } from "@/lib/auth-client";

export function LowStockManagement() {
  const [threshold, setThreshold] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    getAuthData<{ threshold: number }>("/settings/inventory/low-stock")
      .then((data) => { if (active) setThreshold(String(data.threshold)); })
      .catch((caught: unknown) => {
        if (active) setError(caught instanceof Error ? caught.message : "Could not load the low-stock setting.");
      });
    return () => { active = false; };
  }, [retry]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = Number(threshold);
    if (threshold === null || threshold.trim() === "" || !Number.isInteger(value) || value < 0 || value > 2_147_483_647) {
      setError("Enter a whole number between 0 and 2147483647.");
      return;
    }
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const saved = await putAuthData<{ threshold: number }>("/settings/inventory/low-stock", { threshold: value });
      setThreshold(String(saved.threshold));
      setMessage("Global low-stock threshold saved.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save the low-stock setting.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mb-6 rounded-xl border border-[#e7eaf0] bg-white p-5">
      <h2 className="text-lg font-semibold">Low-stock threshold</h2>
      <p className="mt-1 text-sm text-[#667085]">
        Sizes use this default unless they or their product have a threshold. Stock at or below the threshold is low.
      </p>
      {threshold !== null && (
        <form onSubmit={save} className="mt-4 flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-sm font-medium">
            Global threshold
            <input
              type="number" min="0" max="2147483647" step="1" required
              value={threshold}
              onChange={(event) => setThreshold(event.target.value)}
              className="h-10 w-32 rounded-lg border px-3"
            />
          </label>
          <button disabled={saving} className="h-10 rounded-lg bg-[#273c31] px-4 text-sm font-semibold text-white disabled:opacity-50">
            {saving ? "Saving…" : "Save threshold"}
          </button>
        </form>
      )}
      {threshold === null && !error && <p role="status" className="mt-3 text-sm">Loading threshold…</p>}
      {error && <p role="alert" className="mt-3 text-sm text-rose-700">
        {error} {threshold === null && <button type="button" className="underline" onClick={() => { setError(""); setRetry((value) => value + 1); }}>Retry</button>}
      </p>}
      {message && <p role="status" className="mt-3 text-sm text-emerald-700">{message}</p>}
    </section>
  );
}
