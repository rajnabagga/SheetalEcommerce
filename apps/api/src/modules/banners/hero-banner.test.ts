import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import {
  assertBannerDates,
  bannerImageSchema,
  validateHeroUpload,
} from "./hero-banner.js";

async function jpeg(width: number, height: number) {
  const image = await sharp({
    create: { width, height, channels: 3, background: "#abcdef" },
  })
    .jpeg()
    .toBuffer();
  return `data:image/jpeg;base64,${image.toString("base64")}`;
}

test("hero uploads accept any aspect ratio but require decodable JPEG images", async () => {
  const square = await jpeg(80, 80);
  const wide = await jpeg(100, 20);
  const tall = await jpeg(20, 100);
  await validateHeroUpload(square, "Desktop image");
  await validateHeroUpload(wide, "Mobile image");
  await validateHeroUpload(tall, "Desktop image");
  const invalid = "data:image/jpeg;base64,/9j/2Q==";
  assert.equal(bannerImageSchema.safeParse(invalid).success, true);
  await assert.rejects(
    () => validateHeroUpload(invalid, "Desktop image"),
    /valid JPEG/,
  );
  assert.equal(bannerImageSchema.safeParse("javascript:alert(1)").success, false);
  assert.equal(
    bannerImageSchema.safeParse("https://example.com/image.jpg").success,
    true,
  );
});

test("banner date ranges include matching boundaries and reject reverse ranges", () => {
  const date = new Date("2026-01-02T00:00:00Z");
  assert.doesNotThrow(() => assertBannerDates(date, date));
  assert.throws(
    () => assertBannerDates(date, new Date("2026-01-01T23:59:59Z")),
    /Expiration/,
  );
});
