import { prisma } from "../../lib/prisma.js";

type ItemLike = {
  productId: string | null;
  variantId: string | null;
  attributesSnapshot: unknown;
};

function colorOf(snapshot: unknown) {
  if (!Array.isArray(snapshot)) return null;
  for (const entry of snapshot) {
    if (
      entry &&
      typeof entry === "object" &&
      "value" in entry &&
      typeof entry.value === "string" &&
      ["key", "name"].some(
        (field) =>
          field in entry &&
          typeof (entry as Record<string, unknown>)[field] === "string" &&
          /colou?r/i.test((entry as Record<string, string>)[field]),
      )
    ) {
      return entry.value.toLowerCase();
    }
  }
  return null;
}

async function loadImages(productIds: string[]) {
  if (productIds.length === 0) return [];
  return prisma.productImage.findMany({
    where: { productId: { in: productIds } },
    orderBy: [{ isPrimary: "desc" }, { sortOrder: "asc" }],
    select: { productId: true, variantId: true, color: true, url: true },
  });
}

async function loadProducts(productIds: string[]) {
  if (productIds.length === 0) return [];
  return prisma.product.findMany({
    where: { id: { in: productIds } },
    select: { id: true, slug: true },
  });
}
// Adds a display image and product slug to each order item for storefront lists.
export async function attachItemPresentation<
  O extends { items: I[] },
  I extends ItemLike,
>(orders: O[]) {
  const productIds = [
    ...new Set(
      orders.flatMap((order) =>
        order.items.flatMap((item) => (item.productId ? [item.productId] : [])),
      ),
    ),
  ];
  const [images, products] = await Promise.all([
    loadImages(productIds),
    loadProducts(productIds),
  ]);
  const slugs = new Map(products.map((product) => [product.id, product.slug]));
  return orders.map((order) => ({
    ...order,
    items: order.items.map((item) => {
      const candidates = images.filter((image) => image.productId === item.productId);
      const color = colorOf(item.attributesSnapshot);
      const image =
        candidates.find(
          (candidate) => item.variantId && candidate.variantId === item.variantId,
        ) ??
        candidates.find(
          (candidate) => color && candidate.color?.toLowerCase() === color,
        ) ??
        candidates[0];
      return {
        ...item,
        imageUrl: image?.url ?? null,
        productSlug: item.productId ? (slugs.get(item.productId) ?? null) : null,
      };
    }),
  }));
}
