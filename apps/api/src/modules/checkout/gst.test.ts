import assert from "node:assert/strict";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import { globalGstRate, includedGst } from "./gst.js";

test("inclusive GST is calculated before discounts with the lowest applicable rate", () => {
  const global = globalGstRate({ rate: 18 });
  assert.equal(includedGst(new Prisma.Decimal(118), [], global).toFixed(2), "18.00");
  assert.equal(
    includedGst(new Prisma.Decimal(118), [null, new Prisma.Decimal(5)], global).toFixed(
      2,
    ),
    "5.62",
  );
  assert.equal(
    includedGst(new Prisma.Decimal(118), [null, new Prisma.Decimal(0)], global).toFixed(
      2,
    ),
    "0.00",
  );
  assert.equal(
    includedGst(new Prisma.Decimal("0.05"), [new Prisma.Decimal(18)], global).toFixed(
      2,
    ),
    "0.01",
  );
});

test("unset global GST is zero and invalid settings fail explicitly", () => {
  assert.equal(globalGstRate(undefined).toNumber(), 0);
  assert.throws(() => globalGstRate({ rate: -1 }));
});
