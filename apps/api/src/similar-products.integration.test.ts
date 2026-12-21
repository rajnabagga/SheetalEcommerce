import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { prisma } from "./lib/prisma.js";

test("product details keep manual recommendations first and append distinct ranked matches", async () => {
  process.env.LOG_LEVEL = "silent";
  const { app } = await import("./app.js");
  const server = app.listen(0);
  await once(server, "listening");
  const originals = {
    findFirst: prisma.product.findFirst,
    findMany: prisma.product.findMany,
    query: prisma.$queryRaw,
    review: prisma.review.aggregate,
    setting: prisma.storeSetting.findUnique,
  };
  const card = (id: string) => ({
    id, slug: id, urlSlug: id, name: id, price: "100", categories: [], images: [],
  });
  let activeCategory = true;
  let queryCount = 0;
  Reflect.set(prisma.product, "findFirst", async () => ({
    id: "00000000-0000-4000-8000-000000000001",
    categories: [{ category: { isActive: activeCategory, deletedAt: null, sizeChart: null } }],
    variants: [],
    similarProducts: [{ similarProduct: card("manual") }],
  }));
  Reflect.set(prisma.review, "aggregate", async () => ({ _avg: { rating: null }, _count: { _all: 0 } }));
  Reflect.set(prisma.storeSetting, "findUnique", async () => null);
  Reflect.set(prisma, "$queryRaw", async () => {
    queryCount++;
    return [{ id: "manual" }, { id: "ranked-first" }, { id: "ranked-second" }];
  });
  Reflect.set(prisma.product, "findMany", async () => [
    card("ranked-second"), card("ranked-first"), card("manual"),
  ]);
  try {
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/products/example`;
    const response = await fetch(url);
    assert.equal(response.status, 200);
    const body = await response.json() as { data: { similarProducts: { similarProduct: { id: string } }[] } };
    assert.deepEqual(body.data.similarProducts.map(({ similarProduct }) => similarProduct.id), [
      "manual", "ranked-first", "ranked-second",
    ]);
    assert.equal(queryCount, 1);
    activeCategory = false;
    const inactive = await fetch(url);
    assert.equal(inactive.status, 200);
    const inactiveBody = await inactive.json() as { data: { similarProducts: { similarProduct: { id: string } }[] } };
    assert.deepEqual(inactiveBody.data.similarProducts.map(({ similarProduct }) => similarProduct.id), ["manual"]);
    assert.equal(queryCount, 1);
  } finally {
    Reflect.set(prisma.product, "findFirst", originals.findFirst);
    Reflect.set(prisma.product, "findMany", originals.findMany);
    Reflect.set(prisma, "$queryRaw", originals.query);
    Reflect.set(prisma.review, "aggregate", originals.review);
    Reflect.set(prisma.storeSetting, "findUnique", originals.setting);
    server.close();
    server.closeAllConnections();
  }
});
