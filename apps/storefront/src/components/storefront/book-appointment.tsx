"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { appointmentFormSchema } from "@sheetal/validation";
import { Check, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { Dialog } from "radix-ui";
import { useRef, useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { apiPost, StorefrontApiError } from "@/lib/storefront-api";

type FormInput = z.input<typeof appointmentFormSchema>;
type FormValues = z.output<typeof appointmentFormSchema>;

const fields = [
  { key: "name", label: "Name", type: "text", autoComplete: "name", maxLength: 200 },
  {
    key: "email",
    label: "Email",
    type: "email",
    autoComplete: "email",
    maxLength: 320,
  },
  { key: "contact", label: "Contact", type: "tel", autoComplete: "tel", maxLength: 25 },
  {
    key: "address",
    label: "Address",
    type: "text",
    autoComplete: "street-address",
    maxLength: 1000,
  },
  {
    key: "city",
    label: "City",
    type: "text",
    autoComplete: "address-level2",
    maxLength: 120,
  },
  {
    key: "pincode",
    label: "Pincode",
    type: "text",
    autoComplete: "postal-code",
    maxLength: 6,
  },
] as const;

function AppointmentForm({
  onSubmittingChange,
}: {
  onSubmittingChange: (value: boolean) => void;
}) {
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const submission = useRef<{ key: string; values: FormValues } | null>(null);
  const busy = useRef(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormValues>({
    resolver: zodResolver(appointmentFormSchema),
    defaultValues: { requirement: "" },
  });

  async function submit(values: FormValues) {
    if (busy.current) return;
    busy.current = true;
    onSubmittingChange(true);
    setError("");
    // Keep an uncertain network retry identical instead of creating another booking.
    if (!submission.current) submission.current = { key: crypto.randomUUID(), values };
    try {
      await apiPost("/appointments", {
        ...submission.current.values,
        submissionKey: submission.current.key,
      });
      setSubmitted(true);
    } catch (caught) {
      if (
        !uncertain &&
        caught instanceof StorefrontApiError &&
        caught.status < 500 &&
        caught.status !== 408
      ) {
        submission.current = null;
        setUncertain(false);
      } else {
        setUncertain(true);
      }
      setError(
        caught instanceof Error
          ? caught.message
          : "Could not submit your appointment request. Please try again.",
      );
    } finally {
      busy.current = false;
      onSubmittingChange(false);
    }
  }

  if (submitted) {
    return (
      <div role="status" className="py-10 text-center text-[#5b4114]">
        <Check aria-hidden="true" className="mx-auto mb-4 size-10" />
        <h3 className="text-2xl font-semibold">Thank you for your request!</h3>
        <p className="mt-4 leading-7">
          Your appointment request has been saved. Our team will review it and email you
          when it is accepted or rejected.
        </p>
        <Dialog.Close className="mt-7 min-h-12 rounded border border-[#5b4114] px-8 font-medium">
          Close
        </Dialog.Close>
      </div>
    );
  }

  return (
    <form
      noValidate
      onSubmit={(event) => void handleSubmit(submit)(event)}
      className="mt-7 space-y-5 sm:space-y-6"
    >
      <fieldset
        disabled={isSubmitting || uncertain}
        className="grid grid-cols-2 gap-x-5 gap-y-5 disabled:opacity-70 sm:gap-y-6"
      >
        {fields.map(({ key, label, type, autoComplete, maxLength }) => (
          <div
            key={key}
            className={
              key === "city" || key === "pincode" ? "col-span-1" : "col-span-2"
            }
          >
            <label
              htmlFor={`appointment-${key}`}
              className="mb-1 block text-sm text-[#69758a]"
            >
              {label}{" "}
              <span className="text-red-600" aria-hidden="true">
                *
              </span>
            </label>
            <input
              id={`appointment-${key}`}
              {...register(key)}
              type={type}
              autoComplete={autoComplete}
              maxLength={maxLength}
              inputMode={key === "pincode" ? "numeric" : undefined}
              required
              aria-invalid={Boolean(errors[key])}
              aria-describedby={errors[key] ? `appointment-${key}-error` : undefined}
              className="min-h-11 w-full rounded-none border-0 border-b border-[#e6a233] bg-[#e8f0fd] px-2 py-2 text-base text-black outline-none focus:ring-2 focus:ring-[#b88028]"
            />
            {errors[key] && (
              <p id={`appointment-${key}-error`} className="mt-1 text-xs text-red-700">
                {errors[key].message}
              </p>
            )}
          </div>
        ))}
        <div className="col-span-2">
          <label
            htmlFor="appointment-requirement"
            className="mb-1 block text-sm text-[#69758a]"
          >
            Your Requirement <span className="text-xs">(optional)</span>
          </label>
          <textarea
            id="appointment-requirement"
            {...register("requirement")}
            maxLength={5000}
            rows={3}
            aria-invalid={Boolean(errors.requirement)}
            aria-describedby={
              errors.requirement ? "appointment-requirement-error" : undefined
            }
            className="w-full resize-y rounded-none border-0 border-b border-[#e6a233] bg-transparent px-2 py-2 text-base text-black outline-none focus:ring-2 focus:ring-[#b88028]"
          />
          {errors.requirement && (
            <p id="appointment-requirement-error" className="mt-1 text-xs text-red-700">
              {errors.requirement.message}
            </p>
          )}
        </div>
      </fieldset>
      {error && (
        <p role="alert" className="text-sm text-red-700">
          {error}{" "}
          {uncertain &&
            "Retry to confirm your original request without creating a duplicate."}
        </p>
      )}
      <div className="pt-2 text-center">
        <button
          type="submit"
          disabled={isSubmitting}
          className="min-h-12 min-w-56 rounded border border-[#283548] px-6 py-3 font-semibold text-black transition-colors hover:bg-[#eadfc9] disabled:opacity-60"
        >
          {isSubmitting ? "Submitting..." : "Book Appointment"}
        </button>
      </div>
    </form>
  );
}

export function BookAppointment() {
  const pathname = usePathname();
  if (pathname === "/checkout" || pathname.startsWith("/checkout/")) return null;
  return <AppointmentDialog key={pathname} />;
}

function AppointmentDialog() {
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(value) => {
        if (!submitting) setOpen(value);
      }}
    >
      <Dialog.Trigger asChild>
        <button
          type="button"
          className="fixed bottom-5 right-4 z-[60] min-h-12 border border-black bg-[#f7f1e5] px-4 py-3 text-sm font-bold text-black shadow-lg hover:bg-[#efe5d2] sm:bottom-7 sm:right-7 sm:px-5 sm:text-base"
        >
          <span className="absolute -top-3 left-2 bg-white px-1 text-[10px] leading-5 sm:text-xs">
            FOR CUSTOMIZATION
          </span>
          Book Appointment
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-[#302000]/80 backdrop-blur-sm" />
        <Dialog.Content className="fixed left-1/2 top-1/2 z-[91] max-h-[92dvh] w-[calc(100%-1.5rem)] max-w-[640px] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[32px] border-[5px] border-[#ffa61c] bg-[#f7f1e5] px-5 pb-7 pt-7 shadow-2xl outline-none sm:rounded-[40px] sm:px-10 sm:pb-10">
          <Dialog.Title className="pr-7 font-[var(--font-heading)] text-2xl font-semibold tracking-wide text-[#604315] sm:text-[38px] sm:leading-tight">
            Book An Appointment
          </Dialog.Title>
          <Dialog.Description className="mt-2 text-sm text-[#69758a]">
            Fields marked <span className="text-red-600">*</span> are required
          </Dialog.Description>
          <Dialog.Close asChild>
            <button
              type="button"
              disabled={submitting}
              aria-label="Close appointment form"
              className="absolute right-4 top-4 rounded-full p-2 text-[#604315] hover:bg-[#eadfc9] disabled:opacity-50"
            >
              <X size={20} />
            </button>
          </Dialog.Close>
          <AppointmentForm onSubmittingChange={setSubmitting} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
