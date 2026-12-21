import { Prisma } from "@prisma/client";
import { z } from "zod";
import { HttpError } from "../../lib/http-error.js";

export const chargesSettingKey = "checkout.charges";
const amount = z.string().regex(/^\d{1,10}(\.\d{1,2})?$/);
export const chargesSettingsSchema = z.object({
  platformFee: amount,
  shippingFee: amount,
  codFee: amount.default("0"),
  freeShippingAbove: amount.nullable(),
  globalHsnCode: z.string().trim().max(20).nullable(),
}).strict();
export const chargesSettingsWriteSchema = chargesSettingsSchema.extend({ codFee: amount });

export type ChargesSettings = z.infer<typeof chargesSettingsSchema>;

export function chargesSettings(value: unknown): ChargesSettings {
  if (value === undefined) {
    return { platformFee: "0", shippingFee: "0", codFee: "0", freeShippingAbove: null, globalHsnCode: null };
  }
  const parsed = chargesSettingsSchema.safeParse(value);
  if (!parsed.success) {
    throw new HttpError(500, "INVALID_CHARGES_SETTINGS", "The store charge settings are invalid.");
  }
  return parsed.data;
}

export function calculateCharges(settings: ChargesSettings, discountedSubtotal: Prisma.Decimal) {
  const platformFee = new Prisma.Decimal(settings.platformFee);
  const qualifies = settings.freeShippingAbove !== null &&
    discountedSubtotal.greaterThanOrEqualTo(new Prisma.Decimal(settings.freeShippingAbove));
  const shippingFee = qualifies ? new Prisma.Decimal(0) : new Prisma.Decimal(settings.shippingFee);
  return { platformFee, shippingFee };
}
