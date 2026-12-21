import assert from "node:assert/strict";
import { test } from "node:test";
import type { CatalogProduct } from "./catalog-product";
import {
  needsVariantSelector,
  variantForOption,
  variantsForSelectedColor,
} from "./product-variant-options";

test("size options follow the selected color, including out-of-stock variants", () => {
  const variant = (
    id: string,
    color: string | null,
    size: string,
    inStock = true,
  ): CatalogProduct["variants"][number] => ({
    id,
    sku: id,
    name: id,
    priceOverride: null,
    compareAtPriceOverride: null,
    inStock,
    lowStockQuantity: null,
    attributeValues: [
      ...(color ? [{ productAttributeId: "color", value: color }] : []),
      { productAttributeId: "size", value: size },
    ],
  });

  const variants = [
    variant("red-s", "Red", "S"),
    variant("red-m", "Red", "M", false),
    variant("blue-l", "Blue", "L"),
    variant("legacy", null, "XL"),
  ];
  const sizes = (items: typeof variants) =>
    items.flatMap((item) =>
      item.attributeValues
        .filter((value) => value.productAttributeId === "size")
        .map((value) => value.value),
    );
  assert.deepEqual(sizes(variantsForSelectedColor(variants, "color", "Red")), [
    "S",
    "M",
  ]);
  assert.deepEqual(sizes(variantsForSelectedColor(variants, "color", "Blue")), ["L"]);
  assert.deepEqual(sizes(variantsForSelectedColor(variants, "color")), [
    "S",
    "M",
    "L",
    "XL",
  ]);
  assert.deepEqual(sizes(variantsForSelectedColor(variants)), ["S", "M", "L", "XL"]);
  assert.deepEqual(variantsForSelectedColor(variants, "color", "Green"), []);
});

test("size badges use the same matching variant as size selection", () => {
  const variant = (
    id: string, color: string, size: string, length: string, inStock: boolean, lowStockQuantity: number | null,
  ): CatalogProduct["variants"][number] => ({
    id, sku: id, name: id, priceOverride: null, compareAtPriceOverride: null,
    inStock, lowStockQuantity,
    attributeValues: [
      { productAttributeId: "color", value: color },
      { productAttributeId: "size", value: size },
      { productAttributeId: "length", value: length },
    ],
  });
  const selected = variant("red-s-short", "Red", "S", "Short", true, null);
  const redShort = variant("red-m-short", "Red", "M", "Short", true, 2);
  const redLong = variant("red-m-long", "Red", "M", "Long", true, 4);
  const blueShort = variant("blue-m-short", "Blue", "M", "Short", true, 1);
  const options = [redLong, redShort, blueShort];
  assert.equal(variantForOption(options, selected, "size", "M")?.lowStockQuantity, 2);
  assert.equal(variantForOption(options, undefined, "size", "M")?.id, "red-m-long");
  assert.equal(variantForOption(options, selected, "size", "XL"), undefined);
  assert.equal(
    variantForOption([variant("sold", "Red", "M", "Long", false, null), redShort], undefined, "size", "M")?.id,
    "red-m-short",
  );
});

test("variant dropdown is needed only for ambiguous or incomplete combinations", () => {
  const variant = (
    id: string,
    options: { productAttributeId: string; value: string }[],
  ): CatalogProduct["variants"][number] => ({
    id,
    sku: id,
    name: id,
    priceOverride: null,
    compareAtPriceOverride: null,
    inStock: true,
    lowStockQuantity: null,
    attributeValues: options,
  });
  const option = (id: string, value: string) => ({
    productAttributeId: id,
    value,
  });
  const redSmall = variant("red-s", [option("color", "Red"), option("size", "S")]);
  const redMedium = variant("red-m", [option("color", "Red"), option("size", "M")]);
  const blueSmall = variant("blue-s", [option("color", "Blue"), option("size", "S")]);
  const noOptions = variant("legacy", []);
  assert.equal(
    needsVariantSelector([redSmall, redMedium, blueSmall], ["color", "size"]),
    false,
  );
  assert.equal(needsVariantSelector([noOptions], []), false);
  assert.equal(needsVariantSelector([noOptions, variant("legacy-2", [])], []), true);
  assert.equal(needsVariantSelector([redSmall, noOptions], ["color", "size"]), true);
  assert.equal(
    needsVariantSelector(
      [redSmall, variant("duplicate", redSmall.attributeValues)],
      ["color", "size"],
    ),
    true,
  );
  assert.equal(
    needsVariantSelector(
      [variant("s", [option("size", "S")]), variant("m", [option("size", "M")])],
      ["size"],
    ),
    false,
  );
});
