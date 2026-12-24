import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { isReservedCategorySlug } from "@sheetal/shared";
import { categoryHref, categoryTagHref, visibleCategoryCount } from "./category-navigation";

test("category links use root paths except for reserved storefront pages", () => {
  assert.equal(categoryHref("summer-wear"), "/summer-wear");
  assert.equal(categoryTagHref("summer-wear", "tag 1"), "/summer-wear?tag=tag%201");
  assert.equal(categoryHref("cart"), "/category/cart");
  assert.equal(categoryTagHref("checkout", "tag 1"), "/category/checkout?tag=tag%201");
  assert.equal(categoryHref("privacy-policy"), "/category/privacy-policy");
  assert.equal(categoryHref("data-deletion"), "/category/data-deletion");
});

test("all static storefront route and public directory names are reserved", () => {
  for (const directory of ["../app", "../../public"]) {
    const root = fileURLToPath(new URL(directory, import.meta.url));
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (entry.isDirectory() && !entry.name.startsWith("[")) {
        assert.equal(isReservedCategorySlug(entry.name), true, `${entry.name} must be reserved`);
      }
    }
  }
});

test("More uses space only when categories do not all fit", () => {
  assert.equal(visibleCategoryCount([], 0, 40), 0);
  assert.equal(visibleCategoryCount([100, 100, 100], 300, 50), 3);
  assert.equal(visibleCategoryCount([100, 100, 100], 299, 50), 2);
  assert.equal(visibleCategoryCount([100, 100, 100], 249, 50), 1);
  assert.equal(visibleCategoryCount([100], 50, 50), 0);
  assert.equal(visibleCategoryCount([45.2, 45.2], 90.4, 20), 2);
  assert.equal(visibleCategoryCount([45.2, 45.2], 90.3, 20), 1);
});
