import assert from "node:assert/strict";
import { test } from "node:test";
import { useCartStore, type CartItem } from "./cart-store";
import type { Product } from "./products";
import { canAddVariant, checkVariantStock, quantityForVariant, stockCheckErrorMessage, stockLimitMessage } from "./variant-stock";

const product: Product = {
  id: "dress", name: "Dress", category: "", description: "", price: 100,
  color: "", image: "", imageAlt: "", rating: 0, reviewCount: 0,
};
const variants = [
  { id: "small", name: "Small", attributeValues: [{ value: "S" }], availableQuantity: 3 },
  { id: "large", name: "Large", attributeValues: [{ value: "L" }], availableQuantity: 8 },
];

test("stock checks include the same variant already in the bag, but not other variants", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ data: { variants } });
  useCartStore.setState({ items: [
    { product, variantId: "small", quantity: 2 },
    { product, variantId: "large", quantity: 7 },
  ] });
  try {
    const stock = await checkVariantStock("dress", "small", undefined);
    assert.equal(canAddVariant("dress", stock, 1), true);
    assert.equal(canAddVariant("dress", stock, 2), false);
    useCartStore.getState().addItem(product, undefined, "small", 1);
    assert.equal(canAddVariant("dress", stock, 1), false);
    assert.match(stockLimitMessage(stock.limit), /maximum of 3 items/i);
  } finally {
    globalThis.fetch = originalFetch;
    useCartStore.setState({ items: [] });
  }
});

test("legacy bag options are counted, and unknown ones cannot bypass the limit", () => {
  const items: CartItem[] = [
    { product, variantLabel: "S", quantity: 2 },
    { product, variantId: "small", quantity: 1 },
  ];
  assert.equal(quantityForVariant(items, "dress", "small", variants), 3);
  assert.throws(
    () => quantityForVariant([{ product, variantLabel: "unknown", quantity: 1 }], "dress", "small", variants),
    /unknown option/i,
  );
});

test("unavailable variants, invalid stock data and per-variant maximum are handled", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => Response.json({ data: { variants: [{ ...variants[0], availableQuantity: 0 }] } });
    const zero = await checkVariantStock("dress", "small", undefined);
    assert.equal(canAddVariant("dress", zero, 1), false);
    assert.match(stockLimitMessage(zero.limit), /out of stock/i);
    globalThis.fetch = async () => Response.json({ data: { variants: [{ ...variants[0], availableQuantity: 250 }] } });
    assert.equal((await checkVariantStock("dress", "small", undefined)).limit, 100);
    globalThis.fetch = async () => Response.json({ data: { variants: [{ ...variants[0], availableQuantity: -1 }] } });
    await assert.rejects(() => checkVariantStock("dress", "small", undefined), /Could not check stock/);
    assert.match(stockCheckErrorMessage(new Error("network")), /Could not check stock/);
  } finally {
    globalThis.fetch = originalFetch;
    useCartStore.setState({ items: [] });
  }
});
