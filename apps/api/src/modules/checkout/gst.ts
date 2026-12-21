import { Prisma } from "@prisma/client";
import { z } from "zod";
import { HttpError } from "../../lib/http-error.js";

export const gstSettingKey = "tax.gst";
export const gstSettingsSchema = z.object({
  rate: z.number().min(0).max(100).multipleOf(0.01),
});

export function globalGstRate(value: unknown): Prisma.Decimal {
  if (value === undefined) return new Prisma.Decimal(0);
  const parsed = gstSettingsSchema.safeParse(value);
  if (!parsed.success) {
    throw new HttpError(
      500,
      "INVALID_GST_SETTINGS",
      "The store GST settings are invalid.",
    );
  }
  return new Prisma.Decimal(parsed.data.rate);
}

export function includedGst(
  gross: Prisma.Decimal,
  categoryRates: (Prisma.Decimal | null)[],
  globalRate: Prisma.Decimal,
) {
  const rates = categoryRates.length
    ? categoryRates.map((rate) => rate ?? globalRate)
    : [globalRate];
  const rate = rates.reduce((lowest, current) =>
    current.lessThan(lowest) ? current : lowest,
  );
  return gross
    .mul(rate)
    .div(rate.add(100))
    .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}
