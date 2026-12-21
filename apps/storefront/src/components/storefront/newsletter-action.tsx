"use client";

import Link from "next/link";
import { useState } from "react";
import { apiPost } from "@/lib/storefront-api";

export function NewsletterAction({ action }: { action: "confirm" | "unsubscribe" }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const confirming = action === "confirm";

  async function submit() {
    const token = window.location.hash.slice(1);
    if (!/^[A-Za-z0-9_-]{43}$/.test(token)) {
      setError("This link is invalid. Please use the link in your email.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await apiPost<{ message: string }>(`/newsletter/${action}`, {
        token,
      });
      setMessage(result.message);
      window.history.replaceState(null, "", window.location.pathname);
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "The request could not be completed. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-xl px-5 py-20 text-center">
      <h1 className="text-3xl font-semibold text-[#273c31]">
        {confirming ? "Confirm your subscription" : "Unsubscribe from the newsletter"}
      </h1>
      {message ? (
        <p role="status" className="mt-6 text-[#35483a]">
          {message}
        </p>
      ) : (
        <>
          <p className="mt-5 leading-7 text-[#667085]">
            {confirming
              ? "Confirm that you would like to receive newsletter emails from Studio By Sheetal."
              : "Select unsubscribe to stop receiving newsletter emails."}
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void submit()}
            className="mt-6 min-h-12 bg-[#273c31] px-7 text-sm font-semibold text-white hover:bg-[#1c3025] disabled:opacity-60"
          >
            {busy
              ? "Please wait..."
              : confirming
                ? "Confirm subscription"
                : "Unsubscribe"}
          </button>
        </>
      )}
      {error && (
        <p role="alert" className="mt-4 text-sm text-red-700">
          {error}
        </p>
      )}
      <p className="mt-7">
        <Link href="/" className="text-sm underline">
          Return to home
        </Link>
      </p>
    </div>
  );
}
