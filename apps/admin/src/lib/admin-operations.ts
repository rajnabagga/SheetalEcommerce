import type { ProductRecord } from "@/lib/admin-data";

type CategoryRecord = { name: string; slug: string; isActive: boolean };
export type CategoryStatusFilter = "all" | "active" | "inactive";

export function moveItemById<T extends { id: string }>(categories: readonly T[], fromId: string, toId: string): T[] {
  const from = categories.findIndex((category) => category.id === fromId);
  const to = categories.findIndex((category) => category.id === toId);
  if (from < 0 || to < 0 || from === to) return [...categories];
  const result = [...categories];
  const [moved] = result.splice(from, 1);
  result.splice(to, 0, moved);
  return result;
}

export function prepareProductOrderMove(
  order: readonly { id: string; sortOrder: number | null }[],
  visibleProducts: readonly { id: string }[],
  fromId: string,
  toId: string,
) {
  if (
    visibleProducts.some((product, index) => product.id !== order[index]?.id) ||
    !visibleProducts.some((product) => product.id === fromId) ||
    !order.some((product) => product.id === toId)
  ) {
    throw new Error("The product list changed. Refresh it before reordering.");
  }
  return {
    items: moveItemById(order, fromId, toId).map((product) => product.id),
    expected: order.map(({ id, sortOrder }) => ({ id, sortOrder })),
  };
}

export function updateSelectedIds(selected: ReadonlySet<string>, ids: readonly string[], checked: boolean): Set<string> {
  const result = new Set(selected);
  for (const id of ids) {
    if (checked) result.add(id);
    else result.delete(id);
  }
  return result;
}

export function productThumbnail<T extends { isPrimary: boolean }>(images: readonly T[]): T | undefined {
  return images.find((image) => image.isPrimary) ?? images[0];
}

export function summarizeCategories(categories: readonly CategoryRecord[]) {
  const active = categories.filter((category) => category.isActive).length;
  return { total: categories.length, active, inactive: categories.length - active };
}

export function filterCategories<T extends CategoryRecord>(
  categories: readonly T[],
  { search, status }: { search: string; status: CategoryStatusFilter },
) {
  const query = search.trim().toLowerCase();
  return categories.filter((category) =>
    (!query || category.name.toLowerCase().includes(query) || category.slug.toLowerCase().includes(query)) &&
    (status === "all" || category.isActive === (status === "active")),
  );
}

export function filterProductRecords(
  products: ProductRecord[],
  { search, status, category }: { search: string; status: string; category: string },
) {
  const query = search.trim().toLowerCase();
  return products.filter((product) => {
    const matchesSearch =
      !query ||
      [product.name, product.sku, product.category, product.brand].some((value) =>
        value.toLowerCase().includes(query),
      );
    const matchesStatus = status === "All products" || product.status === status;
    const matchesCategory =
      category === "All categories" || product.category === category;
    return matchesSearch && matchesStatus && matchesCategory;
  });
}

export function validateProductPricing(
  sku: string,
  price: number,
  compareAt: number,
  products: ProductRecord[],
  currentProductId?: string,
) {
  const duplicateSku = products.some(
    (product) =>
      product.sku.toLowerCase() === sku.toLowerCase() &&
      product.id !== currentProductId,
  );
  if (duplicateSku) return "That SKU is already in use. Choose a unique SKU.";
  if (compareAt > 0 && compareAt <= price) {
    return "Compare-at price must be greater than the selling price.";
  }
  return "";
}

