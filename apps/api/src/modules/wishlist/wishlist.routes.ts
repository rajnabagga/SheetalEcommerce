import { Router } from "express";
import { z } from "zod";
import { asyncHandler } from "../../lib/async-handler.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../middleware/auth.js";

export const wishlistRouter = Router();
wishlistRouter.use(authenticate);

async function activeWishlist(userId: string) {
  const wishlist = await prisma.wishlist.findFirst({
    where: { userId, deletedAt: null },
  });
  return wishlist ?? prisma.wishlist.create({ data: { userId } });
}

wishlistRouter.get(
  "/",
  asyncHandler(async (request, response) => {
    const wishlist = await activeWishlist(request.auth!.userId);
    const data = await prisma.wishlist.findUniqueOrThrow({
      where: { id: wishlist.id },
      include: {
        items: {
          include: {
            product: {
              include: {
                images: { orderBy: { sortOrder: "asc" }, take: 1 },
                brand: true,
              },
            },
          },
          orderBy: { createdAt: "desc" },
        },
      },
    });
    response.json({ data });
  }),
);

wishlistRouter.post(
  "/items",
  asyncHandler(async (request, response) => {
    const { productId } = z
      .object({ productId: z.string().uuid() })
      .parse(request.body);
    const [wishlist, product] = await Promise.all([
      activeWishlist(request.auth!.userId),
      prisma.product.findFirst({
        where: { id: productId, status: "ACTIVE", deletedAt: null },
        select: { id: true },
      }),
    ]);
    if (!product) {
      throw new HttpError(404, "PRODUCT_NOT_FOUND", "An active product is required.");
    }
    const item = await prisma.wishlistItem.upsert({
      where: { wishlistId_productId: { wishlistId: wishlist.id, productId } },
      update: {},
      create: { wishlistId: wishlist.id, productId },
      include: { product: true },
    });
    response.status(201).json({ data: item });
  }),
);

wishlistRouter.delete(
  "/items/:productId",
  asyncHandler(async (request, response) => {
    const productId = z.string().uuid().parse(request.params.productId);
    const wishlist = await prisma.wishlist.findFirst({
      where: { userId: request.auth!.userId, deletedAt: null },
      select: { id: true },
    });
    const deleted = await prisma.wishlistItem.deleteMany({
      where: { wishlistId: wishlist?.id, productId },
    });
    if (deleted.count === 0) {
      throw new HttpError(
        404,
        "WISHLIST_ITEM_NOT_FOUND",
        "Wishlist item was not found.",
      );
    }
    response.status(204).end();
  }),
);
