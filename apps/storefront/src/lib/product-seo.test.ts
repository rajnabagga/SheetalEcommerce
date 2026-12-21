import assert from "node:assert/strict";
import test from "node:test";
import { buildProductSeo } from "./product-seo";

const product: Parameters<typeof buildProductSeo>[0] = {
  slug: "silk",
  name: "Silk </script><script>alert(1)</script>",
  description: "Silk scarf",
  seoTitle: "Silk title",
  seoDescription: "Silk description",
  seoKeywords: "silk, scarf",
  canonicalUrl: "https://shop.example/products/silk",
  hasOgImage: true,
  productSchemaEnabled: true,
  images: [],
  price: "100",
  currency: "INR",
  variants: [
    {
      id: "v1",
      sku: "SKU1",
      name: "Red",
      priceOverride: "125.50",
      compareAtPriceOverride: null,
      inStock: true,
      lowStockQuantity: null,
      attributeValues: [],
    },
    {
      id: "v2",
      sku: "SKU2",
      name: "Blue",
      priceOverride: null,
      compareAtPriceOverride: null,
      inStock: false,
      lowStockQuantity: null,
      attributeValues: [],
    },
  ],
};

test("product SEO uses configured metadata and safely serializes variant offers", () => {
  const { metadata, jsonLd } = buildProductSeo(product, "https://api.example/api/v1/");
  assert.equal(metadata.keywords, "silk, scarf");
  assert.deepEqual(metadata.alternates, { canonical: product.canonicalUrl });
  assert.deepEqual(metadata.openGraph, {
    images: ["https://api.example/api/v1/products/silk/og-image"],
  });
  assert.ok(jsonLd);
  assert.ok(!jsonLd.includes("<"));
  const data = JSON.parse(jsonLd);
  assert.equal(data.name, product.name);
  assert.deepEqual(
    data.offers.map((offer: { price: string; availability: string }) => [
      offer.price,
      offer.availability,
    ]),
    [
      ["125.50", "https://schema.org/InStock"],
      ["100", "https://schema.org/OutOfStock"],
    ],
  );
});

test("optional metadata and structured data remain absent when not configured", () => {
  const { metadata, jsonLd } = buildProductSeo(
    {
      ...product,
      seoKeywords: null,
      canonicalUrl: null,
      hasOgImage: false,
      productSchemaEnabled: false,
    },
    "https://api.example/api/v1",
  );
  assert.equal(jsonLd, null);
  assert.equal(metadata.keywords, undefined);
  assert.equal(metadata.alternates, undefined);
  assert.equal(metadata.openGraph, undefined);
});
