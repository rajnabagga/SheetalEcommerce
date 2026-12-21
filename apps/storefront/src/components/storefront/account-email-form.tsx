"use client";

import Link from "next/link";
import { useState } from "react";
import { authRequest } from "@/lib/auth-client";

export function AccountEmailForm({
  mode,
}: {
  mode: "forgot-password" | "resend-verification";
}) {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setIsSubmitting(true);
    try {
      await authRequest(
        `/auth/${mode === "forgot-password" ? "password/forgot" : "email/verification/resend"}`,
        {
          email,
        },
      );
      setMessage(
        "If the supplied email matches an eligible account, instructions will arrive shortly.",
      );
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "The request could not be completed.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-[470px] border border-[#e9e6de] bg-white p-6 sm:p-9">
      {message ? (
        <div role="status" className="space-y-5 text-center">
          <p className="text-sm leading-6 text-[#35483a]">{message}</p>
          <Link className="form-link" href="/login/email">
            Return to sign in
          </Link>
        </div>
      ) : (
        <form className="space-y-5" onSubmit={submit}>
          <div>
            <label className="form-label" htmlFor="account-email">
              Email address
            </label>
            <input
              autoComplete="email"
              className="form-input"
              id="account-email"
              type="email"
              required
              maxLength={320}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </div>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button
            className="flex min-h-12 w-full items-center justify-center bg-[#35483a] px-5 text-[10px] font-medium uppercase tracking-[0.15em] text-white transition-colors hover:bg-[#26372a] disabled:opacity-60"
            disabled={isSubmitting}
            type="submit"
          >
            {isSubmitting ? "Please wait…" : "Send instructions"}
          </button>
          <p className="text-center text-xs text-[#77776f]">
            <Link className="form-link" href="/login/email">
              Return to sign in
            </Link>
          </p>
        </form>
      )}
    </div>
  );
}
