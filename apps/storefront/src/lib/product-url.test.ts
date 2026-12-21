import assert from "node:assert/strict";
import { test } from "node:test";
import {
  productNameUrlBase,
  productUrlSlug,
  storefrontProductPath,
} from "@sheetal/shared";

test("product names produce stable URL slugs with unique collision suffixes", () => {
  const id = "00000000-0000-4000-8000-000000000001";
  const base = productNameUrlBase("  Silk & Linen Dress  ");
  assert.equal(base, "silk-linen-dress");
  assert.equal(productUrlSlug(base, id, false), "silk-linen-dress");
  assert.equal(productUrlSlug(base, id, true), `silk-linen-dress--${id}`);
  assert.equal(productUrlSlug(productNameUrlBase("!!!"), id, false), `product--${id}`);
  assert.equal(productNameUrlBase("a".repeat(240)).length, 200);
});

test("product links choose one active category and preserve uncategorized products", () => {
  const product = {
    slug: "sku-123",
    urlSlug: "silk-dress",
    categories: [
      { category: { slug: "zari", isActive: true, deletedAt: null } },
      { category: { slug: "dress", isActive: true, deletedAt: null } },
      { category: { slug: "accessories", isActive: false, deletedAt: null } },
      { category: { slug: "cart", isActive: true, deletedAt: null } },
      { category: { slug: "bags", isActive: true, deletedAt: "2026-01-01" } },
    ],
  };
  assert.equal(storefrontProductPath(product), "/dress/silk-dress");
  assert.equal(storefrontProductPath({ ...product, categories: [] }), "/products/sku-123");
  assert.equal(
    storefrontProductPath({ ...product, categories: [product.categories[3]] }),
    "/products/sku-123",
  );
});
