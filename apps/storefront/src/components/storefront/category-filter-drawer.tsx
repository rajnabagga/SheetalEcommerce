"use client";

import { ChevronDown, Star, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useEffect, useState } from "react";
import { z } from "zod";
import type { CategoryDetails } from "@/components/storefront/category-banner";
import type { CategoryFilters } from "@/lib/category-catalog";
import { apiGet } from "@/lib/storefront-api";

const facetsSchema = z.object({
  sizes: z.array(z.string()),
  colorCounts: z.array(
    z.object({ value: z.string(), count: z.number().int().nonnegative(), hex: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable() }),
  ),
  ratingCounts: z
    .array(
      z.object({
        rating: z.number().int().min(1).max(5),
        count: z.number().int().nonnegative(),
      }),
    )
    .length(5),
});
type Facets = z.infer<typeof facetsSchema>;
type FacetsResult =
  { slug: string; data: Facets; error: false } | { slug: string; error: true };

function FilterSection({
  title,
  children,
  defaultOpen = false,
}: {
  title: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <details
      open={defaultOpen || undefined}
      className="group border-b border-[#d1d5db] py-5"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between font-[var(--font-heading)] text-base text-[#151515] [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown size={18} className="transition-transform group-open:rotate-180" />
      </summary>
      <div className="space-y-3 pt-4">{children}</div>
    </details>
  );
}

export function CategoryFilterDrawer({
  open,
  category,
  tag,
  filters,
  setFilters,
  changeTag,
  disabled,
  total,
  resultsError,
  minInput,
  maxInput,
  setMinInput,
  setMaxInput,
  priceError,
  applyPrice,
  clearFilters,
}: {
  open: boolean;
  category: CategoryDetails;
  tag?: string;
  filters: CategoryFilters;
  setFilters: React.Dispatch<React.SetStateAction<CategoryFilters>>;
  changeTag: (value: string) => void;
  disabled: boolean;
  total: number | null;
  resultsError: boolean;
  minInput: string;
  maxInput: string;
  setMinInput: (value: string) => void;
  setMaxInput: (value: string) => void;
  priceError: string;
  applyPrice: (event: React.FormEvent<HTMLFormElement>) => void;
  clearFilters: () => void;
}) {
  const [facets, setFacets] = useState<FacetsResult | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!open) return;
    let active = true;
    apiGet<unknown>(`/products/facets?category=${encodeURIComponent(category.slug)}`)
      .then((response) => {
        const data = facetsSchema.parse(response);
        if (active) setFacets({ slug: category.slug, data, error: false });
      })
      .catch((caught: unknown) => {
        console.error("Could not load category filter options:", caught);
        if (active) setFacets({ slug: category.slug, error: true });
      });
    return () => {
      active = false;
    };
  }, [open, category.slug, retry]);

  function toggle(key: "sizes" | "colors", value: string) {
    setFilters((current) => ({
      ...current,
      [key]: current[key].includes(value)
        ? current[key].filter((item) => item !== value)
        : [...current[key], value],
    }));
  }

  function facetContent(render: (data: Facets) => React.ReactNode) {
    if (!facets || facets.slug !== category.slug)
      return (
        <p role="status" className="text-sm text-[#667085]">
          Loading options…
        </p>
      );
    if (facets.error)
      return (
        <div role="alert" className="text-sm text-rose-700">
          Options could not be loaded.{" "}
          <button
            type="button"
            className="underline"
            onClick={() => {
              setFacets(null);
              setRetry((value) => value + 1);
            }}
          >
            Retry
          </button>
        </div>
      );
    return render(facets.data);
  }

  function options(key: "sizes" | "colors", data: Facets) {
    const items =
      key === "sizes"
        ? data.sizes.map((value) => ({ value, count: null, hex: null }))
        : data.colorCounts;
    if (!items.length)
      return <p className="text-sm text-[#667085]">No options available.</p>;
    return items.map(({ value, count, hex }) => (
      <label key={value} className="flex items-center gap-3 text-sm text-[#202020]">
        <input
          type="checkbox"
          checked={filters[key].includes(value)}
          disabled={disabled}
          onChange={() => toggle(key, value)}
          className="size-4 accent-[#35483a]"
        />
        {key === "colors" && (
          <span
            aria-hidden="true"
            className="size-5 shrink-0 rounded-full border border-[#d1d5db] bg-[#e5e7eb]"
            style={hex ? { backgroundColor: hex } : undefined}
          />
        )}
        <span>
          {value}
          {count !== null && <span className="ml-1 text-[#98a2b3]">({count})</span>}
        </span>
      </label>
    ));
  }

  return (
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-[80] bg-black/55" />
      <Dialog.Content
        id="category-filters"
        aria-describedby={undefined}
        className="fixed inset-y-0 left-0 z-[81] flex w-full max-w-[375px] flex-col bg-white shadow-xl outline-none"
      >
        <div className="flex items-center justify-between px-7 pt-8">
          <Dialog.Title className="text-2xl font-medium uppercase tracking-wide text-black">
            Filters
          </Dialog.Title>
          <Dialog.Close asChild>
            <button
              type="button"
              aria-label="Close filters"
              className="rounded p-1 text-[#98a2b3] hover:text-black"
            >
              <X size={21} />
            </button>
          </Dialog.Close>
        </div>
        <div className="overflow-y-auto px-7 pb-7">
          <p
            role="status"
            className="border-b border-[#344054] pb-5 pt-6 text-sm text-[#667085]"
          >
            {resultsError
              ? "Product count unavailable"
              : total === null
                ? "Loading products…"
                : `${total} ${total === 1 ? "Product" : "Products"}`}
          </p>
          <FilterSection title="Size" defaultOpen>
            {facetContent((data) => options("sizes", data))}
          </FilterSection>
          <FilterSection title="Color" defaultOpen>
            {facetContent((data) => options("colors", data))}
          </FilterSection>
          <FilterSection title="Ratings" defaultOpen>
            {facetContent((data) =>
              data.ratingCounts.map(({ rating, count }) => (
                <label
                  key={rating}
                  className="flex items-center gap-3 text-sm text-[#202020]"
                >
                  <input
                    type="checkbox"
                    value={rating}
                    checked={filters.ratings.includes(rating)}
                    disabled={disabled}
                    onChange={() =>
                      setFilters((current) => ({
                        ...current,
                        ratings: current.ratings.includes(rating)
                          ? current.ratings.filter((item) => item !== rating)
                          : [...current.ratings, rating],
                      }))
                    }
                    className="size-4 accent-[#35483a]"
                  />
                  <span aria-hidden="true" className="flex gap-0.5">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <Star
                        key={star}
                        size={16}
                        strokeWidth={0}
                        fill="currentColor"
                        className={star <= rating ? "text-[#f69400]" : "text-[#e1e4e9]"}
                      />
                    ))}
                  </span>
                  <span>
                    {rating} {rating === 1 ? "Star" : "Stars"}{" "}
                    <span className="text-[#98a2b3]">({count})</span>
                  </span>
                </label>
              )),
            )}
            <p className="text-xs text-[#667085]">
              Counts are for this category. Ratings use rounded averages of published
              reviews.
            </p>
          </FilterSection>
          <FilterSection title="Price">
            <form onSubmit={applyPrice} noValidate className="space-y-3">
              <label className="grid gap-1 text-xs text-[#55574f]">
                Minimum price (₹)
                <input
                  className="h-10 rounded border border-[#d8d1c5] px-3 text-sm"
                  inputMode="decimal"
                  value={minInput}
                  disabled={disabled}
                  onChange={(event) => setMinInput(event.target.value)}
                  aria-invalid={Boolean(priceError)}
                  aria-describedby={priceError ? "price-filter-error" : undefined}
                />
              </label>
              <label className="grid gap-1 text-xs text-[#55574f]">
                Maximum price (₹)
                <input
                  className="h-10 rounded border border-[#d8d1c5] px-3 text-sm"
                  inputMode="decimal"
                  value={maxInput}
                  disabled={disabled}
                  onChange={(event) => setMaxInput(event.target.value)}
                  aria-invalid={Boolean(priceError)}
                  aria-describedby={priceError ? "price-filter-error" : undefined}
                />
              </label>
              {priceError && (
                <p
                  role="alert"
                  id="price-filter-error"
                  className="text-sm text-rose-700"
                >
                  {priceError}
                </p>
              )}
              <button
                type="submit"
                disabled={disabled}
                className="bg-[#35483a] px-4 py-2 text-xs text-white disabled:opacity-50"
              >
                Apply price
              </button>
              <p className="text-xs text-[#667085]">
                Uses the product&apos;s base price.
              </p>
            </form>
          </FilterSection>
          <FilterSection title="Availability">
            {(
              [
                ["", "All products"],
                ["in_stock", "In stock"],
                ["out_of_stock", "Out of stock"],
              ] as const
            ).map(([value, label]) => (
              <label
                key={value}
                className="flex items-center gap-3 text-sm text-[#202020]"
              >
                <input
                  type="radio"
                  name="category-availability"
                  checked={filters.availability === value}
                  disabled={disabled}
                  onChange={() =>
                    setFilters((current) => ({ ...current, availability: value }))
                  }
                  className="size-4 accent-[#35483a]"
                />
                {label}
              </label>
            ))}
          </FilterSection>
          {category.tags.length > 0 && (
            <FilterSection title="Category attribute">
              <label className="grid gap-2 text-xs text-[#55574f]">
                Choose one attribute
                <select
                  value={tag ?? ""}
                  disabled={disabled}
                  onChange={(event) => changeTag(event.target.value)}
                  className="h-10 rounded border border-[#d8d1c5] bg-white px-2 text-sm"
                >
                  <option value="">All attributes</option>
                  {tag && !category.tags.some((item) => item.id === tag) && (
                    <option value={tag}>Unavailable attribute</option>
                  )}
                  {Array.from(new Set(category.tags.map((item) => item.groupName))).map(
                    (group) => (
                      <optgroup key={group} label={group}>
                        {category.tags
                          .filter((item) => item.groupName === group)
                          .map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.label}
                            </option>
                          ))}
                      </optgroup>
                    ),
                  )}
                </select>
              </label>
            </FilterSection>
          )}
          <button
            type="button"
            disabled={disabled}
            onClick={clearFilters}
            className="mt-6 border border-[#b8ad9d] px-5 py-2.5 text-xs text-[#35483a] disabled:opacity-50"
          >
            Clear filters
          </button>
        </div>
      </Dialog.Content>
    </Dialog.Portal>
  );
}
