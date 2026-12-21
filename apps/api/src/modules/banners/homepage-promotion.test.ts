import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultPromotionText,
  promotionImageSchema,
  promotionTextSchema,
} from "./homepage-promotion.js";
import { diaryDestinationSchema, diaryImageSchema } from "./instagram-diaries.js";
import { testimonialSchema } from "./testimonials.js";
import { articleSchema } from "./articles.js";
import { defaultFooter, footerSchema } from "../settings/footer.js";
import { defaultTopInfoBanner, topInfoBannerSchema } from "./top-info-banner.js";

test("top info banner validates its message and safe internal destination", () => {
  assert.deepEqual(topInfoBannerSchema.parse(defaultTopInfoBanner), defaultTopInfoBanner);
  assert.deepEqual(
    topInfoBannerSchema.parse({
      enabled: false,
      message: "  Sale today  ",
      linkLabel: " Shop ",
      linkHref: " /products?sort=new ",
    }),
    { enabled: false, message: "Sale today", linkLabel: "Shop", linkHref: "/products?sort=new" },
  );
  for (const linkHref of ["//example.com", "/\\example.com", "javascript:alert(1)", "https://example.com", "/bad path"]) {
    assert.equal(topInfoBannerSchema.safeParse({ ...defaultTopInfoBanner, linkHref }).success, false);
  }
  assert.equal(topInfoBannerSchema.safeParse({ ...defaultTopInfoBanner, message: " " }).success, false);
  assert.equal(topInfoBannerSchema.safeParse({ ...defaultTopInfoBanner, enabled: "false" }).success, false);
});

test("promotion text only accepts safe internal links", () => {
  assert.equal(promotionTextSchema.safeParse(defaultPromotionText).success, true);
  for (const buttonHref of ["//example.com", "javascript:alert(1)", "/\\example.com"]) {
    assert.equal(
      promotionTextSchema.safeParse({ ...defaultPromotionText, buttonHref }).success,
      false,
    );
  }
});

test("promotion uploads accept JPEG data and reject invalid or oversized images", () => {
  const imageUrl = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString("base64")}`;
  assert.equal(
    promotionImageSchema.safeParse({ name: "Look", imageUrl }).success,
    true,
  );
  for (const invalid of [
    "https://example.com/image.jpg",
    "data:image/jpeg;base64,YWJj",
    "data:image/jpeg;base64," + "A".repeat(600_001),
  ]) {
    assert.equal(
      promotionImageSchema.safeParse({ name: "Look", imageUrl: invalid }).success,
      false,
    );
  }
});

test("Instagram Diaries destinations accept web URLs and internal paths only", () => {
  for (const value of [
    "https://example.com/post",
    "http://example.com",
    "/products?sort=new",
  ]) {
    assert.equal(diaryDestinationSchema.safeParse(value).success, true, value);
  }
  for (const value of [
    "javascript:alert(1)",
    "data:text/html,test",
    "//example.com",
    "/\\example.com",
    "https://user:password@example.com",
    "instagram.com@evil.example/post",
  ]) {
    assert.equal(diaryDestinationSchema.safeParse(value).success, false, value);
  }
  assert.equal(
    diaryDestinationSchema.parse(" www.instagram.com/example/ "),
    "https://www.instagram.com/example/",
  );
  assert.equal(diaryDestinationSchema.parse("/products"), "/products");
  const imageUrl = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString("base64")}`;
  assert.equal(
    diaryImageSchema.safeParse({ name: "Look", imageUrl, destinationUrl: "/products" })
      .success,
    true,
  );
  assert.equal(
    diaryImageSchema.safeParse({
      name: "Look",
      imageUrl,
      destinationUrl: "javascript:alert(1)",
    }).success,
    false,
  );
});

test("testimonials require a name and quote and accept only valid optional images", () => {
  const imageUrl = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString("base64")}`;
  assert.deepEqual(
    testimonialSchema.parse({ name: " Customer ", quote: " Lovely ", imageUrl: null }),
    {
      name: "Customer",
      quote: "Lovely",
      imageUrl: null,
    },
  );
  assert.equal(
    testimonialSchema.safeParse({ name: "Customer", quote: "Lovely", imageUrl })
      .success,
    true,
  );
  for (const input of [
    { name: " ", quote: "Lovely", imageUrl: null },
    { name: "Customer", quote: " ", imageUrl: null },
    { name: "Customer", quote: "a".repeat(1001), imageUrl: null },
    { name: "Customer", quote: "Lovely", imageUrl: "https://example.com/image.jpg" },
  ]) {
    assert.equal(testimonialSchema.safeParse(input).success, false);
  }
});

test("articles require a title, body, and valid cover image", () => {
  const imageUrl = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString("base64")}`;
  assert.deepEqual(
    articleSchema.parse({ title: " Story ", body: " Text ", imageUrl }),
    {
      title: "Story",
      body: "Text",
      imageUrl,
    },
  );
  for (const input of [
    { title: " ", body: "Text", imageUrl },
    { title: "Story", body: " ", imageUrl },
    { title: "Story", body: "a".repeat(20_001), imageUrl },
    { title: "Story", body: "Text", imageUrl: "https://example.com/image.jpg" },
  ]) {
    assert.equal(articleSchema.safeParse(input).success, false);
  }
});

test("footer settings accept safe links and reject unsafe links or logos", () => {
  assert.equal(footerSchema.safeParse(defaultFooter).success, true);
  const logoUrl =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
  assert.equal(footerSchema.safeParse({ ...defaultFooter, logoUrl }).success, true);
  assert.equal(
    footerSchema.parse({
      ...defaultFooter,
      quickLinks: [{ label: "Example", href: "example.com" }],
    }).quickLinks[0].href,
    "https://example.com",
  );
  for (const href of [
    "javascript:alert(1)",
    "//example.com",
    "/\\example.com",
    "https://user:pass@example.com",
  ]) {
    assert.equal(
      footerSchema.safeParse({ ...defaultFooter, quickLinks: [{ label: "Bad", href }] })
        .success,
      false,
    );
  }
  assert.equal(
    footerSchema.safeParse({
      ...defaultFooter,
      logoUrl: "data:image/svg+xml;base64,PHN2Zz4=",
    }).success,
    false,
  );
});
