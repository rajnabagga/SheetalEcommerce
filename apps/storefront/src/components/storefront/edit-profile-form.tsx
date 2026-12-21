"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { useAccount } from "@/components/storefront/account-shell";
import { apiPatch } from "@/lib/storefront-api";

const profileSchema = z.object({
  firstName: z.string().trim().min(1, "Enter your first name.").max(100),
  lastName: z.string().trim().min(1, "Enter your last name.").max(100),
  phone: z
    .string()
    .trim()
    .refine((value) => value === "" || /^[+]?[\d\s()-]{6,32}$/.test(value), {
      message: "Enter a valid phone number.",
    }),
});
type ProfileValues = z.infer<typeof profileSchema>;

export function EditProfileForm() {
  const { user, refresh } = useAccount();
  const [status, setStatus] = useState<"idle" | "saved" | "error">("idle");
  const [error, setError] = useState("");
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      firstName: user.firstName ?? "",
      lastName: user.lastName ?? "",
      phone: user.phone ?? "",
    },
  });
  const input =
    "mt-2 min-h-12 w-full border border-[#dedbd2] bg-white px-3 text-sm outline-none focus:border-[#a67c00]";

  async function save(values: ProfileValues) {
    setStatus("idle");
    setError("");
    try {
      await apiPatch(`/users/${encodeURIComponent(user.id)}`, {
        firstName: values.firstName,
        lastName: values.lastName,
        phone: values.phone || null,
      });
      await refresh();
      setStatus("saved");
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Your profile could not be saved.",
      );
      setStatus("error");
    }
  }

  return (
    <form className="max-w-xl space-y-5" noValidate onSubmit={handleSubmit(save)}>
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block text-sm font-medium">
          First name *
          <input
            autoComplete="given-name"
            className={input}
            aria-invalid={Boolean(errors.firstName)}
            {...register("firstName")}
          />
          {errors.firstName && (
            <span role="alert" className="mt-1 block text-xs text-red-700">
              {errors.firstName.message}
            </span>
          )}
        </label>
        <label className="block text-sm font-medium">
          Last name *
          <input
            autoComplete="family-name"
            className={input}
            aria-invalid={Boolean(errors.lastName)}
            {...register("lastName")}
          />
          {errors.lastName && (
            <span role="alert" className="mt-1 block text-xs text-red-700">
              {errors.lastName.message}
            </span>
          )}
        </label>
      </div>
      <label className="block text-sm font-medium">
        Email ID
        <input className={`${input} bg-[#f3f1ea]`} value={user.email ?? ""} readOnly />
        <span className="mt-1 block text-xs font-normal text-[#6b7280]">
          Your email address cannot be changed here.
        </span>
      </label>
      <label className="block text-sm font-medium">
        Mobile number
        <input
          type="tel"
          autoComplete="tel"
          className={input}
          aria-invalid={Boolean(errors.phone)}
          {...register("phone")}
        />
        {errors.phone && (
          <span role="alert" className="mt-1 block text-xs text-red-700">
            {errors.phone.message}
          </span>
        )}
      </label>
      {status === "saved" && (
        <p role="status" className="text-sm text-green-800">
          Your profile has been updated.
        </p>
      )}
      {status === "error" && (
        <p role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={isSubmitting}
        className="bg-[#35483a] px-7 py-3 text-sm text-white disabled:opacity-60"
      >
        {isSubmitting ? "Saving…" : "Save changes"}
      </button>
    </form>
  );
}
