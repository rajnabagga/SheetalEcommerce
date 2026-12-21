import { Router } from "express";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { routeId } from "../../lib/ids.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate, requirePermission } from "../../middleware/auth.js";

export const variantsRouter = Router();

const variantInputSchema = z.object({
  sku: z.string().trim().min(1).max(100),
  barcode: z.string().trim().max(100).nullable().optional(),
  name: z.string().trim().min(1).max(180),
  priceOverride: z.number().positive().nullable().optional(),
  compareAtPriceOverride: z.number().positive().nullable().optional(),
  isActive: z.boolean().optional(),
});

variantsRouter.get(
  "/products/:productId/variants",
  asyncHandler(async (request, response) => {
    const productId = routeId(request, "productId");
    const variants = await prisma.productVariant.findMany({
      where: { productId, deletedAt: null, isActive: true },
      include: { attributeValues: true, inventory: { include: { location: true } } },
      orderBy: { name: "asc" },
    });
    response.json({ data: variants });
  }),
);

variantsRouter.post(
  "/products/:productId/variants",
  authenticate,
  requirePermission("catalog.write"),
  asyncHandler(async (request, response) => {
    const productId = routeId(request, "productId");
    const input = variantInputSchema.parse(request.body);
    const variant = await prisma.productVariant.create({
      data: {
        productId,
        ...input,
        priceOverride:
          input.priceOverride == null ? null : new Prisma.Decimal(input.priceOverride),
        compareAtPriceOverride:
          input.compareAtPriceOverride == null
            ? null
            : new Prisma.Decimal(input.compareAtPriceOverride),
      },
    });
    response.status(201).json({ data: variant });
  }),
);

variantsRouter.patch(
  "/variants/:id",
  authenticate,
  requirePermission("catalog.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const input = variantInputSchema.partial().parse(request.body);
    if (!Object.keys(input).length) {
      throw new HttpError(
        400,
        "EMPTY_UPDATE",
        "Provide at least one variant field to update.",
      );
    }
    const variant = await prisma.productVariant.update({
      where: { id, deletedAt: null },
      data: {
        ...input,
        ...(input.priceOverride === undefined
          ? {}
          : {
              priceOverride:
                input.priceOverride === null
                  ? null
                  : new Prisma.Decimal(input.priceOverride),
            }),
        ...(input.compareAtPriceOverride === undefined
          ? {}
          : {
              compareAtPriceOverride:
                input.compareAtPriceOverride === null
                  ? null
                  : new Prisma.Decimal(input.compareAtPriceOverride),
            }),
      },
    });
    response.json({ data: variant });
  }),
);

variantsRouter.delete(
  "/variants/:id",
  authenticate,
  requirePermission("catalog.write"),
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const inventory = await prisma.inventory.findMany({
      where: { variantId: id, quantityReserved: { gt: 0 } },
      select: { id: true },
    });
    if (inventory.length) {
      throw new HttpError(
        409,
        "VARIANT_RESERVED",
        "A variant with reserved stock cannot be archived.",
      );
    }
    await prisma.productVariant.update({
      where: { id, deletedAt: null },
      data: { deletedAt: new Date(), isActive: false },
    });
    response.status(204).end();
  }),
);
