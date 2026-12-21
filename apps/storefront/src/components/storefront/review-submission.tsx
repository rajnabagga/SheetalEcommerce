"use client";

import Link from "next/link";
import { useState } from "react";
import type { FormEvent } from "react";
import { z } from "zod";
import { apiGet, apiPost, StorefrontApiError } from "@/lib/storefront-api";

const eligibilitySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("eligible"), orderItemId: z.string().uuid() }),
  z.object({ kind: z.literal("purchase_required") }),
  z.object({
    kind: z.literal("already_reviewed"),
    status: z.enum(["PENDING", "PUBLISHED", "REJECTED"]).nullable(),
  }),
]);
type Eligibility = z.infer<typeof eligibilitySchema>;
type State = { kind: "idle" | "loading" | "signed_out" | "submitted" } | Eligibility;

export function ReviewSubmission({ productId }: { productId: string }) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [rating, setRating] = useState(0);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function checkEligibility() {
    setError("");
    setState({ kind: "loading" });
    try {
      const result = await apiGet<unknown>(
        `/reviews/eligibility?productId=${encodeURIComponent(productId)}`,
      );
      setState(eligibilitySchema.parse(result));
    } catch (caught) {
      if (caught instanceof StorefrontApiError && caught.status === 401) {
        setState({ kind: "signed_out" });
      } else {
        console.error("Could not check review eligibility:", caught);
        setState({ kind: "idle" });
        setError("Could not check review eligibility. Please try again.");
      }
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || state.kind !== "eligible") return;
    if (!rating || (!title.trim() && !body.trim())) {
      setError("Select a rating and enter a review title or your feedback.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await apiPost("/reviews", {
        productId,
        orderItemId: state.orderItemId,
        rating,
        ...(title.trim() ? { title: title.trim() } : {}),
        ...(body.trim() ? { body: body.trim() } : {}),
      });
      setState({ kind: "submitted" });
    } catch (caught) {
      if (caught instanceof StorefrontApiError && caught.status === 401) {
        setState({ kind: "signed_out" });
      } else if (caught instanceof StorefrontApiError && caught.code === "PURCHASE_REQUIRED") {
        setState({ kind: "purchase_required" });
      } else if (caught instanceof StorefrontApiError && caught.code === "REVIEW_ALREADY_SUBMITTED") {
        setState({ kind: "already_reviewed", status: null });
      } else {
        console.error("Could not submit product review:", caught);
        setError("Your review could not be submitted. Please try again.");
      }
    } finally {
      setBusy(false);
    }
  }

  const fieldClass = "mt-2 w-full border border-[#d6cbbd] bg-white px-3 py-2 text-sm text-[#282820] focus:outline-2 focus:outline-[#8b6349]";
  return (
    <div className="mt-5">
      {state.kind === "idle" && (
        <button type="button" onClick={() => void checkEligibility()} className="border border-[#8b6349] px-5 py-2 text-sm font-semibold text-[#704e39] hover:bg-[#f8f2ec]">
          Write a review
        </button>
      )}
      {state.kind === "loading" && <p role="status" className="text-sm">Checking your purchase...</p>}
      {state.kind === "signed_out" && (
        <p className="text-sm">
          <Link className="underline" href="/login">Sign in</Link> to review a delivered purchase. After signing in, return to this product.
        </p>
      )}
      {state.kind === "purchase_required" && (
        <p role="status" className="text-sm">Only customers with a delivered purchase of this product can leave a review.</p>
      )}
      {state.kind === "already_reviewed" && (
        <p role="status" className="text-sm">
          {state.status === "PENDING" ? "Your review is awaiting approval." :
            state.status === "PUBLISHED" ? "Your review has been published." :
            state.status === "REJECTED" ? "Your review was not approved." :
            "You have already reviewed this product."}
        </p>
      )}
      {state.kind === "submitted" && (
        <p role="status" className="text-sm">Thank you! Your review has been submitted for approval.</p>
      )}
      {state.kind === "eligible" && (
        <form onSubmit={submit} className="max-w-xl space-y-4">
          <fieldset>
            <legend className="text-sm font-semibold">Your rating</legend>
            <div className="mt-2 flex flex-wrap gap-3">
              {[1, 2, 3, 4, 5].map((value) => (
                <label key={value} className="flex items-center gap-1 text-sm">
                  <input type="radio" name={`review-rating-${productId}`} value={value} checked={rating === value} onChange={() => setRating(value)} required disabled={busy} />
                  {value} {value === 1 ? "star" : "stars"}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block text-sm font-semibold">
            Review title
            <input className={fieldClass} value={title} onChange={(event) => setTitle(event.target.value)} maxLength={180} disabled={busy} />
          </label>
          <label className="block text-sm font-semibold">
            Your review
            <textarea className={fieldClass} rows={4} value={body} onChange={(event) => setBody(event.target.value)} maxLength={4000} disabled={busy} />
          </label>
          <p className="text-xs text-[#66675f]">Enter a title or review. Your feedback will appear after admin approval.</p>
          <button type="submit" disabled={busy} className="border border-[#17352a] bg-[#17352a] px-5 py-2 text-sm font-semibold text-white disabled:opacity-60">
            {busy ? "Submitting..." : "Submit review"}
          </button>
        </form>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
    </div>
  );
}
