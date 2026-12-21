"use client";

import { useState } from "react";
import { z } from "zod";
import { authRequest } from "@/lib/auth-client";
import { apiPost } from "@/lib/storefront-api";

const responseSchema = z.object({ url: z.url() });
const messages: Record<string, string> = {
  linked: "Your social account is linked.",
  account_exists: "An account already uses this email. Sign in to that account and link your social account from My account.",
  link_conflict: "That social account or provider is already linked.",
  cancelled: "Social sign-in was cancelled.",
  failed: "Social sign-in could not be completed. Please try again.",
};

export function SocialAuthButtons({
  mode,
  returnTo = "account",
  result,
}: {
  mode: "login" | "link";
  returnTo?: "account" | "checkout";
  result?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function start(provider: "google" | "facebook") {
    setError("");
    setBusy(true);
    try {
      const path = `/auth/social/${provider}/${mode === "link" ? "link/start" : "start"}`;
      const data = mode === "link"
        ? await apiPost<unknown>(path, { returnTo })
        : await authRequest<unknown>(path, { returnTo });
      const parsed = responseSchema.parse(data);
      const url = new URL(parsed.url);
      const host = provider === "google" ? "accounts.google.com" : "www.facebook.com";
      if (url.protocol !== "https:" || url.hostname !== host) {
        throw new Error("The sign-in service returned an invalid address.");
      }
      window.location.assign(url.toString());
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Social sign-in is unavailable.");
      setBusy(false);
    }
  }

  const status = result && Object.hasOwn(messages, result) ? messages[result] : undefined;
  return (
    <div className="space-y-3">
      {status && <p role={result === "linked" ? "status" : "alert"} className="text-sm text-[#765522]">{status}</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <button type="button" disabled={busy} onClick={() => void start("google")}
        className="min-h-12 w-full border border-[#d6d7d9] bg-white px-4 text-sm font-medium text-[#333] hover:bg-[#f6f6f4] disabled:opacity-60">
        {mode === "link" ? "Link Google" : "Continue with Google"}
      </button>
      <button type="button" disabled={busy} onClick={() => void start("facebook")}
        className="min-h-12 w-full border border-[#d6d7d9] bg-white px-4 text-sm font-medium text-[#333] hover:bg-[#f6f6f4] disabled:opacity-60">
        {mode === "link" ? "Link Facebook" : "Continue with Facebook"}
      </button>
    </div>
  );
}
