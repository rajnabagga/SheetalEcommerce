import { z } from "zod";
import { promotionImageSchema } from "./homepage-promotion.js";

export const ARTICLE_KEY_PREFIX = "homepage.article.";

export const articleSchema = z.object({
  title: z.string().trim().min(1).max(180),
  body: z.string().trim().min(1).max(20_000),
  imageUrl: promotionImageSchema.shape.imageUrl,
});
