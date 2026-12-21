import { HttpError } from "../../lib/http-error.js";

export const HERO_PLACEMENT = "homepage-hero";
export const MAX_HERO_BANNERS = 6;

/** Throws when adding one more banner would exceed the hero banner cap. */
export function assertHeroCapacity(currentCount: number) {
  if (currentCount >= MAX_HERO_BANNERS) {
    throw new HttpError(
      409,
      "BANNER_LIMIT_REACHED",
      `A maximum of ${MAX_HERO_BANNERS} hero banners is allowed. Delete one before adding another.`,
    );
  }
}
