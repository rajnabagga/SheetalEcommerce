import { Prisma } from "@prisma/client";
import { HttpError } from "../../lib/http-error.js";

export async function reserveOrderStock(
  transaction: Prisma.TransactionClient,
  orderId: string,
  orderNumber: string,
  actorUserId: string,
  lines: { variantId: string; quantity: number }[],
) {
  for (const line of lines) {
    let remaining = line.quantity;
    const stockRows = await transaction.inventory.findMany({
      where: { variantId: line.variantId, location: { isActive: true } },
      orderBy: { location: { code: "asc" } },
    });
    for (const stock of stockRows) {
      const reserved = Math.min(stock.quantityOnHand - stock.quantityReserved, remaining);
      if (reserved > 0) {
        await transaction.inventory.update({
          where: { id: stock.id },
          data: { quantityReserved: { increment: reserved } },
        });
        await transaction.inventoryTransaction.create({
          data: {
            inventoryId: stock.id,
            actorUserId,
            type: "RESERVATION",
            quantityChange: reserved,
            reason: `Reserved for ${orderNumber}`,
            referenceType: "ORDER",
            referenceId: orderId,
          },
        });
        remaining -= reserved;
      }
      if (remaining === 0) break;
    }
    if (remaining > 0) {
      throw new HttpError(409, "INSUFFICIENT_STOCK", "A product no longer has enough stock.");
    }
  }
}

// Stock still held for an order: reservations minus anything already released
// (for example by an item-level cancellation).
async function outstandingReservations(
  transaction: Prisma.TransactionClient,
  orderId: string,
) {
  const rows = await transaction.inventoryTransaction.findMany({
    where: {
      referenceType: "ORDER",
      referenceId: orderId,
      type: { in: ["RESERVATION", "RELEASE"] },
    },
    orderBy: { createdAt: "asc" },
  });
  const outstanding = new Map<string, number>();
  for (const row of rows) {
    const change = row.type === "RELEASE" ? -row.quantityChange : row.quantityChange;
    outstanding.set(row.inventoryId, (outstanding.get(row.inventoryId) ?? 0) + change);
  }
  return [...outstanding].filter(([, quantity]) => quantity > 0);
}

async function releaseStock(
  transaction: Prisma.TransactionClient,
  orderId: string,
  actorUserId: string | null,
  inventoryId: string,
  quantity: number,
  reason: string,
) {
  const stock = await transaction.inventory.findUniqueOrThrow({
    where: { id: inventoryId },
  });
  if (stock.quantityReserved < quantity) {
    throw new HttpError(
      409,
      "RESERVATION_MISMATCH",
      "Reserved stock could not be fully released.",
    );
  }
  await transaction.inventory.update({
    where: { id: stock.id },
    data: { quantityReserved: { decrement: quantity } },
  });
  await transaction.inventoryTransaction.create({
    data: {
      inventoryId: stock.id,
      actorUserId,
      type: "RELEASE",
      quantityChange: quantity,
      reason,
      referenceType: "ORDER",
      referenceId: orderId,
    },
  });
}

export async function releaseReservations(
  transaction: Prisma.TransactionClient,
  orderId: string,
  actorUserId: string | null,
) {
  for (const [inventoryId, quantity] of await outstandingReservations(
    transaction,
    orderId,
  )) {
    await releaseStock(
      transaction,
      orderId,
      actorUserId,
      inventoryId,
      quantity,
      `Released for cancelled order ${orderId}`,
    );
  }
}

export async function releaseItemReservation(
  transaction: Prisma.TransactionClient,
  orderId: string,
  variantId: string,
  quantity: number,
  actorUserId: string | null,
) {
  let remaining = quantity;
  for (const [inventoryId, held] of await outstandingReservations(
    transaction,
    orderId,
  )) {
    if (remaining === 0) break;
    const stock = await transaction.inventory.findUniqueOrThrow({
      where: { id: inventoryId },
    });
    if (stock.variantId !== variantId) continue;
    const take = Math.min(held, remaining);
    await releaseStock(
      transaction,
      orderId,
      actorUserId,
      inventoryId,
      take,
      `Released for cancelled item in order ${orderId}`,
    );
    remaining -= take;
  }
  if (remaining > 0) {
    throw new HttpError(
      409,
      "RESERVATION_MISMATCH",
      "Reserved stock could not be fully released.",
    );
  }
}

export async function fulfillReservations(
  transaction: Prisma.TransactionClient,
  orderId: string,
  actorUserId: string | null,
) {
  for (const [inventoryId, quantity] of await outstandingReservations(
    transaction,
    orderId,
  )) {
    const stock = await transaction.inventory.findUniqueOrThrow({
      where: { id: inventoryId },
    });
    if (stock.quantityReserved < quantity || stock.quantityOnHand < quantity) {
      throw new HttpError(
        409,
        "RESERVATION_MISMATCH",
        "Reserved stock could not be fulfilled.",
      );
    }
    await transaction.inventory.update({
      where: { id: stock.id },
      data: {
        quantityOnHand: { decrement: quantity },
        quantityReserved: { decrement: quantity },
      },
    });
    await transaction.inventoryTransaction.create({
      data: {
        inventoryId: stock.id,
        actorUserId,
        type: "SALE",
        quantityChange: -quantity,
        reason: `Fulfilled order ${orderId}`,
        referenceType: "ORDER",
        referenceId: orderId,
      },
    });
  }
}
