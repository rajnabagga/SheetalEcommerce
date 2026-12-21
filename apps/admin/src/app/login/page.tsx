"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { postAuthData } from "@/lib/auth-client";

export default function AdminLoginPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setIsSubmitting(true);
    const formData = new FormData(event.currentTarget);
    try {
      await postAuthData("/auth/admin/login", {
        email: formData.get("email"),
        password: formData.get("password"),
      });
      router.replace("/");
      router.refresh();
    } catch (requestError) {
      setError(
        requestError instanceof Error
          ? requestError.message
          : "Sign-in failed. Check your credentials and try again.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f6f7f9] px-4 py-10">
      <section className="w-full max-w-md rounded-2xl border border-[#e7eaf0] bg-white p-7 shadow-sm sm:p-9">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#598067]">
          Sheetal Commerce
        </p>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-[#26372e]">
          Administrator sign in
        </h1>
        <p className="mt-2 text-sm leading-6 text-[#768195]">
          Use your verified staff account to access store operations.
        </p>
        <form className="mt-7 space-y-5" onSubmit={submit}>
          <div>
            <label
              className="mb-2 block text-xs font-medium text-[#475467]"
              htmlFor="email"
            >
              Email address
            </label>
            <input
              autoComplete="username"
              className="h-11 w-full rounded-lg border border-[#dfe3e8] px-3 text-sm outline-none focus:border-[#688f73] focus:ring-3 focus:ring-[#e5efe8]"
              id="email"
              name="email"
              type="email"
              maxLength={320}
              required
            />
          </div>
          <div>
            <label
              className="mb-2 block text-xs font-medium text-[#475467]"
              htmlFor="password"
            >
              Password
            </label>
            <input
              autoComplete="current-password"
              className="h-11 w-full rounded-lg border border-[#dfe3e8] px-3 text-sm outline-none focus:border-[#688f73] focus:ring-3 focus:ring-[#e5efe8]"
              id="password"
              name="password"
              type="password"
              minLength={12}
              maxLength={72}
              required
            />
          </div>
          {error && (
            <p className="text-sm text-red-700" role="alert">
              {error}
            </p>
          )}
          <button
            className="flex h-11 w-full items-center justify-center rounded-lg bg-[#283d32] text-sm font-medium text-white transition-colors hover:bg-[#203128] disabled:opacity-60"
            disabled={isSubmitting}
            type="submit"
          >
            {isSubmitting ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </section>
    </main>
  );
}
