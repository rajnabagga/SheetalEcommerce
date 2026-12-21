import assert from "node:assert/strict";
import test from "node:test";
import { HttpError } from "../../lib/http-error.js";
import { MAX_HERO_BANNERS, assertHeroCapacity } from "./banner-limit.js";

test("hero banners are capped at six", () => {
  assert.doesNotThrow(() => assertHeroCapacity(MAX_HERO_BANNERS - 1));
  assert.throws(
    () => assertHeroCapacity(MAX_HERO_BANNERS),
    (error) => error instanceof HttpError && error.code === "BANNER_LIMIT_REACHED",
  );
});
