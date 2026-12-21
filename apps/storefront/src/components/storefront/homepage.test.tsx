import assert from "node:assert/strict";
import { test } from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AboutSbsSection } from "./home/about-sbs-section";
import { Articles } from "./home/articles";
import { CategoryCarousel } from "./home/category-carousel";
import { CollectionPromotion } from "./home/collection-promotion";
import { HeroBannerCarousel } from "./home/hero-banner-carousel";
import { InstagramDiaries } from "./home/instagram-diaries";
import { NewArrivalsSection } from "./home/new-arrivals-section";
import { Testimonials } from "./home/testimonials";
import { TrendingSection } from "./home/trending-section";
import { Homepage, HomepageSections } from "./homepage";
import { homepageVisibilitySchema, type HomepageVisibility } from "@/lib/homepage-visibility";

const hidden: HomepageVisibility = {
  heroBanner: false,
  aboutSbs: false,
  hiddenBeauty: false,
  trending: false,
  newArrivals: false,
  collections: false,
  collectionPromotion: false,
  instagramDiaries: false,
  testimonials: false,
  articles: false,
};

test("the hero shows a loading placeholder instead of mock banners before the request completes", () => {
  const html = renderToStaticMarkup(<HeroBannerCarousel />);
  assert.match(html, /Loading featured banners/);
  assert.match(html, /src="\/logo\.png"/);
  assert.doesNotMatch(html, /hero-sherwani|hero-jugni/);
});

test("the homepage About Us renders fresh managed content and preserves its page link", async () => {
  const originalFetch = globalThis.fetch;
  const originalError = console.error;
  const content = {
    heading: "Our studio",
    subtitle: "Made with care",
    description: "Admin-managed introduction.",
    image: { src: "/banners/about-sbs-model.png", alt: "Updated image description" },
    buttonLabel: "Our story",
  };
  try {
    globalThis.fetch = async (input, init) => {
      assert.match(String(input), /\/text-pages\/homepage-about$/);
      assert.equal(init?.cache, "no-store");
      return Response.json({ data: content });
    };
    const markup = renderToStaticMarkup(await AboutSbsSection());
    for (const text of [content.heading, content.subtitle, content.description, content.image.alt]) {
      assert.ok(markup.includes(text));
    }
    assert.match(markup, /href="\/pages\/about-us"[^>]*>Our story<\/a>/);
    content.heading = "Changed heading";
    assert.ok(renderToStaticMarkup(await AboutSbsSection()).includes("Changed heading"));
    console.error = () => undefined;
    globalThis.fetch = async () => Response.json({ error: { message: "Unavailable" } }, { status: 500 });
    assert.equal((await AboutSbsSection()).props.role, "alert");
  } finally {
    globalThis.fetch = originalFetch;
    console.error = originalError;
  }
});

test("each homepage switch controls only its matching section", () => {
  const expected = [
    ["heroBanner", HeroBannerCarousel],
    ["aboutSbs", AboutSbsSection],
    ["hiddenBeauty", CategoryCarousel],
    ["trending", TrendingSection],
    ["newArrivals", NewArrivalsSection],
    ["collections", TrendingSection],
    ["collectionPromotion", CollectionPromotion],
    ["instagramDiaries", InstagramDiaries],
    ["testimonials", Testimonials],
    ["articles", Articles],
  ] as const;
  assert.equal(React.Children.toArray(HomepageSections({ visibility: hidden }).props.children).length, 0);
  for (const [key, component] of expected) {
    const result = HomepageSections({ visibility: { ...hidden, [key]: true } });
    const children = React.Children.toArray(result.props.children);
    assert.equal(children.length, 1, key);
    const child = children[0];
    assert.ok(React.isValidElement<{ collection?: boolean }>(child));
    assert.equal(child.type, component, key);
    if (key === "collections") assert.equal(child.props.collection, true);
    if (key === "trending") assert.notEqual(child.props.collection, true);
  }
});

test("homepage visibility rejects incomplete or invalid responses", () => {
  assert.equal(homepageVisibilitySchema.safeParse(hidden).success, true);
  assert.equal(homepageVisibilitySchema.safeParse({ ...hidden, trending: "false" }).success, false);
  const missing = Object.fromEntries(Object.entries(hidden).filter(([key]) => key !== "articles"));
  assert.equal(homepageVisibilitySchema.safeParse(missing).success, false);
});

test("the homepage fetches fresh visibility settings and surfaces errors", async () => {
  const originalFetch = globalThis.fetch;
  const originalError = console.error;
  let visibility = hidden;
  let requests = 0;
  try {
    globalThis.fetch = async (input, init) => {
      assert.match(String(input), /\/homepage-visibility$/);
      assert.equal(init?.cache, "no-store");
      requests++;
      return Response.json({ data: visibility });
    };
    const first = await Homepage();
    assert.equal(first.type, HomepageSections);
    assert.deepEqual(first.props.visibility, hidden);
    visibility = { ...hidden, heroBanner: true };
    const second = await Homepage();
    assert.equal(second.props.visibility.heroBanner, true);
    assert.equal(requests, 2);

    console.error = () => undefined;
    globalThis.fetch = async () => Response.json({ error: { message: "Unavailable" } }, { status: 500 });
    const error = await Homepage();
    assert.equal(error.props.role, "alert");
  } finally {
    globalThis.fetch = originalFetch;
    console.error = originalError;
  }
});
