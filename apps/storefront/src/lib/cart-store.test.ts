import assert from "node:assert/strict";
import { test } from "node:test";
import { getCartItemKey, useCartStore } from "./cart-store";
import type { Product } from "./products";

test("cart keeps variant IDs distinct and adds the requested quantity", () => {
  const product: Product = {
    id: "catalog-slug",
    name: "Catalog product",
    category: "Sarees",
    description: "",
    price: 100,
    color: "",
    image: "",
    imageAlt: "",
    rating: 0,
    reviewCount: 0,
  };
  useCartStore.setState({ items: [] });
  useCartStore.getState().addItem(product, "Large", "variant-1", 2);
  useCartStore.getState().addItem(product, "Large", "variant-2");
  useCartStore.getState().addItem(product, "Large", "variant-1", 3);
  const items = useCartStore.getState().items;
  assert.deepEqual(
    items.map((item) => item.quantity),
    [5, 1],
  );
  assert.notEqual(getCartItemKey(items[0]), getCartItemKey(items[1]));
  useCartStore.getState().removeItem(getCartItemKey(items[0]));
  assert.equal(useCartStore.getState().items[0].variantId, "variant-2");
  assert.equal(
    getCartItemKey({ product, quantity: 1, variantLabel: "M" }),
    "catalog-slug:M",
  );
});
