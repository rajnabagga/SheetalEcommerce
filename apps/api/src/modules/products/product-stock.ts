import { InventoryTransactionType, Prisma } from "@prisma/client";
import { z } from "zod";
import { HttpError } from "../../lib/http-error.js";

export const stockChangesSchema = z
  .array(
    z.object({
      sku: z.string().trim().min(1).max(100),
      locationId: z.string().uuid(),
      available: z.number().int().min(0).max(2_147_483_647),
      expectedAvailable: z.number().int().min(0).max(2_147_483_647),
    }),
  )
  .max(500)
  .superRefine((changes, context) => {
    const keys = new Set<string>();
    changes.forEach((change, index) => {
      const key = `${change.sku}\0${change.locationId}`;
      if (keys.has(key))
        context.addIssue({
          code: "custom",
          path: [index],
          message: "Duplicate variant and location.",
        });
      keys.add(key);
    });
  });

export async function saveProductStock(
  transaction: Prisma.TransactionClient,
  productId: string,
  actorUserId: string,
  changes: z.infer<typeof stockChangesSchema>,
) {
  for (const change of changes) {
    const [variant, location] = await Promise.all([
      transaction.productVariant.findFirst({
        where: { productId, sku: change.sku, deletedAt: null, isActive: true },
        select: { id: true },
      }),
      transaction.inventoryLocation.findFirst({
        where: { id: change.locationId, isActive: true },
        select: { id: true },
      }),
    ]);
    if (!variant || !location) {
      throw new HttpError(
        400,
        "INVALID_STOCK",
        "Choose an active product variant and location.",
      );
    }
    const existing = await transaction.inventory.findUnique({
      where: {
        variantId_locationId: { variantId: variant.id, locationId: location.id },
      },
    });
    const reserved = existing?.quantityReserved ?? 0;
    const available = (existing?.quantityOnHand ?? 0) - reserved;
    if (available !== change.expectedAvailable) {
      throw new HttpError(
        409,
        "STOCK_CHANGED",
        "Stock changed since this form was opened. Refresh the page and try again.",
      );
    }
    if (change.available + reserved > 2_147_483_647) {
      throw new HttpError(400, "INVALID_STOCK", "Stock exceeds the maximum quantity.");
    }
    const difference = change.available - available;
    if (difference === 0) continue;
    const inventory = existing
      ? await transaction.inventory.update({
          where: { id: existing.id },
          data: { quantityOnHand: { increment: difference } },
        })
      : await transaction.inventory.create({
          data: {
            variantId: variant.id,
            locationId: location.id,
            quantityOnHand: change.available,
          },
        });
    await transaction.inventoryTransaction.create({
      data: {
        inventoryId: inventory.id,
        actorUserId,
        type: InventoryTransactionType.ADJUSTMENT,
        quantityChange: difference,
        reason: "Updated from product editor",
      },
    });
  }
}
