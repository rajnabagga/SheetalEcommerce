import sharp from "sharp";
import { z } from "zod";
import { HttpError } from "../../lib/http-error.js";
import { promotionImageSchema } from "./homepage-promotion.js";

const webImageUrl = z
  .string()
  .max(2000)
  .refine((value) => {
    try {
      const url = new URL(value);
      return (
        (url.protocol === "http:" || url.protocol === "https:") &&
        !url.username &&
        !url.password
      );
    } catch {
      return false;
    }
  }, "Enter a valid HTTP or HTTPS image URL.");

export const bannerImageSchema = z.union([
  webImageUrl,
  promotionImageSchema.shape.imageUrl,
]);

export async function validateHeroUpload(
  value: string,
  label: string,
) {
  if (!value.startsWith("data:")) return;
  const bytes = Buffer.from(value.slice("data:image/jpeg;base64,".length), "base64");
  let metadata: { format?: string; width?: number; height?: number };
  try {
    const image = sharp(bytes, { failOn: "error", limitInputPixels: 1_440_000 });
    metadata = await image.metadata();
    await image.stats();
  } catch {
    throw new HttpError(
      400,
      "INVALID_BANNER_IMAGE",
      `${label} must be a valid JPEG image.`,
    );
  }
  if (
    metadata.format !== "jpeg" ||
    !metadata.width ||
    !metadata.height
  ) {
    throw new HttpError(
      400,
      "INVALID_BANNER_IMAGE",
      `${label} must be a valid JPEG image.`,
    );
  }
}

export function assertBannerDates(
  startsAt: Date | null | undefined,
  endsAt: Date | null | undefined,
) {
  if (startsAt && endsAt && startsAt > endsAt) {
    throw new HttpError(
      400,
      "INVALID_BANNER_DATES",
      "Expiration must be on or after the start date.",
    );
  }
}
