import { Router } from "express";
import { InventoryTransactionType, Prisma } from "@prisma/client";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { routeId } from "../../lib/ids.js";
import { HttpError } from "../../lib/http-error.js";
import { parsePagination } from "../../lib/pagination.js";
import { sendPage } from "../../lib/pagination-response.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";
import { getGlobalLowStockThreshold, lowStockInventoryPredicate } from "./low-stock.js";

export const inventoryRouter = Router();

inventoryRouter.get(
  "/locations",
  authenticate,
  requirePermission("inventory.read"),
  asyncHandler(async (_request, response) => {
    const locations = await prisma.inventoryLocation.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
    });
    response.json({ data: locations });
  }),
);

inventoryRouter.post(
  "/locations",
  authenticate,
  requirePermission("inventory.write"),
  asyncHandler(async (request, response) => {
    const input = z
      .object({
        code: z
          .string()
          .trim()
          .min(1)
          .max(60)
          .regex(/^[A-Z0-9_-]+$/),
        name: z.string().trim().min(1).max(160),
      })
      .parse(request.body);
    const location = await prisma.inventoryLocation.create({ data: input });
    response.status(201).json({ data: location });
  }),
);

inventoryRouter.get(
  "/",
  authenticate,
  requirePermission("inventory.read"),
  asyncHandler(async (request, response) => {
    const pagination = parsePagination(request.query);
    const query = z
      .object({
        locationId: z.string().uuid().optional(),
        variantId: z.string().uuid().optional(),
        lowStock: z.enum(["true", "false"]).optional(),
      })
      .parse(request.query);
    const globalThreshold = await getGlobalLowStockThreshold();
    const where: Prisma.InventoryWhereInput = {
      ...(query.locationId ? { locationId: query.locationId } : {}),
      ...(query.variantId ? { variantId: query.variantId } : {}),
    };
    const include = {
      location: true,
      variant: {
        include: { product: { select: { id: true, name: true, slug: true, lowStockThreshold: true } } },
      },
    } satisfies Prisma.InventoryInclude;
    let data;
    let total;
    if (query.lowStock === "true") {
      const filter = Prisma.sql`
        ${lowStockInventoryPredicate(globalThreshold)}
        ${query.locationId ? Prisma.sql`AND i.location_id = ${query.locationId}::uuid` : Prisma.empty}
        ${query.variantId ? Prisma.sql`AND i.variant_id = ${query.variantId}::uuid` : Prisma.empty}
      `;
      const result = await prisma.$transaction(async (transaction) => {
        const [ids, counts] = await Promise.all([
          transaction.$queryRaw<{ id: string }[]>`
            SELECT i.id FROM inventory i
            JOIN product_variants v ON v.id = i.variant_id
            JOIN products p ON p.id = v.product_id
            WHERE ${filter}
            ORDER BY i.quantity_on_hand ASC, i.updated_at DESC, i.id ASC
            LIMIT ${pagination.limit} OFFSET ${pagination.skip}
          `,
          transaction.$queryRaw<{ count: bigint }[]>`
            SELECT COUNT(*)::bigint AS count FROM inventory i
            JOIN product_variants v ON v.id = i.variant_id
            JOIN products p ON p.id = v.product_id
            WHERE ${filter}
          `,
        ]);
        const rows = await transaction.inventory.findMany({
          where: { id: { in: ids.map(({ id }) => id) } },
          orderBy: [{ quantityOnHand: "asc" }, { updatedAt: "desc" }, { id: "asc" }],
          include,
        });
        return { rows, total: Number(counts[0].count) };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
      total = result.total;
      data = result.rows;
    } else {
      [data, total] = await prisma.$transaction([
        prisma.inventory.findMany({
          where,
          skip: pagination.skip,
          take: pagination.limit,
          orderBy: [{ quantityOnHand: "asc" }, { updatedAt: "desc" }],
          include,
        }),
        prisma.inventory.count({ where }),
      ]);
    }
    sendPage(response, data.map((row) => ({
      ...row,
      effectiveLowStockThreshold: row.variant.lowStockThreshold ?? row.variant.product.lowStockThreshold ?? globalThreshold,
    })), total, pagination);
  }),
);

inventoryRouter.get(
  "/transactions",
  authenticate,
  requirePermission("inventory.read"),
  asyncHandler(async (request, response) => {
    const pagination = parsePagination(request.query);
    const query = z
      .object({
        inventoryId: z.string().uuid().optional(),
        type: z.nativeEnum(InventoryTransactionType).optional(),
      })
      .parse(request.query);
    const where = {
      ...(query.inventoryId ? { inventoryId: query.inventoryId } : {}),
      ...(query.type ? { type: query.type } : {}),
    };
    const [data, total] = await prisma.$transaction([
      prisma.inventoryTransaction.findMany({
        where,
        skip: pagination.skip,
        take: pagination.limit,
        orderBy: { createdAt: "desc" },
        include: {
          inventory: { include: { variant: true, location: true } },
          actor: true,
        },
      }),
      prisma.inventoryTransaction.count({ where }),
    ]);
    sendPage(response, data, total, pagination);
  }),
);

inventoryRouter.post(
  "/adjustments",
  authenticate,
  requirePermission("inventory.write"),
  asyncHandler(async (request, response) => {
    const input = z
      .object({
        variantId: z.string().uuid(),
        locationId: z.string().uuid(),
        type: z.enum([
          InventoryTransactionType.RESTOCK,
          InventoryTransactionType.ADJUSTMENT,
          InventoryTransactionType.RETURN,
          InventoryTransactionType.DAMAGED,
        ]),
        quantityChange: z
          .number()
          .int()
          .refine((value) => value !== 0),
        reason: z.string().trim().min(1).max(500),
      })
      .parse(request.body);
    if (input.type === InventoryTransactionType.RESTOCK && input.quantityChange < 1) {
      throw new HttpError(
        400,
        "INVALID_ADJUSTMENT",
        "Restock quantity must be positive.",
      );
    }
    if (input.type === InventoryTransactionType.DAMAGED && input.quantityChange > 0) {
      throw new HttpError(
        400,
        "INVALID_ADJUSTMENT",
        "Damaged stock quantity must be negative.",
      );
    }

    const transactionResult = await prisma.$transaction(
      async (transaction) => {
        const inventory = await transaction.inventory.findUnique({
          where: {
            variantId_locationId: {
              variantId: input.variantId,
              locationId: input.locationId,
            },
          },
        });
        if (!inventory) {
          throw new HttpError(
            404,
            "INVENTORY_NOT_FOUND",
            "Inventory record was not found.",
          );
        }
        const nextOnHand = inventory.quantityOnHand + input.quantityChange;
        if (nextOnHand < inventory.quantityReserved) {
          throw new HttpError(
            409,
            "INSUFFICIENT_STOCK",
            "On-hand stock cannot be reduced below the reserved quantity.",
          );
        }
        const updated = await transaction.inventory.update({
          where: { id: inventory.id },
          data: { quantityOnHand: { increment: input.quantityChange } },
        });
        const event = await transaction.inventoryTransaction.create({
          data: {
            inventoryId: inventory.id,
            actorUserId: request.auth!.userId,
            type: input.type,
            quantityChange: input.quantityChange,
            reason: input.reason,
          },
        });
        return { inventory: updated, transaction: event };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    response.status(201).json({ data: transactionResult });
  }),
);

inventoryRouter.get(
  "/:id",
  authenticate,
  requirePermission("inventory.read"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const inventory = await prisma.inventory.findUniqueOrThrow({
      where: { id },
      include: {
        location: true,
        variant: { include: { product: true } },
        transactions: { orderBy: { createdAt: "desc" }, take: 25 },
      },
    });
    response.json({ data: inventory });
  }),
);
