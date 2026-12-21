import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { TrendingProductCard } from "./trending-section";

const product = {
  id: "product-1",
  slug: "sample-product",
  urlSlug: "sample-product",
  categories: [{ category: { slug: "clothing", isActive: true, deletedAt: null } }],
  name: "Sample product",
  price: "1000",
  compareAtPrice: null,
  images: [],
  reviewSummary: { averageRating: 4.25, count: 12 },
};

test("trending cards show real ratings above the price and link to reviews", () => {
  const html = renderToStaticMarkup(
    <TrendingProductCard product={product} collection={false} />,
  );
  assert.match(html, /href="\/clothing\/sample-product#reviews"/);
  assert.match(html, /4\.3 out of 5 stars from 12 reviews/);
  assert.ok(html.indexOf("4.3 out of 5 stars") < html.indexOf("1,000"));
  assert.doesNotMatch(html, /<a\b(?:(?!<\/a>)[\s\S])*<a\b/);
});

test("unreviewed trending cards show empty stars, while collection cards stay unchanged", () => {
  const unrated = {
    ...product,
    reviewSummary: { averageRating: null, count: 0 },
  };
  const trending = renderToStaticMarkup(
    <TrendingProductCard product={unrated} collection={false} />,
  );
  const collection = renderToStaticMarkup(
    <TrendingProductCard product={unrated} collection />,
  );
  assert.match(trending, /No customer reviews yet/);
  assert.equal((trending.match(/width:0%/g) ?? []).length, 5);
  assert.doesNotMatch(collection, /#reviews|No customer reviews yet/);
});
