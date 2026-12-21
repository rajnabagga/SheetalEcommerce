"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { getAuthData, patchAuthData } from "@/lib/auth-client";

type TopInfoBanner = {
  enabled: boolean;
  message: string;
  linkLabel: string;
  linkHref: string;
};

const fieldClass =
  "w-full rounded-lg border border-[#dfe4eb] bg-white px-3 py-2 text-sm text-[#344054] outline-none focus:border-[#86a58e]";

export function TopInfoBannerManagement() {
  const [banner, setBanner] = useState<TopInfoBanner | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    getAuthData<TopInfoBanner>("/top-info-banner")
      .then((data) => {
        if (!cancelled) setBanner(data);
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : "Could not load the top info banner.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!banner) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const saved = await patchAuthData<TopInfoBanner>("/top-info-banner", {
        message: banner.message,
        linkLabel: banner.linkLabel,
        linkHref: banner.linkHref,
      });
      setBanner(saved);
      setNotice("Top info banner saved.");
    } catch (caught: unknown) {
      setError(caught instanceof Error ? caught.message : "Could not save the top info banner.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="mb-8 rounded-2xl border border-[#e8ebf0] bg-white p-5 sm:p-6"
      aria-labelledby="top-info-banner-heading"
    >
      <h2 id="top-info-banner-heading" className="text-lg font-semibold text-[#283548]">
        Top info banner
      </h2>
      <p className="mt-1 text-sm text-[#667085]">
        Manage the announcement shown above the storefront navigation. Use Homepage sections above to show or hide it.
      </p>
      {error && <p role="alert" className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{error}</p>}
      {notice && <p role="status" className="mt-4 text-sm text-[#345b41]">{notice}</p>}
      {!banner ? (
        <p className="mt-4 text-sm text-[#667085]">
          {error ? "Top info banner could not be loaded." : "Loading top info banner…"}
        </p>
      ) : (
        <form onSubmit={save} className="mt-5 grid gap-4 sm:grid-cols-2">
          {([
            ["message", "Message", 200],
            ["linkLabel", "Link label", 60],
            ["linkHref", "Link (site path)", 500],
          ] as const).map(([field, label, maxLength]) => (
            <label key={field} className="grid gap-1 text-sm font-medium text-[#344054]">
              {label}
              <input
                required
                disabled={busy}
                maxLength={maxLength}
                className={fieldClass}
                value={banner[field]}
                pattern={field === "linkHref" ? "/(?!/)[^\\s\\\\]*" : undefined}
                onChange={(event) => setBanner({ ...banner, [field]: event.target.value })}
              />
            </label>
          ))}
          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[#273c31] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              Save top info banner
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
