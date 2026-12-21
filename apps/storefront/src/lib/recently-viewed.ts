import { z } from "zod";

export const RECENTLY_VIEWED_KEY = "sheetal:recently-viewed";
export const RECENTLY_VIEWED_LIMIT = 8;

const productIdSchema = z.string().uuid();

export function readRecentlyViewed(value: string | null): string[] {
  if (value === null) return [];
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed)) throw new Error("Invalid recently viewed history.");
  return [...new Set(parsed.filter((id): id is string => productIdSchema.safeParse(id).success))]
    .slice(0, RECENTLY_VIEWED_LIMIT + 1);
}

export function updateRecentlyViewed(history: string[], productId: string): string[] {
  return [productId, ...history.filter((id) => id !== productId)]
    .slice(0, RECENTLY_VIEWED_LIMIT + 1);
}
