import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "@prisma/client";
import { calculateCharges, chargesSettings, chargesSettingsSchema } from "./charges.js";

test("checkout charges use discounted subtotal and exact decimal amounts", () => {
  const settings = { platformFee: "1.10", shippingFee: "5.20", codFee: "3.00", freeShippingAbove: "110.00", globalHsnCode: null };
  const below = calculateCharges(settings, new Prisma.Decimal("109.99"));
  assert.equal(below.shippingFee.toFixed(2), "5.20");
  assert.equal(below.platformFee.toFixed(2), "1.10");
  assert.equal(calculateCharges(settings, new Prisma.Decimal("110.00")).shippingFee.toFixed(2), "0.00");
  assert.equal(calculateCharges({ ...settings, freeShippingAbove: null }, new Prisma.Decimal("100000")).shippingFee.toFixed(2), "5.20");
});

test("missing settings preserve existing free checkout; invalid stored or submitted values fail", () => {
  assert.equal(calculateCharges(chargesSettings(undefined), new Prisma.Decimal("1")).platformFee.toFixed(2), "0.00");
  assert.equal(chargesSettings({ platformFee: "0", shippingFee: "0", freeShippingAbove: null, globalHsnCode: null }).codFee, "0");
  assert.throws(() => chargesSettings({ platformFee: "-1" }));
  assert.equal(chargesSettingsSchema.safeParse({ platformFee: "0.001", shippingFee: "0", freeShippingAbove: null, globalHsnCode: null }).success, false);
});
