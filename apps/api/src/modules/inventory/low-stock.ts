import { Prisma } from "@prisma/client";
import { z } from "zod";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";

export const lowStockSettingKey = "inventory.low_stock";
export const lowStockThresholdSchema = z.number().int().min(0).max(2_147_483_647);
export const lowStockSettingsSchema = z.object({
  threshold: lowStockThresholdSchema,
}).strict();

export function globalLowStockThreshold(value: unknown): number {
  if (value === undefined) return 10;
  const parsed = lowStockSettingsSchema.safeParse(value);
  if (!parsed.success) {
    throw new HttpError(500, "INVALID_LOW_STOCK_SETTINGS", "The low-stock settings are invalid.");
  }
  return parsed.data.threshold;
}

export async function getGlobalLowStockThreshold(): Promise<number> {
  const setting = await prisma.storeSetting.findUnique({
    where: { key: lowStockSettingKey },
    select: { value: true },
  });
  return globalLowStockThreshold(setting?.value);
}

export function lowStockInventoryPredicate(threshold: number) {
  return Prisma.sql`i.quantity_on_hand::bigint - i.quantity_reserved::bigint <= COALESCE(v.low_stock_threshold, p.low_stock_threshold, ${threshold})`;
}

export async function countLowStockInventory(): Promise<number> {
  const threshold = await getGlobalLowStockThreshold();
  const [result] = await prisma.$queryRaw<{ count: bigint }[]>`
    SELECT COUNT(*)::bigint AS count
    FROM inventory i
    JOIN product_variants v ON v.id = i.variant_id
    JOIN products p ON p.id = v.product_id
    WHERE ${lowStockInventoryPredicate(threshold)}
  `;
  return Number(result.count);
}
