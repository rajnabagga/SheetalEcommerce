import { z } from "zod";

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

export type HomepageVisibility = z.infer<typeof homepageVisibilitySchema>;
