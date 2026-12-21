import { z } from "zod";

export const promotionTextSchema = z.object({
  eyebrow: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(180),
  description: z.string().trim().min(1).max(500),
  buttonLabel: z.string().trim().min(1).max(60),
  buttonHref: z
    .string()
    .trim()
    .max(500)
    .regex(/^\/(?!\/)[^\s\\]*$/),
});

export const defaultPromotionText = {
  eyebrow: "Exclusive Deal · Few Days Left",
  title: "Timeless Women's Collection",
  description:
    "Beautifully crafted pieces blending comfort, elegance, and effortless everyday style.",
  buttonLabel: "View more",
  buttonHref: "/products",
};

export const PROMOTION_SETTING_KEY = "homepage.collection-promotion";
export const promotionPlacements = {
  left: "homepage-promotion-left",
  right: "homepage-promotion-right",
} as const;

export const promotionImageSchema = z.object({
  name: z.string().trim().min(1).max(160),
  imageUrl: z
    .string()
    .max(600_000)
    .refine((value) => {
      if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) return false;
      const bytes = Buffer.from(
        value.slice("data:image/jpeg;base64,".length),
        "base64",
      );
      return (
        bytes.length >= 4 &&
        bytes[0] === 0xff &&
        bytes[1] === 0xd8 &&
        bytes[bytes.length - 2] === 0xff &&
        bytes[bytes.length - 1] === 0xd9
      );
    }, "Upload a valid JPEG image under 450 KB."),
});
