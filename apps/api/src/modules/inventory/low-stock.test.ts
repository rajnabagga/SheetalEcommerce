import assert from "node:assert/strict";
import { test } from "node:test";
import { globalLowStockThreshold, lowStockSettingsSchema, lowStockThresholdSchema } from "./low-stock.js";

test("global threshold defaults to ten but preserves an explicit zero", () => {
  assert.equal(globalLowStockThreshold(undefined), 10);
  assert.equal(globalLowStockThreshold({ threshold: 0 }), 0);
  assert.equal(globalLowStockThreshold({ threshold: 14 }), 14);
  assert.throws(() => globalLowStockThreshold({ threshold: -1 }));
});

test("thresholds must be non-negative database-sized whole numbers", () => {
  assert.equal(lowStockThresholdSchema.safeParse(2_147_483_647).success, true);
  for (const value of [-1, 0.5, 2_147_483_648, "10", null]) {
    assert.equal(lowStockThresholdSchema.safeParse(value).success, false);
  }
  assert.equal(lowStockSettingsSchema.safeParse({ threshold: 10, extra: true }).success, false);
});
