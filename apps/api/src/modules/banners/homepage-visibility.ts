import { z } from "zod";

export const HOMEPAGE_VISIBILITY_PREFIX = "homepage.visibility.";

export const homepageVisibilitySchema = z.object({
  heroBanner: z.boolean(),
  aboutSbs: z.boolean(),
  hiddenBeauty: z.boolean(),
  trending: z.boolean(),
  newArrivals: z.boolean(),
  collections: z.boolean(),
  collectionPromotion: z.boolean(),
  instagramDiaries: z.boolean(),
  testimonials: z.boolean(),
  articles: z.boolean(),
}).strict();

export const homepageSectionKeySchema = homepageVisibilitySchema.keyof();
export const homepageVisibilityUpdateSchema = z.object({ enabled: z.boolean() }).strict();
