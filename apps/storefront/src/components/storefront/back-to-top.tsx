"use client";

import { ArrowUp } from "lucide-react";
import { useSyncExternalStore } from "react";

function subscribeToScroll(callback: () => void) {
  window.addEventListener("scroll", callback, { passive: true });
  return () => window.removeEventListener("scroll", callback);
}

function isScrolled() {
  return window.scrollY > 0;
}

export function BackToTop() {
  const visible = useSyncExternalStore(subscribeToScroll, isScrolled, () => false);

  if (!visible) return null;

  return (
    <button
      type="button"
      aria-label="Back to top"
      className="fixed bottom-24 right-4 z-[60] flex size-12 items-center justify-center rounded-full border border-black bg-[#f7f1e5] text-black shadow-lg hover:bg-[#efe5d2] sm:bottom-28 sm:right-7"
      onClick={() =>
        window.scrollTo({
          top: 0,
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "instant"
            : "smooth",
        })
      }
    >
      <ArrowUp aria-hidden="true" size={22} />
    </button>
  );
}
