import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import { SignJWT } from "jose";
import { prisma } from "./lib/prisma.js";

test("low-stock settings and product overrides are validated and permission-protected", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-low-stock-test-secret-123456";
  process.env.JWT_SECRET = secret;
  process.env.LOG_LEVEL = "silent";
  const { app } = await import("./app.js");
  const server = app.listen(0);
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  const originals = {
    user: prisma.user.findFirst,
    setting: prisma.storeSetting.findUnique,
    upsert: prisma.storeSetting.upsert,
    create: prisma.product.create,
    inventory: prisma.inventory.findMany,
    inventoryCount: prisma.inventory.count,
    transaction: prisma.$transaction,
  };
  const userId = "00000000-0000-4000-8000-000000000001";
  const productId = "00000000-0000-4000-8000-000000000002";
  let permissions: string[] = [];
  let setting: { threshold: number } | undefined;
  let storedThreshold: number | null | undefined;
  let storedVariantThreshold: number | null | undefined;
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: userId, email: null,
    roles: [{ role: { key: "TEST", permissions: permissions.map((key) => ({ permission: { key } })) } }],
  }));
  Reflect.set(prisma.storeSetting, "findUnique", async () => setting ? { value: setting } : null);
  Reflect.set(prisma.storeSetting, "upsert", async ({ create }: { create: { value: { threshold: number }; isPublic: boolean } }) => {
    assert.equal(create.isPublic, false);
    setting = create.value;
    return {};
  });
  Reflect.set(prisma.product, "create", async ({ data }: { data: { lowStockThreshold: number | null; variants: { create: { lowStockThreshold: number | null }[] } } }) => {
    storedThreshold = data.lowStockThreshold;
    storedVariantThreshold = data.variants.create[0]?.lowStockThreshold;
    return { id: productId, variants: [] };
  });
  const tx = {
    product: {
      findFirstOrThrow: async () => ({ price: new Prisma.Decimal(100), compareAtPrice: null }),
      update: async ({ data }: { data: { lowStockThreshold?: number | null } }) => {
        if ("lowStockThreshold" in data) storedThreshold = data.lowStockThreshold;
      },
      findUniqueOrThrow: async () => ({ id: productId }),
    },
    productVariant: {
      findFirst: async () => ({ id: productId, priceOverride: null, compareAtPriceOverride: null }),
      update: async ({ data }: { data: { lowStockThreshold?: number | null } }) => {
        if (data.lowStockThreshold !== undefined) storedVariantThreshold = data.lowStockThreshold;
        return { id: productId };
      },
    },
  };
  Reflect.set(prisma, "$transaction", async (callback: ((transaction: typeof tx) => Promise<unknown>) | Promise<unknown>[]) =>
    Array.isArray(callback) ? Promise.all(callback) : callback(tx));
  Reflect.set(prisma.inventory, "findMany", async () => [
    { variant: { lowStockThreshold: 0, product: { lowStockThreshold: 5 } } },
    { variant: { lowStockThreshold: null, product: { lowStockThreshold: 5 } } },
    { variant: { lowStockThreshold: null, product: { lowStockThreshold: null } } },
  ]);
  Reflect.set(prisma.inventory, "count", async () => 3);
  try {
    const token = await new SignJWT({ sid: userId })
      .setProtectedHeader({ alg: "HS256" }).setSubject(userId)
      .setIssuer("sheetal-api").setAudience("sheetal-client")
      .setIssuedAt().setExpirationTime("5m").sign(new TextEncoder().encode(secret));
    const headers = {
      "content-type": "application/json",
      origin: "http://localhost:3001",
      cookie: `sheetal_access=${token}; sheetal_csrf=low-stock-test`,
      "x-csrf-token": "low-stock-test",
    };
    const settingsUrl = `${base}/settings/inventory/low-stock`;
    const put = (url: string, body: unknown) => fetch(url, { method: "PUT", headers, body: JSON.stringify(body) });
    assert.equal((await fetch(settingsUrl)).status, 401);
    assert.equal((await fetch(settingsUrl, { headers })).status, 403);
    permissions = ["settings.read"];
    assert.deepEqual(await (await fetch(settingsUrl, { headers })).json(), { data: { threshold: 10 } });
    assert.equal((await put(settingsUrl, { threshold: 0 })).status, 403);
    permissions = ["settings.read", "settings.write", "catalog.write"];
    for (const value of [-1, 1.5, 2_147_483_648, "10"]) {
      assert.equal((await put(settingsUrl, { threshold: value })).status, 400);
    }
    assert.equal((await put(settingsUrl, { threshold: 0 })).status, 200);
    assert.deepEqual(await (await fetch(settingsUrl, { headers })).json(), { data: { threshold: 0 } });
    assert.equal((await put(`${base}/settings/inventory.low_stock`, { value: { threshold: -1 }, isPublic: true })).status, 400);

    const create = (threshold: unknown) => fetch(`${base}/products`, {
      method: "POST", headers,
      body: JSON.stringify({ name: "Test", slug: "test", price: 100, lowStockThreshold: threshold }),
    });
    assert.equal((await create(0)).status, 201);
    assert.equal(storedThreshold, 0);
    assert.equal((await create(null)).status, 201);
    assert.equal(storedThreshold, null);
    assert.equal((await create(-1)).status, 400);
    const patch = (body: unknown) => fetch(`${base}/products/${productId}`, {
      method: "PATCH", headers, body: JSON.stringify(body),
    });
    assert.equal((await patch({ lowStockThreshold: 4 })).status, 200);
    assert.equal(storedThreshold, 4);
    assert.equal((await patch({ lowStockThreshold: null })).status, 200);
    assert.equal(storedThreshold, null);
    assert.equal((await patch({ lowStockThreshold: 1.5 })).status, 400);

    const createSize = (threshold: unknown) => fetch(`${base}/products`, {
      method: "POST", headers,
      body: JSON.stringify({ name: "Test", slug: "test", price: 100, variants: [{ sku: "SIZE-S", name: "Small", lowStockThreshold: threshold }] }),
    });
    assert.equal((await createSize(0)).status, 201);
    assert.equal(storedVariantThreshold, 0);
    assert.equal((await createSize(null)).status, 201);
    assert.equal(storedVariantThreshold, null);
    const patchSize = (threshold: unknown) => patch({ variants: [{ sku: "SIZE-S", lowStockThreshold: threshold }] });
    assert.equal((await patchSize(7)).status, 200);
    assert.equal(storedVariantThreshold, 7);
    assert.equal((await patch({ variants: [{ sku: "SIZE-S", name: "Small" }] })).status, 200);
    assert.equal(storedVariantThreshold, 7);
    assert.equal((await patchSize(0)).status, 200);
    assert.equal(storedVariantThreshold, 0);
    assert.equal((await patchSize(null)).status, 200);
    assert.equal(storedVariantThreshold, null);
    for (const value of [-1, 0.5, 2_147_483_648, "5"]) {
      assert.equal((await createSize(value)).status, 400);
      assert.equal((await patchSize(value)).status, 400);
    }
    setting = { threshold: 10 };
    permissions.push("inventory.read");
    const inventory = await fetch(`${base}/inventory`, { headers });
    assert.equal(inventory.status, 200);
    const body = await inventory.json() as { data: { effectiveLowStockThreshold: number }[] };
    assert.deepEqual(body.data.map((item) => item.effectiveLowStockThreshold), [0, 5, 10]);
  } finally {
    Reflect.set(prisma.user, "findFirst", originals.user);
    Reflect.set(prisma.storeSetting, "findUnique", originals.setting);
    Reflect.set(prisma.storeSetting, "upsert", originals.upsert);
    Reflect.set(prisma.product, "create", originals.create);
    Reflect.set(prisma.inventory, "findMany", originals.inventory);
    Reflect.set(prisma.inventory, "count", originals.inventoryCount);
    Reflect.set(prisma, "$transaction", originals.transaction);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
    server.close();
    server.closeAllConnections();
  }
});
