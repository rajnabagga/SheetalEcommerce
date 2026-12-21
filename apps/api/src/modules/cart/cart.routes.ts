import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { routeId } from "../../lib/ids.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../middleware/auth.js";

export const cartRouter = Router();
cartRouter.use(authenticate);

cartRouter.post(
  "/abandonment",
  asyncHandler(async (request, response) => {
    const input = z.object({
      expectedUserId: z.string().uuid(),
      revision: z.string().uuid(),
      sessionId: z.string().uuid(),
      items: z.array(z.object({
        variantId: z.string().uuid(),
        quantity: z.number().int().min(1).max(100),
      })).max(100),
    }).parse(request.body);
    if (input.expectedUserId !== request.auth!.userId || !request.auth!.roles.includes("CUSTOMER")) {
      throw new HttpError(403, "CART_ACCOUNT_CHANGED", "The signed-in customer changed.");
    }
    if (new Set(input.items.map((item) => item.variantId)).size !== input.items.length) {
      throw new HttpError(400, "DUPLICATE_CART_ITEM", "Each variant may appear only once.");
    }
    const email = request.auth!.email?.toLowerCase();
    const subscriber = email
      ? await prisma.newsletterSubscription.findUnique({
          where: { email },
          select: { status: true, requestedAt: true },
        })
      : null;
    if (subscriber?.status !== "SUBSCRIBED") {
      response.json({ data: { recorded: false } });
      return;
    }
    const items = [...input.items].sort((a, b) => a.variantId.localeCompare(b.variantId));
    await prisma.$transaction(async (transaction) => {
      await transaction.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${input.expectedUserId}, 0))::text`;
      await transaction.$executeRaw`
      INSERT INTO "abandoned_cart_snapshots"
        ("user_id", "items", "client_revision", "subscription_requested_at", "changed_at")
      SELECT ${input.expectedUserId}::uuid, ${JSON.stringify(items)}::jsonb, ${input.revision}::uuid, ${subscriber.requestedAt}, CURRENT_TIMESTAMP
      WHERE NOT EXISTS (
        SELECT 1 FROM "abandoned_cart_consumed_sessions"
        WHERE "user_id" = ${input.expectedUserId}::uuid AND "session_id" = ${input.sessionId}::uuid
      )
      ON CONFLICT ("user_id") DO UPDATE SET
        "items" = EXCLUDED."items",
        "revision" = "abandoned_cart_snapshots"."revision" + 1,
        "client_revision" = EXCLUDED."client_revision",
        "subscription_requested_at" = EXCLUDED."subscription_requested_at",
        "changed_at" = CURRENT_TIMESTAMP
      WHERE ("abandoned_cart_snapshots"."client_revision" <> EXCLUDED."client_revision"
        OR "abandoned_cart_snapshots"."subscription_requested_at" IS DISTINCT FROM EXCLUDED."subscription_requested_at")
        AND "abandoned_cart_snapshots"."consumed_revision" IS DISTINCT FROM EXCLUDED."client_revision"
    `;
    });
    response.json({ data: { recorded: true } });
  }),
);

async function getActiveCart(userId: string) {
  const existing = await prisma.cart.findFirst({
    where: { userId, status: "ACTIVE" },
    include: { items: { include: { variant: { include: { product: true } } } } },
  });
  if (existing) return existing;
  return prisma.cart.create({
    data: { userId },
    include: { items: { include: { variant: { include: { product: true } } } } },
  });
}

cartRouter.get(
  "/",
  asyncHandler(async (request, response) => {
    const cart = await getActiveCart(request.auth!.userId);
    response.json({ data: cart });
  }),
);

cartRouter.post(
  "/items",
  asyncHandler(async (request, response) => {
    const input = z
      .object({
        variantId: z.string().uuid(),
        quantity: z.number().int().min(1).max(100),
      })
      .parse(request.body);
    const [cart, variant, stock] = await Promise.all([
      getActiveCart(request.auth!.userId),
      prisma.productVariant.findFirst({
        where: {
          id: input.variantId,
          isActive: true,
          deletedAt: null,
          product: { status: "ACTIVE", deletedAt: null },
        },
        select: { id: true },
      }),
      prisma.inventory.aggregate({
        where: { variantId: input.variantId, location: { isActive: true } },
        _sum: { quantityOnHand: true, quantityReserved: true },
      }),
    ]);
    if (!variant) {
      throw new HttpError(
        404,
        "VARIANT_NOT_FOUND",
        "An active product variant is required.",
      );
    }
    const available = Math.max(0, Math.min(100,
      (stock._sum.quantityOnHand ?? 0) - (stock._sum.quantityReserved ?? 0),
    ));
    const existingQuantity =
      cart.items.find((item) => item.variantId === input.variantId)?.quantity ?? 0;
    if (existingQuantity + input.quantity > available) {
      throw new HttpError(
        409,
        "INSUFFICIENT_STOCK",
        `A maximum of ${available} units of this variant can be added.`,
      );
    }
    const item = await prisma.cartItem.upsert({
      where: { cartId_variantId: { cartId: cart.id, variantId: input.variantId } },
      update: { quantity: { increment: input.quantity } },
      create: { cartId: cart.id, variantId: input.variantId, quantity: input.quantity },
      include: { variant: { include: { product: true } } },
    });
    response.status(201).json({ data: item });
  }),
);

cartRouter.patch(
  "/items/:id",
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const input = z
      .object({ quantity: z.number().int().min(1).max(100) })
      .parse(request.body);
    const cart = await prisma.cart.findFirst({
      where: { userId: request.auth!.userId, status: "ACTIVE" },
      select: { id: true },
    });
    const item = await prisma.cartItem.findFirst({
      where: { id, cartId: cart?.id },
      include: { variant: true },
    });
    if (!item) {
      throw new HttpError(404, "CART_ITEM_NOT_FOUND", "Cart item was not found.");
    }
    const stock = await prisma.inventory.aggregate({
      where: { variantId: item.variantId, location: { isActive: true } },
      _sum: { quantityOnHand: true, quantityReserved: true },
    });
    const available = Math.max(0, Math.min(100,
      (stock._sum.quantityOnHand ?? 0) - (stock._sum.quantityReserved ?? 0),
    ));
    if (input.quantity > available) {
      throw new HttpError(
        409,
        "INSUFFICIENT_STOCK",
        `A maximum of ${available} units of this variant can be added.`,
      );
    }
    const updated = await prisma.cartItem.update({
      where: { id },
      data: { quantity: input.quantity },
      include: { variant: { include: { product: true } } },
    });
    response.json({ data: updated });
  }),
);

cartRouter.delete(
  "/items/:id",
  asyncHandler(async (request, response) => {
    const id = routeId(request);
    const cart = await prisma.cart.findFirst({
      where: { userId: request.auth!.userId, status: "ACTIVE" },
      select: { id: true },
    });
    const result = await prisma.cartItem.deleteMany({
      where: { id, cartId: cart?.id },
    });
    if (result.count === 0) {
      throw new HttpError(404, "CART_ITEM_NOT_FOUND", "Cart item was not found.");
    }
    response.status(204).end();
  }),
);

cartRouter.delete(
  "/",
  asyncHandler(async (request, response) => {
    await prisma.cartItem.deleteMany({
      where: { cart: { userId: request.auth!.userId, status: "ACTIVE" } },
    });
    response.status(204).end();
  }),
);
