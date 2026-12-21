import { z } from "zod";
import { promotionImageSchema } from "./homepage-promotion.js";

export const INSTAGRAM_DIARIES_PLACEMENT = "homepage-instagram-diaries";

export const diaryDestinationSchema = z.preprocess(
  (input) => {
    if (typeof input !== "string") return input;
    const value = input.trim();
    const domain =
      /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}(?::[0-9]{1,5})?(?:[/?#][^\s\\]*)?$/i;
    return domain.test(value) ? `https://${value}` : value;
  },
  z
    .string()
    .min(1)
    .max(2000)
    .refine((value) => {
      if (/^\/(?!\/)[^\s\\]*$/.test(value)) return true;
      try {
        const url = new URL(value);
        return (
          (url.protocol === "https:" || url.protocol === "http:") &&
          !url.username &&
          !url.password
        );
      } catch {
        return false;
      }
    }, "Enter a website URL such as https://example.com or a site path beginning with /."),
);

export const diaryImageSchema = promotionImageSchema.extend({
  destinationUrl: diaryDestinationSchema,
});
