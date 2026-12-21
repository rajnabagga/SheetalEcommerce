"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { z } from "zod";
import { authRequest } from "@/lib/auth-client";
import { apiPost } from "@/lib/storefront-api";

const challengeSchema = z.object({
  challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});

export function MobileAuthForm({
  mode,
  returnTo = "/account",
}: {
  mode: "login" | "link";
  returnTo?: "/account" | "/checkout";
}) {
  const router = useRouter();
  const [mobile, setMobile] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (!/^[6-9]\d{9}$/.test(mobile)) {
      setError("Enter a valid 10-digit Indian mobile number.");
      return;
    }
    if (mode === "login" && !consent) {
      setError("Please agree to the terms and confirm you are over 18.");
      return;
    }
    if (challenge && !/^\d{6}$/.test(code)) {
      setError("Enter the 6-digit verification code.");
      return;
    }
    setBusy(true);
    try {
      const base = mode === "link" ? "/auth/mobile/link" : "/auth/mobile";
      if (!challenge) {
        const result = mode === "link"
          ? await apiPost<unknown>(`${base}/start`, { mobile })
          : await authRequest<unknown>(`${base}/start`, { mobile });
        const parsed = challengeSchema.safeParse(result);
        if (!parsed.success) throw new Error("The verification service returned an invalid response.");
        setChallenge(parsed.data.challenge);
        setMessage("A verification code has been sent to your mobile number.");
      } else {
        if (mode === "link") {
          await apiPost(`${base}/verify`, { mobile, challenge, code });
        } else {
          await authRequest(`${base}/verify`, { mobile, challenge, code });
        }
        if (mode === "login") {
          router.replace(returnTo);
          router.refresh();
        } else {
          setChallenge("");
          setCode("");
          setMessage("Your mobile number is linked. You can now use it to sign in.");
        }
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Mobile verification failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form method="post" className="space-y-5" noValidate onSubmit={submit}>
      <label className="block text-sm text-[#444]">
        Mobile number
        <span className="mt-2 flex min-h-12 items-center border border-[#d6d7d9] bg-white">
          <span className="border-r border-[#d6d7d9] px-4 text-sm text-[#777]">+91</span>
          <input
            type="tel"
            autoComplete="tel-national"
            inputMode="numeric"
            maxLength={10}
            value={mobile}
            onChange={(event) => setMobile(event.target.value)}
            disabled={Boolean(challenge) || busy}
            placeholder="Mobile number"
            className="min-w-0 flex-1 px-4 py-3 outline-none disabled:bg-[#f5f5f3]"
          />
        </span>
      </label>
      {challenge && (
        <label className="block text-sm text-[#444]">
          Verification code
          <input
            type="text"
            autoComplete="one-time-code"
            inputMode="numeric"
            maxLength={6}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            disabled={busy}
            className="mt-2 min-h-12 w-full border border-[#d6d7d9] px-4 outline-none focus:border-[#765522]"
          />
        </label>
      )}
      {mode === "login" && (
        <label className="flex items-start gap-3 text-sm leading-6 text-[#444]">
          <input
            type="checkbox"
            checked={consent}
            onChange={(event) => setConsent(event.target.checked)}
            className="mt-1"
          />
          <span>
            I agree to the <Link className="text-[#765522] underline" href="/terms">Terms of Use</Link> and{" "}
            <Link className="text-[#765522] underline" href="/privacy">Privacy Policy</Link> and confirm I am over 18.
          </span>
        </label>
      )}
      {message && <p role="status" className="text-sm text-[#426644]">{message}</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <button
        type="submit"
        disabled={busy}
        className="min-h-12 w-full bg-[#71502a] px-5 text-sm font-medium text-white hover:bg-[#583b1d] disabled:opacity-60"
      >
        {busy ? "Please wait…" : challenge ? "Verify and continue" : "Continue"}
      </button>
      {challenge && (
        <button
          type="button"
          disabled={busy}
          className="text-sm text-[#765522] underline"
          onClick={() => {
            setChallenge("");
            setCode("");
            setMessage("You can request another code after one minute.");
          }}
        >
          Change number or request another code
        </button>
      )}
    </form>
  );
}
