"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AccountEmailForm } from "@/components/storefront/account-email-form";
import { authRequest } from "@/lib/auth-client";

export default function VerifyEmailPage() {
  const [token, setToken] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const value = new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "";
    window.history.replaceState(null, "", window.location.pathname);
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      setToken(value);
      if (!value) return;
      void authRequest<{ message: string }>("/auth/email/verify", { token: value })
        .then((result) => {
          if (active) setMessage(result.message);
        })
        .catch((requestError: unknown) => {
          if (active) {
            setError(
              requestError instanceof Error
                ? requestError.message
                : "The verification request could not be completed.",
            );
          }
        });
    });
    return () => {
      active = false;
    };
  }, []);

  if (!token) {
    return (
      <main className="mx-auto max-w-[900px] px-5 py-10 sm:px-8 sm:py-14">
        <h1 className="text-center font-[var(--font-heading)] text-4xl text-[#35483a]">
          Resend verification.
        </h1>
        <p className="mx-auto mt-3 max-w-lg text-center text-sm leading-6 text-[#77776f]">
          Enter your email to request a new verification link.
        </p>
        <div className="mt-8">
          <AccountEmailForm mode="resend-verification" />
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-[900px] px-5 py-10 text-center sm:px-8 sm:py-14">
      <h1 className="font-[var(--font-heading)] text-4xl text-[#35483a]">
        {error ? "Verification link unavailable." : message || "Verifying your email…"}
      </h1>
      {error && <p className="mt-4 text-sm text-red-700">{error}</p>}
      {message && (
        <Link className="form-link mt-5 inline-block" href="/login/email">
          Continue to sign in
        </Link>
      )}
    </main>
  );
}
