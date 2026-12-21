import assert from "node:assert/strict";
import test from "node:test";
import { inferRedirectType, redirectPath } from "./banner-redirect";

test("banner redirects restore selectable destinations without altering custom URLs", () => {
  assert.equal(inferRedirectType(null), "custom");
  assert.equal(inferRedirectType("/"), "home");
  assert.equal(inferRedirectType("/category/summer-wear"), "category");
  assert.equal(inferRedirectType("/products/kurta-1"), "product");
  assert.equal(inferRedirectType("/pages/returns"), "page");
  assert.equal(inferRedirectType("/about"), "page");
  assert.equal(inferRedirectType("/products/kurta-1?color=red"), "custom");
  assert.equal(inferRedirectType("https://example.com/products/kurta-1"), "custom");
  assert.equal(inferRedirectType("/summer-wear", ["summer-wear"]), "category");
  assert.equal(inferRedirectType("/custom-link", ["summer-wear"]), "custom");
  assert.equal(inferRedirectType("/about", ["about"]), "page");
  assert.equal(redirectPath("category", "summer-wear"), "/summer-wear");
  assert.equal(redirectPath("category", "cart"), "/category/cart");
  assert.equal(redirectPath("product", "kurta-1"), "/products/kurta-1");
  assert.equal(redirectPath("page", "returns"), "/pages/returns");
});
