"use client";

import { useEffect } from "react";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Storefront route error:", error);
  }, [error]);

  return (
    <div className="mx-auto flex min-h-[60vh] max-w-[720px] flex-col items-center justify-center px-5 text-center">
      <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-[#927258]">
        A small pause
      </p>
      <h1 className="mt-3 font-[var(--font-heading)] text-4xl text-[#35483a]">
        We couldn’t load this page.
      </h1>
      <p className="mt-3 text-sm text-[#77776f]">
        Please try again. If the problem continues, our team can help.
      </p>
      <button
        className="mt-6 min-h-11 bg-[#35483a] px-6 text-[10px] font-medium uppercase tracking-[0.14em] text-white hover:bg-[#26372a]"
        onClick={() => reset()}
        type="button"
      >
        Try again
      </button>
    </div>
  );
}
