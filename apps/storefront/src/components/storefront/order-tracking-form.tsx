"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function OrderTrackingForm() {
  const [orderNumber, setOrderNumber] = useState("");
  const router = useRouter();

  return (
    <div className="mx-auto w-full max-w-[620px]">
      <form
        className="flex flex-col gap-3 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault();
          const number = orderNumber.trim();
          if (number)
            router.push(`/my-account/orders/${encodeURIComponent(number)}/tracking`);
        }}
      >
        <label className="sr-only" htmlFor="tracking-number">
          Order number
        </label>
        <input
          className="form-input min-h-12 flex-1"
          id="tracking-number"
          placeholder="Order number"
          maxLength={40}
          value={orderNumber}
          onChange={(event) => setOrderNumber(event.target.value)}
          required
        />
        <button
          className="inline-flex min-h-12 items-center justify-center bg-[#35483a] px-6 text-xs uppercase text-white"
          type="submit"
        >
          Find my order
        </button>
      </form>
      <p className="mt-5 text-xs text-[#85857d]">
        Sign in to the customer account used for this order to see its shipment details.
      </p>
    </div>
  );
}
