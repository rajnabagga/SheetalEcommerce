"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { ApiRequestError, getAuthData, putAuthData } from "@/lib/auth-client";
import { prepareImage } from "@/lib/prepare-image";

type FooterLink = { label: string; href: string };
type FooterSettings = {
  brandName: string;
  brandDescription: string;
  logoUrl: string | null;
  quickLinksTitle: string;
  quickLinks: FooterLink[];
  policiesTitle: string;
  policyLinks: FooterLink[];
  newsletterTitle: string;
  newsletterDescription: string;
  paymentNote: string;
  copyright: string;
  bottomText: string;
};
type LinkGroup = "quickLinks" | "policyLinks";
type TextField = Exclude<keyof FooterSettings, LinkGroup | "logoUrl">;

const fieldClass =
  "w-full rounded-lg border border-[#dfe4eb] bg-white px-3 py-2 text-sm text-[#344054] outline-none focus:border-[#86a58e]";

export function FooterManagement() {
  const [footer, setFooter] = useState<FooterSettings | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    getAuthData<FooterSettings>("/footer")
      .then((data) => {
        if (!cancelled) setFooter(data);
      })
      .catch((caught: unknown) => {
        if (!cancelled)
          setError(caught instanceof Error ? caught.message : "Could not load footer.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  function updateText(field: TextField, value: string) {
    setFooter((current) => current && { ...current, [field]: value });
  }

  function updateLink(
    group: LinkGroup,
    index: number,
    field: keyof FooterLink,
    value: string,
  ) {
    setFooter(
      (current) =>
        current && {
          ...current,
          [group]: current[group].map((link, i) =>
            i === index ? { ...link, [field]: value } : link,
          ),
        },
    );
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!footer) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const logoUrl = file
        ? await prepareImage(file, "png")
        : removeLogo
          ? null
          : footer.logoUrl;
      const saved = await putAuthData<FooterSettings>("/footer", {
        ...footer,
        logoUrl,
      });
      setFooter(saved);
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
      setRemoveLogo(false);
      setNotice("Footer saved. Reload the storefront to see your changes.");
    } catch (caught) {
      if (caught instanceof ApiRequestError && caught.issues.length) {
        setError(
          caught.issues.map(({ path, message }) => `${path}: ${message}`).join(" "),
        );
      } else {
        setError(caught instanceof Error ? caught.message : "Could not save footer.");
      }
    } finally {
      setBusy(false);
    }
  }

  const fields: { field: TextField; label: string; max: number; required?: boolean }[] =
    [
      { field: "brandName", label: "Brand name", max: 100, required: true },
      { field: "brandDescription", label: "Brand description", max: 300 },
      {
        field: "quickLinksTitle",
        label: "Quick links heading",
        max: 80,
        required: true,
      },
      { field: "policiesTitle", label: "Policies heading", max: 80, required: true },
      {
        field: "newsletterTitle",
        label: "Newsletter heading",
        max: 100,
        required: true,
      },
      { field: "newsletterDescription", label: "Newsletter description", max: 300 },
      { field: "paymentNote", label: "Payment note", max: 200 },
      { field: "copyright", label: "Copyright text", max: 200, required: true },
      { field: "bottomText", label: "Additional bottom text", max: 200 },
    ];

  return (
    <section
      aria-labelledby="footer-admin-heading"
      className="mb-8 rounded-2xl border border-[#e8ebf0] bg-white p-5 sm:p-6"
    >
      <h2 id="footer-admin-heading" className="text-lg font-semibold text-[#283548]">
        Footer settings
      </h2>
      <p className="mt-1 text-sm text-[#667085]">
        Update the logo, text and links displayed on every storefront page.
      </p>
      {error && (
        <p
          role="alert"
          className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-700"
        >
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="mt-4 text-sm text-[#345b41]">
          {notice}
        </p>
      )}
      {!footer ? (
        <p className="mt-4 text-sm text-[#667085]">
          {error ? "Footer settings could not be loaded." : "Loading footer settings…"}
        </p>
      ) : (
        <form onSubmit={save} className="mt-5 grid gap-5">
          <div className="grid gap-4 sm:grid-cols-2">
            {fields.map(({ field, label, max, required }) => (
              <label
                key={field}
                className="grid gap-1 text-sm font-medium text-[#344054]"
              >
                {label}
                <input
                  required={required}
                  maxLength={max}
                  disabled={busy}
                  className={fieldClass}
                  value={footer[field]}
                  onChange={(event) => updateText(field, event.target.value)}
                />
              </label>
            ))}
          </div>
          <div>
            {footer.logoUrl && !removeLogo && (
              // eslint-disable-next-line @next/next/no-img-element -- admin-uploaded image data
              <img
                src={footer.logoUrl}
                alt="Current footer logo"
                className="mb-3 max-h-28 max-w-48 rounded bg-[#10251a] object-contain p-2"
              />
            )}
            <label className="grid gap-1 text-sm font-medium text-[#344054]">
              Footer logo (optional)
              <input
                ref={fileInput}
                type="file"
                accept="image/*"
                disabled={busy}
                onChange={(event) => {
                  setFile(event.target.files?.[0] ?? null);
                  setRemoveLogo(false);
                }}
                className="text-sm"
              />
              <span className="text-xs font-normal text-[#667085]">
                Transparent logos are supported. Images are resized before saving;
                source files must be under 20 MB.
              </span>
            </label>
            {footer.logoUrl && !file && (
              <label className="mt-2 flex items-center gap-2 text-sm text-[#344054]">
                <input
                  type="checkbox"
                  checked={removeLogo}
                  disabled={busy}
                  onChange={(event) => setRemoveLogo(event.target.checked)}
                />
                Remove current logo
              </label>
            )}
          </div>
          {(["quickLinks", "policyLinks"] as const).map((group) => (
            <fieldset key={group} className="rounded-lg border border-[#e8ebf0] p-4">
              <legend className="px-1 text-sm font-semibold text-[#344054]">
                {group === "quickLinks" ? "Quick links" : "Policy links"}
              </legend>
              <p className="mb-3 text-xs text-[#667085]">
                Enter a website address or a site path beginning with /. Links appear in
                this order.
              </p>
              <div className="grid gap-3">
                {footer[group].map((link, index) => (
                  <div
                    key={index}
                    className="grid items-end gap-2 sm:grid-cols-[1fr_2fr_auto]"
                  >
                    <label className="grid gap-1 text-xs text-[#475467]">
                      Label {index + 1}
                      <input
                        required
                        maxLength={80}
                        disabled={busy}
                        className={fieldClass}
                        value={link.label}
                        onChange={(event) =>
                          updateLink(group, index, "label", event.target.value)
                        }
                      />
                    </label>
                    <label className="grid gap-1 text-xs text-[#475467]">
                      Destination {index + 1}
                      <input
                        required
                        maxLength={2000}
                        disabled={busy}
                        className={fieldClass}
                        value={link.href}
                        onChange={(event) =>
                          updateLink(group, index, "href", event.target.value)
                        }
                      />
                    </label>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        setFooter({
                          ...footer,
                          [group]: footer[group].filter((_, i) => i !== index),
                        })
                      }
                      className="rounded-lg border border-[#e3e7ed] px-3 py-2 text-sm text-rose-700"
                    >
                      Remove
                      <span className="sr-only">
                        {" "}
                        {group === "quickLinks" ? "quick" : "policy"} link {index + 1}
                      </span>
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                disabled={busy || footer[group].length >= 24}
                onClick={() =>
                  setFooter({
                    ...footer,
                    [group]: [...footer[group], { label: "", href: "" }],
                  })
                }
                className="mt-3 text-sm text-[#273c31] underline disabled:opacity-50"
              >
                Add {group === "quickLinks" ? "quick" : "policy"} link
              </button>
            </fieldset>
          ))}
          <div>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-[#273c31] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {busy ? "Saving…" : "Save footer"}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
