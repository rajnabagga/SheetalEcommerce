import assert from "node:assert/strict";
import { test } from "node:test";
import { productColorImages, productColorVideos, productGalleryImages } from "./product-gallery";

test("gallery switches by color and preserves general-image fallback", () => {
  const image = (id: string, color: string | null, isPrimary = false) => ({
    id,
    color,
    isPrimary,
    url: id,
    altText: null,
  });
  const images = [
    image("general", null, true),
    image("red-1", "Red"),
    image("red-2", "Red"),
    image("blue", "Blue"),
  ];
  assert.deepEqual(
    productGalleryImages(images, "RED").map((item) => item.id),
    ["red-1", "red-2"],
  );
  assert.deepEqual(
    productGalleryImages(images, "blue").map((item) => item.id),
    ["blue"],
  );
  assert.deepEqual(
    productGalleryImages(images, "Green").map((item) => item.id),
    ["general"],
  );
  assert.deepEqual(
    productGalleryImages(images).map((item) => item.id),
    ["general"],
  );
  assert.equal(productGalleryImages(images.slice(1)).length, 3);
  assert.deepEqual(productGalleryImages(images.slice(1), "Green"), []);
});

test("color selectors use only images assigned to that color", () => {
  const images = [
    { id: "general", url: "general", color: null, isPrimary: true, altText: null },
    { id: "red", url: "red", color: "Red", isPrimary: false, altText: null },
    { id: "blue", url: "blue", color: "Blue", isPrimary: false, altText: null },
  ];
  assert.deepEqual(
    productColorImages(images, " red ").map((image) => image.id),
    ["red"],
  );
  assert.deepEqual(
    productColorImages(images, "blue").map((image) => image.id),
    ["blue"],
  );
  assert.deepEqual(productColorImages(images, "green"), []);
});

test("videos follow the selected color without leaking other colors", () => {
  const videos = [
    { id: "red", color: "Red", filename: "red.mp4", mimeType: "video/mp4" },
    { id: "blue", color: "Blue", filename: "blue.webm", mimeType: "video/webm" },
  ];
  assert.deepEqual(productColorVideos(videos, " RED ").map((video) => video.id), ["red"]);
  assert.deepEqual(productColorVideos(videos, "green"), []);
  assert.deepEqual(productColorVideos(videos), []);
});
