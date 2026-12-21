import { z } from "zod";
import { useCartStore, type CartItem } from "@/lib/cart-store";
import { apiGet } from "@/lib/storefront-api";

type Variant = {
  id: string;
  name: string;
  attributeValues: { value: string }[];
};

class StockCheckError extends Error {}

export function findVariant<T extends Variant>(variants: T[], label?: string) {
  if (!label) return variants.length === 1 ? variants[0] : undefined;
  const normalizedLabel = label.trim().toLowerCase();
  const sizeAliases: Record<string, string> = {
    xs: "extra small", s: "small", m: "medium", l: "large", xl: "extra large",
  };
  const labelTerms = [normalizedLabel, sizeAliases[normalizedLabel]].filter(
    (value): value is string => Boolean(value),
  );
  return variants.find((variant) => {
    const values = [variant.name.toLowerCase(), ...variant.attributeValues.map((attribute) => attribute.value.toLowerCase())];
    return labelTerms.some((term) => values.some((value) => value === term || value === `size ${term}`));
  });
}

export function quantityForVariant(items: CartItem[], productId: string, variantId: string, variants: Variant[]) {
  let quantity = 0;
  for (const item of items) {
    if (item.product.id !== productId) continue;
    const resolvedId = item.variantId ?? findVariant(variants, item.variantLabel)?.id;
    if (!resolvedId) {
      throw new StockCheckError("An older bag item has an unknown option. Remove it and select the option again.");
    }
    if (resolvedId === variantId) quantity += item.quantity;
  }
  return quantity;
}

const stockSchema = z.object({
  variants: z.array(z.object({
    id: z.string(),
    name: z.string(),
    attributeValues: z.array(z.object({ value: z.string() })),
    availableQuantity: z.number().int().nonnegative(),
  })),
});

export async function checkVariantStock(productId: string, variantId: string | undefined, variantLabel: string | undefined) {
  const parsed = stockSchema.safeParse(await apiGet<unknown>(`/products/${encodeURIComponent(productId)}`));
  if (!parsed.success) throw new StockCheckError("Could not check stock. Please try again.");
  const product = parsed.data;
  const variant = variantId
    ? product.variants.find((candidate) => candidate.id === variantId)
    : findVariant(product.variants, variantLabel);
  if (!variant) throw new StockCheckError("This option is no longer available. Please choose another option.");
  const limit = Math.min(100, variant.availableQuantity);
  return { variantId: variant.id, variants: product.variants, limit };
}

export function canAddVariant(productId: string, stock: Awaited<ReturnType<typeof checkVariantStock>>, increase: number) {
  return quantityForVariant(useCartStore.getState().items, productId, stock.variantId, stock.variants) + increase <= stock.limit;
}

export function stockCheckErrorMessage(error: unknown) {
  return error instanceof StockCheckError ? error.message : "Could not check stock. Please try again.";
}

export function stockLimitMessage(limit: number) {
  return limit === 0
    ? "This option is out of stock."
    : `A maximum of ${limit} ${limit === 1 ? "item" : "items"} of this option can be added, including items already in your bag.`;
}
