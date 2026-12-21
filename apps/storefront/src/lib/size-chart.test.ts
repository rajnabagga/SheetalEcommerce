import assert from "node:assert/strict";
import test from "node:test";
import { inchesToCentimetres } from "./size-chart";

test("converts inch measurements and ranges to rounded centimetres", () => {
  assert.equal(inchesToCentimetres("32"), "81.28");
  assert.equal(inchesToCentimetres("35.5"), "90.17");
  assert.equal(inchesToCentimetres("32 - 34"), "81.28–86.36");
  assert.equal(inchesToCentimetres("0.1"), "0.25");
});
