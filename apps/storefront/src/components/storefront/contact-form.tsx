"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Check } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

const contactSchema = z.object({
  name: z.string().min(2, "Please enter your name."),
  email: z.email("Enter a valid email address."),
  subject: z.string().min(3, "Please add a subject."),
  message: z.string().min(10, "Please share a little more detail."),
});

type ContactValues = z.infer<typeof contactSchema>;

export function ContactForm() {
  const [sent, setSent] = useState(false);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ContactValues>({ resolver: zodResolver(contactSchema) });

  if (sent) {
    return (
      <div className="border border-[#dfe3d9] bg-[#f2f4ef] p-6" role="status">
        <Check size={19} className="text-[#35483a]" />
        <h2 className="mt-3 font-[var(--font-heading)] text-2xl text-[#35483a]">
          Thanks for reaching out.
        </h2>
        <p className="mt-2 text-sm text-[#77776f]">
          This preview form does not send messages yet. Email hello@sheetal.store.
        </p>
      </div>
    );
  }

  return (
    <form
      className="space-y-4"
      noValidate
      onSubmit={handleSubmit(async () => setSent(true))}
    >
      {(
        [
          ["name", "Your name", "text"],
          ["email", "Email address", "email"],
          ["subject", "Subject", "text"],
        ] as const
      ).map(([field, label, type]) => (
        <div key={field}>
          <label className="form-label" htmlFor={`contact-${field}`}>
            {label}
          </label>
          <input
            className="form-input"
            id={`contact-${field}`}
            type={type}
            aria-invalid={Boolean(errors[field])}
            {...register(field)}
          />
          {errors[field] && <p className="form-error">{errors[field]?.message}</p>}
        </div>
      ))}
      <div>
        <label className="form-label" htmlFor="contact-message">
          How can we help?
        </label>
        <textarea
          className="form-input min-h-36 resize-y py-3"
          id="contact-message"
          aria-invalid={Boolean(errors.message)}
          {...register("message")}
        />
        {errors.message && <p className="form-error">{errors.message.message}</p>}
      </div>
      <button
        className="min-h-12 w-full bg-[#35483a] px-5 text-[10px] font-medium uppercase tracking-[0.15em] text-white transition-colors hover:bg-[#26372a] disabled:opacity-60 sm:w-auto sm:min-w-48"
        disabled={isSubmitting}
        type="submit"
      >
        {isSubmitting ? "Sending…" : "Send your note"}
      </button>
    </form>
  );
}
