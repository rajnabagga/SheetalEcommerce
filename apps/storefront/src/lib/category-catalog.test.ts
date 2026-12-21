import assert from "node:assert/strict";
import { test } from "node:test";
import { categoryPriceSchema, categoryProductsPath, categorySortSchema } from "./category-catalog";

test("featured category sorting is a valid product request", () => {
  assert.equal(categorySortSchema.parse("featured"), "featured");
  const path = categoryProductsPath({ slug: "tops", page: 1, sort: "featured", minPrice: "", maxPrice: "" });
  assert.equal(new URL(path, "https://example.test").searchParams.get("sort"), "featured");
});

test("category product requests preserve filters and sort on later pages", () => {
  const path = categoryProductsPath({
    slug: "bridal & festive",
    page: 2,
    tag: "11111111-1111-4111-8111-111111111111",
    sort: "price_asc",
    minPrice: "100.25",
    maxPrice: "900",
    filters: {
      sizes: ["S", "M"],
      colors: ["Red & Gold"],
      ratings: [4, 5],
      availability: "in_stock",
    },
  });
  const url = new URL(path, "https://example.test");
  assert.equal(url.pathname, "/products");
  assert.equal(url.searchParams.get("category"), "bridal & festive");
  assert.equal(url.searchParams.get("page"), "2");
  assert.equal(
    url.searchParams.get("categoryTag"),
    "11111111-1111-4111-8111-111111111111",
  );
  assert.equal(url.searchParams.get("sort"), "price_asc");
  assert.equal(url.searchParams.get("minPrice"), "100.25");
  assert.equal(url.searchParams.get("maxPrice"), "900");
  assert.deepEqual(url.searchParams.getAll("size"), ["S", "M"]);
  assert.deepEqual(url.searchParams.getAll("color"), ["Red & Gold"]);
  assert.deepEqual(url.searchParams.getAll("rating"), ["4", "5"]);
  assert.equal(url.searchParams.get("availability"), "in_stock");
});

test("price filters allow empty bounds and reject invalid or reversed ranges", () => {
  assert.deepEqual(categoryPriceSchema.parse({ minPrice: " 0 ", maxPrice: "" }), {
    minPrice: "0",
    maxPrice: "",
  });
  for (const range of [
    { minPrice: "30", maxPrice: "20" },
    { minPrice: "-1", maxPrice: "" },
    { minPrice: "1.999", maxPrice: "" },
    { minPrice: "", maxPrice: "abc" },
  ]) {
    assert.equal(categoryPriceSchema.safeParse(range).success, false);
  }
});
