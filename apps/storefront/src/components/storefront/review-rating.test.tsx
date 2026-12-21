import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ReviewRating } from "./review-rating";

test("review stars show the real average and link to reviews", () => {
  const html = renderToStaticMarkup(<ReviewRating averageRating={4.25} count={12} />);
  assert.match(html, /href="#reviews"/);
  assert.match(html, /4\.3 out of 5 stars from 12 reviews/);
  const widths = Array.from(html.matchAll(/width:([\d.]+)%/g), (match) =>
    Number(match[1]),
  );
  assert.equal(widths.length, 5);
  assert.deepEqual(widths.slice(0, 4), [100, 100, 100, 100]);
  assert.ok(Math.abs(widths[4] - 30) < 0.0001);
});

test("unrated products do not display a fabricated rating", () => {
  const html = renderToStaticMarkup(<ReviewRating averageRating={null} count={0} />);
  assert.match(html, /No customer reviews yet/);
  assert.match(html, /No reviews yet/);
  assert.deepEqual(
    Array.from(html.matchAll(/width:([\d.]+)%/g), (match) => Number(match[1])),
    [0, 0, 0, 0, 0],
  );
});

test("a five-star review displays five filled stars", () => {
  const html = renderToStaticMarkup(<ReviewRating averageRating={5} count={1} />);
  assert.match(html, /5\.0 out of 5 stars from 1 review/);
  assert.deepEqual(
    Array.from(html.matchAll(/width:([\d.]+)%/g), (match) => Number(match[1])),
    [100, 100, 100, 100, 100],
  );
});

test("card stars link to the product reviews and retain the unrated state", () => {
  const html = renderToStaticMarkup(
    <ReviewRating
      averageRating={null}
      count={0}
      href="/products/test#reviews"
      variant="card"
    />,
  );
  assert.match(html, /href="\/products\/test#reviews"/);
  assert.match(html, /No customer reviews yet/);
  assert.equal((html.match(/★/g) ?? []).length, 10);
  assert.doesNotMatch(html, />No reviews yet</);
});
