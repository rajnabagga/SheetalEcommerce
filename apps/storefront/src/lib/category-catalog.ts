import { z } from "zod";

export const categorySortSchema = z.enum(["featured", "newest", "price_asc", "price_desc", "name"]);
export type CategorySort = z.infer<typeof categorySortSchema>;
export const CATEGORY_PAGE_SIZE = 24;
export type CategoryFilters = {
  sizes: string[];
  colors: string[];
  ratings: number[];
  availability: "" | "in_stock" | "out_of_stock";
};

const price = z
  .string()
  .trim()
  .max(32, "Enter a valid price.")
  .regex(
    /^(?:\d+(?:\.\d{1,2})?)?$/,
    "Enter a non-negative price with up to two decimals.",
  )
  .refine((value) => !value || Number.isFinite(Number(value)), "Enter a valid price.");

export const categoryPriceSchema = z
  .object({ minPrice: price, maxPrice: price })
  .refine(
    ({ minPrice, maxPrice }) =>
      !minPrice || !maxPrice || Number(minPrice) <= Number(maxPrice),
    {
      message: "Minimum price cannot be greater than maximum price.",
      path: ["maxPrice"],
    },
  );

export function categoryProductsPath({
  slug,
  page,
  tag,
  sort,
  minPrice,
  maxPrice,
  filters,
}: {
  slug: string;
  page: number;
  tag?: string;
  sort: CategorySort;
  minPrice: string;
  maxPrice: string;
  filters?: CategoryFilters;
}) {
  const params = new URLSearchParams({
    category: slug,
    limit: String(CATEGORY_PAGE_SIZE),
    page: String(page),
    sort,
  });
  if (tag) params.set("categoryTag", tag);
  if (minPrice) params.set("minPrice", minPrice);
  if (maxPrice) params.set("maxPrice", maxPrice);
  filters?.sizes.forEach((value) => params.append("size", value));
  filters?.colors.forEach((value) => params.append("color", value));
  filters?.ratings.forEach((value) => params.append("rating", String(value)));
  if (filters?.availability) params.set("availability", filters.availability);
  return `/products?${params}`;
}
