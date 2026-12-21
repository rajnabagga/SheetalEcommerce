import { z } from "zod";
import { promotionImageSchema } from "./homepage-promotion.js";

export const TESTIMONIAL_KEY_PREFIX = "homepage.testimonial.";

export const testimonialSchema = z.object({
  name: z.string().trim().min(1).max(160),
  quote: z.string().trim().min(1).max(1000),
  imageUrl: promotionImageSchema.shape.imageUrl.nullable(),
});
