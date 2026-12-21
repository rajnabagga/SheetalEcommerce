import assert from "node:assert/strict";
import { test } from "node:test";
import { filterCategories, moveItemById, prepareProductOrderMove, productThumbnail, summarizeCategories, updateSelectedIds } from "./admin-operations";

test("category totals include both parents and subcategories regardless of filters", () => {
  const categories = [
    { name: "Clothing", slug: "clothing", isActive: true, parentId: null },
    { name: "Cotton Pants", slug: "cotton-pants", isActive: false, parentId: "parent" },
    { name: "Silk", slug: "silk", isActive: true, parentId: "parent" },
  ];
  assert.deepEqual(summarizeCategories(categories), { total: 3, active: 2, inactive: 1 });
  assert.deepEqual(filterCategories(categories, { search: "  COTTON ", status: "inactive" }), [categories[1]]);
  assert.deepEqual(filterCategories(categories, { search: "cotton-pants", status: "active" }), []);
  assert.deepEqual(filterCategories(categories, { search: "", status: "active" }), [categories[0], categories[2]]);
  assert.deepEqual(filterCategories(categories, { search: " ", status: "all" }), categories);
  assert.deepEqual(summarizeCategories([]), { total: 0, active: 0, inactive: 0 });
});

test("category moves preserve all other records in either direction", () => {
  const categories = [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }];
  assert.deepEqual(moveItemById(categories, "a", "c").map((item) => item.id), ["b", "c", "a", "d"]);
  assert.deepEqual(moveItemById(categories, "d", "b").map((item) => item.id), ["a", "d", "b", "c"]);
  assert.deepEqual(moveItemById(categories, "missing", "b"), categories);
  assert.deepEqual(moveItemById(categories, "a", "a"), categories);
  assert.deepEqual(categories.map((item) => item.id), ["a", "b", "c", "d"]);
});

test("product table moves retain the complete catalog and detect stale lists", () => {
  const order = Array.from({ length: 502 }, (_, index) => ({ id: String(index), sortOrder: index }));
  const visible = order.slice(0, 500);
  const moved = prepareProductOrderMove(order, visible, "1", "5");
  assert.deepEqual(moved.items.slice(0, 7), ["0", "2", "3", "4", "5", "1", "6"]);
  assert.deepEqual(moved.items.slice(500), ["500", "501"]);
  assert.deepEqual(moved.expected, order);
  assert.deepEqual(prepareProductOrderMove(order, visible, "5", "1").items.slice(0, 7), ["0", "5", "1", "2", "3", "4", "6"]);
  assert.throws(() => prepareProductOrderMove(moveItemById(order, "0", "1"), visible, "1", "5"), /list changed/);
  assert.equal(prepareProductOrderMove(order, visible, "1", "501").items[501], "1");
  assert.throws(() => prepareProductOrderMove(order, visible, "501", "1"), /list changed/);
  assert.throws(() => prepareProductOrderMove(order, visible, "1", "missing"), /list changed/);
});

test("page selection preserves other pages and supports individual deselection", () => {
  const pageOne = ["a", "b"];
  const pageTwo = ["c", "d"];
  const first = updateSelectedIds(new Set(), pageOne, true);
  const both = updateSelectedIds(first, pageTwo, true);
  assert.deepEqual([...both], ["a", "b", "c", "d"]);
  const partial = updateSelectedIds(both, ["a"], false);
  assert.deepEqual([...partial], ["b", "c", "d"]);
  assert.deepEqual([...updateSelectedIds(partial, pageOne, false)], ["c", "d"]);
  assert.deepEqual([...first], ["a", "b"]);
});

test("product thumbnails prefer the primary image and fall back to the first", () => {
  const first = { url: "first", isPrimary: false };
  const primary = { url: "primary", isPrimary: true };
  assert.equal(productThumbnail([first, primary]), primary);
  assert.equal(productThumbnail([first]), first);
  assert.equal(productThumbnail([]), undefined);
});
