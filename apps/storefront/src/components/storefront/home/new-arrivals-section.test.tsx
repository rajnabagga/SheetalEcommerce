import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NewArrivalProductCard } from "./new-arrivals-section";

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

test("new arrivals show real ratings above the price and link to reviews", () => {
  const html = renderToStaticMarkup(<NewArrivalProductCard product={product} />);
  assert.match(html, /href="\/clothing\/sample-product#reviews"/);
  assert.match(html, /4\.3 out of 5 stars from 12 reviews/);
  assert.ok(html.indexOf("4.3 out of 5 stars") < html.indexOf("1,000"));
  assert.doesNotMatch(html, /<a\b(?:(?!<\/a>)[\s\S])*<a\b/);
});

test("new arrivals without reviews show empty stars", () => {
  const html = renderToStaticMarkup(
    <NewArrivalProductCard
      product={{ ...product, reviewSummary: { averageRating: null, count: 0 } }}
    />,
  );
  assert.match(html, /No customer reviews yet/);
  assert.equal((html.match(/width:0%/g) ?? []).length, 5);
});
