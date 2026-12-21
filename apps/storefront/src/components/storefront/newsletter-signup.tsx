"use client";

import { useId, useState } from "react";
import type { FormEvent } from "react";
import { apiPost } from "@/lib/storefront-api";

export function NewsletterSignup({
  variant = "section",
}: {
  variant?: "section" | "footer";
}) {
  const id = useId();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const result = await apiPost<{ message: string }>("/newsletter/subscribe", {
        email,
      });
      setEmail("");
      setNotice(result.message);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not request a subscription. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className={`mt-5 ${variant === "section" ? "mx-auto max-w-md" : ""}`}
    >
      <label htmlFor={id} className="sr-only">
        Email address for newsletter
      </label>
      <div className="flex flex-col gap-2 min-[400px]:flex-row">
        <input
          id={id}
          type="email"
          autoComplete="email"
          required
          maxLength={320}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="Enter your email"
          disabled={busy}
          className="min-h-12 min-w-0 flex-1 border border-[#d6c577] bg-white px-3 text-sm text-[#182334] outline-none focus:ring-2 focus:ring-[#e2d38c] disabled:opacity-70"
        />
        <button
          type="submit"
          disabled={busy}
          className="min-h-12 border border-[#e2d38c] bg-[#e2d38c] px-5 text-sm font-semibold text-[#07180f] hover:bg-[#f1df9d] disabled:opacity-60"
        >
          {busy ? "Subscribing..." : "Subscribe"}
        </button>
      </div>
      {notice && (
        <p role="status" className="mt-3 text-sm text-[#f1df9d]">
          {notice}
        </p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-[#ffcfca]">
          {error}
        </p>
      )}
    </form>
  );
}
