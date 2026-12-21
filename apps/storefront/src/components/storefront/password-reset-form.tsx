"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { authRequest } from "@/lib/auth-client";

export function PasswordResetForm({ invitation = false }: { invitation?: boolean }) {
  const [token, setToken] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const tokenLoaded = useRef(false);

  useEffect(() => {
    if (tokenLoaded.current) return;
    tokenLoaded.current = true;
    const value = new URLSearchParams(window.location.hash.slice(1)).get("token") ?? "";
    window.history.replaceState(null, "", window.location.pathname);
    queueMicrotask(() => setToken(value));
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setIsSubmitting(true);
    try {
      const result = await authRequest<{ message: string }>(invitation ? "/auth/staff/accept-invitation" : "/auth/password/reset", {
        token,
        password,
      });
      setMessage(result.message);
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

  if (!token) {
    return (
      <div className="mx-auto w-full max-w-[470px] border border-[#e9e6de] bg-white p-6 text-center sm:p-9">
        <p className="text-sm text-[#77776f]">
          {invitation ? "Open the staff invitation link from your email." : "Open the password reset link from your email."}
        </p>
        {invitation ? <p className="mt-5 text-sm text-[#77776f]">Contact an administrator for a new invitation.</p> : (
          <Link className="form-link mt-5 inline-block" href="/forgot-password">Request another link</Link>
        )}
      </div>
    );
  }

  if (message) {
    return (
      <div
        role="status"
        className="mx-auto w-full max-w-[470px] border border-[#e9e6de] bg-white p-6 text-center sm:p-9"
      >
        <p className="text-sm text-[#35483a]">{message}</p>
        {!invitation && <Link className="form-link mt-5 inline-block" href="/login/email">Sign in</Link>}
      </div>
    );
  }

  return (
    <form
      className="mx-auto w-full max-w-[470px] space-y-5 border border-[#e9e6de] bg-white p-6 sm:p-9"
      onSubmit={submit}
    >
      <div>
        <label className="form-label" htmlFor="new-password">
          New password
        </label>
        <input
          autoComplete="new-password"
          className="form-input"
          id="new-password"
          type="password"
          minLength={12}
          maxLength={72}
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />
      </div>
      <div>
        <label className="form-label" htmlFor="confirm-password">
          Confirm new password
        </label>
        <input
          autoComplete="new-password"
          className="form-input"
          id="confirm-password"
          type="password"
          minLength={12}
          maxLength={72}
          required
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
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
        {isSubmitting ? "Please wait…" : invitation ? "Activate staff account" : "Update password"}
      </button>
    </form>
  );
}
