import React from "react";

export function ReviewRating({
  averageRating,
  count,
  href = "#reviews",
  variant = "detail",
}: {
  averageRating: number | null;
  count: number;
  href?: string;
  variant?: "detail" | "card";
}) {
  const rating = averageRating === null ? null : Math.round(averageRating * 10) / 10;
  const label =
    count === 0
      ? "No customer reviews yet. View customer reviews."
      : rating === null
        ? "Customer rating unavailable. View customer reviews."
        : `${rating.toFixed(1)} out of 5 stars from ${count} ${count === 1 ? "review" : "reviews"}. View customer reviews.`;

  return (
    <a
      href={href}
      aria-label={label}
      className="mt-3 inline-flex items-center gap-2 text-sm"
    >
      {count > 0 && rating === null ? (
        <span>Rating unavailable</span>
      ) : (
        <>
          <span
            aria-hidden="true"
            className={`inline-flex gap-1 leading-none ${variant === "card" ? "text-base" : "text-xl"}`}
          >
            {Array.from({ length: 5 }, (_, index) => (
              <span key={index} className="relative inline-block text-[#b4b4ad]">
                {variant === "card" ? "★" : "☆"}
                <span
                  className="absolute left-0 top-0 overflow-hidden whitespace-nowrap text-[#ffc329]"
                  style={{
                    width: `${Math.min(1, Math.max(0, (rating ?? 0) - index)) * 100}%`,
                  }}
                >
                  ★
                </span>
              </span>
            ))}
          </span>
          {count === 0 && variant === "detail" && (
            <span className="text-xs text-[#77776f]">No reviews yet</span>
          )}
        </>
      )}
    </a>
  );
}
