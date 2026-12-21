"use client";

import Link from "next/link";
import { zodResolver } from "@hookform/resolvers/zod";
import { Check, Eye, EyeOff } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { useRouter } from "next/navigation";
import { authRequest } from "@/lib/auth-client";

const authSchema = z.object({
  firstName: z.string().trim().min(1, "Enter your first name.").max(100).optional(),
  lastName: z.string().trim().min(1, "Enter your last name.").max(100).optional(),
  email: z.email("Enter a valid email address."),
  password: z.string().min(12, "Use at least 12 characters.").max(72),
});

type AuthValues = z.infer<typeof authSchema>;

export function AuthForm({
  mode,
  checkout = false,
}: {
  mode: "login" | "register";
  checkout?: boolean;
}) {
  const router = useRouter();
  const [submitted, setSubmitted] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");
  const [requestError, setRequestError] = useState("");
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<AuthValues>({
    resolver: zodResolver(authSchema),
  });

  const onSubmit = async (values: AuthValues) => {
    setRequestError("");
    try {
      if (mode === "register") {
        await authRequest("/auth/register", {
          firstName: values.firstName,
          lastName: values.lastName,
          email: values.email,
          password: values.password,
        });
        setSuccessMessage(
          "If an account can be created for this email, verification instructions will arrive shortly.",
        );
        setSubmitted(true);
        return;
      }
      await authRequest("/auth/login", {
        email: values.email,
        password: values.password,
      });
      router.replace(checkout ? "/checkout" : "/my-account");
      router.refresh();
    } catch (error) {
      setRequestError(
        error instanceof Error ? error.message : "The request could not be completed.",
      );
    }
  };

  return (
    <div
      className={
        checkout
          ? "w-full bg-white"
          : "mx-auto w-full max-w-[470px] border border-[#e9e6de] bg-white p-6 sm:p-9"
      }
    >
      {submitted ? (
        <div className="py-7 text-center">
          <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-[#eef0e9] text-[#35483a]">
            <Check size={20} />
          </span>
          <h2 className="mt-5 font-[var(--font-heading)] text-3xl text-[#35483a]">
            {mode === "login" ? "Welcome back." : "Check your inbox."}
          </h2>
          <p className="mt-3 text-sm leading-6 text-[#77776f]">{successMessage}</p>
          {mode === "register" && (
            <Link
              className="mt-4 inline-flex text-xs text-[#687661] underline underline-offset-4"
              href="/verify-email"
            >
              Resend verification email
            </Link>
          )}
          <Link
            className="mt-6 inline-flex min-h-11 items-center justify-center bg-[#35483a] px-5 text-[10px] font-medium uppercase tracking-[0.14em] text-white hover:bg-[#26372a]"
            href={checkout ? "/login?next=checkout" : "/"}
          >
            {checkout ? "Return to checkout sign in" : "Back to the shop"}
          </Link>
        </div>
      ) : (
        <form
          method="post"
          className="space-y-5"
          noValidate
          onSubmit={handleSubmit(onSubmit)}
        >
          {mode === "register" && (
            <div className="grid gap-5 sm:grid-cols-2">
              <div>
                <label className="form-label" htmlFor="first-name">
                  First name
                </label>
                <input
                  autoComplete="given-name"
                  className="form-input"
                  id="first-name"
                  required
                  aria-invalid={Boolean(errors.firstName)}
                  {...register("firstName")}
                />
                {errors.firstName && (
                  <p className="form-error" role="alert">
                    {errors.firstName.message}
                  </p>
                )}
              </div>
              <div>
                <label className="form-label" htmlFor="last-name">
                  Last name
                </label>
                <input
                  autoComplete="family-name"
                  className="form-input"
                  id="last-name"
                  required
                  aria-invalid={Boolean(errors.lastName)}
                  {...register("lastName")}
                />
                {errors.lastName && (
                  <p className="form-error" role="alert">
                    {errors.lastName.message}
                  </p>
                )}
              </div>
            </div>
          )}
          <div>
            <label className="form-label" htmlFor="email">
              Email address
            </label>
            <input
              autoComplete="email"
              className="form-input"
              id="email"
              type="email"
              required
              maxLength={320}
              aria-invalid={Boolean(errors.email)}
              {...register("email")}
            />
            {errors.email && (
              <p className="form-error" role="alert">
                {errors.email.message}
              </p>
            )}
          </div>
          <div>
            <label className="form-label" htmlFor="password">
              Password
            </label>
            <div className="relative">
              <input
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                className="form-input pr-12"
                id="password"
                type={showPassword ? "text" : "password"}
                aria-invalid={Boolean(errors.password)}
                maxLength={72}
                {...register("password")}
              />
              <button
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-[#77776f]"
                type="button"
                onClick={() => setShowPassword((visible) => !visible)}
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>
            {requestError && (
              <p className="form-error" role="alert">
                {requestError}
              </p>
            )}
            {errors.password && (
              <p className="form-error" role="alert">
                {errors.password.message}
              </p>
            )}
          </div>
          {mode === "login" && (
            <div className="flex justify-end">
              <Link
                className="text-xs text-[#687661] underline underline-offset-4 hover:text-[#35483a]"
                href="/forgot-password"
              >
                Forgot password?
              </Link>
            </div>
          )}
          <button
            className="flex min-h-12 w-full items-center justify-center bg-[#35483a] px-5 text-[10px] font-medium uppercase tracking-[0.15em] text-white transition-colors hover:bg-[#26372a] disabled:opacity-60"
            disabled={isSubmitting}
            type="submit"
          >
            {isSubmitting
              ? "Please wait…"
              : mode === "login"
                ? "Sign in"
                : "Create account"}
          </button>
          <p className="text-center text-xs text-[#77776f]">
            {mode === "login" ? "New to Sheetal?" : "Already have an account?"}{" "}
            <Link
              className="font-medium text-[#35483a] underline underline-offset-4"
              href={
                checkout
                  ? "/login?next=checkout"
                  : mode === "login"
                    ? "/register"
                    : "/login/email"
              }
            >
              {mode === "login" ? "Create an account" : "Sign in"}
            </Link>
          </p>
        </form>
      )}
    </div>
  );
}
