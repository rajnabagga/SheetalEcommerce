import assert from "node:assert/strict";
import { test } from "node:test";
import type { CartItem } from "./cart-store";
import { calculateCartTotals } from "./cart-totals";

test("cart totals use quantities and only valid higher compare-at prices", () => {
  const product: CartItem["product"] = {
    id: "product",
    name: "Product",
    category: "",
    description: "",
    price: 99.99,
    compareAtPrice: 125.5,
    color: "",
    image: "",
    imageAlt: "",
    rating: 0,
    reviewCount: 0,
  };
  assert.deepEqual(
    calculateCartTotals([
      { product, quantity: 2 },
      { product: { ...product, price: 10.1, compareAtPrice: 9 }, quantity: 3 },
      { product: { ...product, price: 1.25, compareAtPrice: undefined }, quantity: 1 },
    ]),
    { subtotalPaise: 23153, mrpPaise: 28255, itemCount: 6 },
  );
  assert.deepEqual(calculateCartTotals([]), {
    subtotalPaise: 0,
    mrpPaise: 0,
    itemCount: 0,
  });
});
