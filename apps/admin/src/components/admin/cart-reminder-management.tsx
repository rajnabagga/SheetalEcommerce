"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { getAuthData, putAuthData } from "@/lib/auth-client";

type Settings = {
  enabled: boolean;
  delayHours: number[];
  deliveries: Record<string, number>;
};

export function CartReminderManagement() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    return getAuthData<Settings>("/settings/cart/abandonment")
      .then((value) => { setSettings(value); setError(""); })
      .catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Could not load cart reminder settings."));
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!settings) return;
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const saved = await putAuthData<{ enabled: boolean; delayHours: number[] }>(
        "/settings/cart/abandonment",
        { enabled: settings.enabled, delayHours: settings.delayHours },
      );
      setSettings({ ...settings, ...saved });
      setMessage("Cart reminder settings saved.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not save cart reminder settings.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mb-6 rounded-xl border border-[#e7eaf0] bg-white p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Abandoned Cart Reminders</h2>
        <button type="button" onClick={() => void load()} className="rounded-lg border px-4 py-2 text-sm">Refresh</button>
      </div>
      <p className="mt-2 text-sm text-[#667085]">
        Send reminders after the last cart change to signed-in newsletter subscribers with a verified email.
      </p>
      {settings && (
        <form onSubmit={save} className="mt-4 space-y-4">
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" checked={settings.enabled} onChange={(event) => setSettings({ ...settings, enabled: event.target.checked })} />
            Enable reminders
          </label>
          <fieldset className="space-y-3">
            <legend className="text-sm font-medium">Reminder times after last cart change (hours)</legend>
            {settings.delayHours.map((delay, index) => (
              <div key={index} className="flex items-end gap-3">
                <label className="block text-sm">
                  <span className="sr-only">Reminder {index + 1} delay in hours</span>
                  <input required type="number" min={1} max={720} step={1} value={Number.isNaN(delay) ? "" : delay}
                    onChange={(event) => setSettings({ ...settings, delayHours: settings.delayHours.map((value, i) => i === index ? event.target.valueAsNumber : value) })}
                    className="block h-11 w-36 rounded-lg border border-[#dfe5ee] bg-[#f7f9fb] px-4" />
                </label>
                <button type="button" disabled={settings.delayHours.length === 1} onClick={() => setSettings({ ...settings, delayHours: settings.delayHours.filter((_, i) => i !== index) })} className="h-11 rounded-lg border px-3 text-sm disabled:opacity-50" aria-label={`Remove reminder ${index + 1}`}>Remove</button>
              </div>
            ))}
            <button type="button" disabled={settings.delayHours.length >= 720} onClick={() => {
              const next = Array.from({ length: 720 }, (_, index) => index + 1).find((hours) => !settings.delayHours.includes(hours));
              if (next !== undefined) setSettings({ ...settings, delayHours: [...settings.delayHours, next] });
            }} className="rounded-lg border px-3 py-2 text-sm disabled:opacity-50">Add reminder time</button>
            <p className="text-xs text-[#667085]">Use unique whole hours from 1 to 720. If several times pass while reminders are unavailable, only the latest due reminder is sent.</p>
          </fieldset>
          <p className="text-xs text-[#667085]">
            Sent: {settings.deliveries.SENT ?? 0} · Failed: {settings.deliveries.FAILED ?? 0} · Awaiting review: {settings.deliveries.SENDING ?? 0} · Skipped: {settings.deliveries.SKIPPED ?? 0}.
            Failed or uncertain deliveries are not automatically retried.
          </p>
          <button disabled={saving} className="h-10 rounded-lg bg-[#273c31] px-4 text-sm font-semibold text-white disabled:opacity-50">
            {saving ? "Saving..." : "Save cart reminder settings"}
          </button>
        </form>
      )}
      {!settings && !error && <p role="status" className="mt-3 text-sm">Loading cart reminder settings...</p>}
      {error && <p role="alert" className="mt-3 text-sm text-rose-700">{error}</p>}
      {message && <p role="status" className="mt-3 text-sm text-emerald-700">{message}</p>}
    </section>
  );
}
