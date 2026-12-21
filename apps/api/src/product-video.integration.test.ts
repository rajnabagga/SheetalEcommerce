import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { Prisma } from "@prisma/client";
import { SignJWT } from "jose";
import { prisma } from "./lib/prisma.js";

test("product videos require catalog permission, persist binary data, and stream only active products", async () => {
  const previousSecret = process.env.JWT_SECRET;
  const secret = "isolated-video-test-secret-not-for-production";
  process.env.JWT_SECRET = secret;
  process.env.LOG_LEVEL = "silent";
  const { app } = await import("./app.js");
  const server = app.listen(0);
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  const originals = {
    user: prisma.user.findFirst,
    transaction: prisma.$transaction,
    video: prisma.productVideo.findFirst,
  };
  const userId = "00000000-0000-4000-8000-000000000001";
  const productId = "00000000-0000-4000-8000-000000000002";
  const videoId = "00000000-0000-4000-8000-000000000003";
  const bytes = Buffer.concat([Buffer.from([0, 0, 0, 12]), Buffer.from("ftypisom")]);
  let canWrite = false;
  let canRead = false;
  let existingCount = 0;
  let removedCount = 0;
  let saved: { productId: string; color: string; content: Buffer }[] = [];
  Reflect.set(prisma.user, "findFirst", async () => ({
    id: userId,
    email: null,
    roles: [{ role: { key: "TEST", permissions: [
      ...(canWrite ? [{ permission: { key: "catalog.write" } }] : []),
      ...(canRead ? [{ permission: { key: "catalog.read" } }] : []),
    ] } }],
  }));
  const transaction = {
    product: {
      findFirstOrThrow: async () => ({ price: new Prisma.Decimal(100), compareAtPrice: null }),
      update: async () => ({}),
      findUniqueOrThrow: async () => ({ id: productId }),
    },
    attributeValue: { findMany: async () => [{ value: "Red" }] },
    productVideo: {
      count: async () => existingCount,
      createMany: async ({ data }: { data: typeof saved }) => { saved = data; },
      deleteMany: async ({ where }: { where: { productId: string; id: { in: string[] } } }) => {
        assert.equal(where.productId, productId);
        assert.deepEqual(where.id.in, [videoId]);
        return { count: removedCount };
      },
    },
  };
  Reflect.set(prisma, "$transaction", async (callback: (tx: typeof transaction) => Promise<unknown>) => callback(transaction));
  Reflect.set(prisma.productVideo, "findFirst", async ({ where }: {
    where: { id: string; product: { status?: string; deletedAt: null } };
  }) => {
    assert.ok(
      JSON.stringify(where.product) === JSON.stringify({ status: "ACTIVE", deletedAt: null }) ||
      JSON.stringify(where.product) === JSON.stringify({ deletedAt: null }),
    );
    return where.id === videoId ? { content: bytes, mimeType: "video/mp4" } : null;
  });
  try {
    const token = await new SignJWT({ sid: userId })
      .setProtectedHeader({ alg: "HS256" }).setSubject(userId)
      .setIssuer("sheetal-api").setAudience("sheetal-client")
      .setIssuedAt().setExpirationTime("5m")
      .sign(new TextEncoder().encode(secret));
    const headers = {
      "content-type": "application/json",
      origin: "http://localhost:3001",
      cookie: `sheetal_access=${token}; sheetal_csrf=video-test-token`,
      "x-csrf-token": "video-test-token",
    };
    const patch = (body: unknown) => fetch(`${base}/products/${productId}`, {
      method: "PATCH", headers, body: JSON.stringify(body),
    });
    const video = { color: "Red", filename: "example.mp4", mimeType: "video/mp4", content: bytes.toString("base64") };
    assert.equal((await patch({ videos: [video] })).status, 403);
    canWrite = true;
    assert.equal((await patch({ videos: [{ ...video, color: "Blue" }] })).status, 400);
    assert.equal((await patch({ videos: [{ ...video, content: Buffer.from("invalid").toString("base64") }] })).status, 400);
    assert.equal((await patch({ videos: [video] })).status, 200);
    assert.equal(saved[0].productId, productId);
    assert.deepEqual(saved[0].content, bytes);
    assert.equal(saved[0].color, "Red");
    existingCount = 20;
    assert.equal((await patch({ videos: [video] })).status, 400);
    existingCount = 0;
    assert.equal((await patch({ removeVideoIds: [videoId] })).status, 400);
    removedCount = 1;
    assert.equal((await patch({ removeVideoIds: [videoId] })).status, 200);

    const media = `${base}/products/media/videos/${videoId}`;
    const full = await fetch(media);
    assert.equal(full.status, 200);
    assert.equal(full.headers.get("content-type"), "video/mp4");
    assert.equal(full.headers.get("cross-origin-resource-policy"), "cross-origin");
    assert.deepEqual(Buffer.from(await full.arrayBuffer()), bytes);
    const partial = await fetch(media, { headers: { range: "bytes=4-7" } });
    assert.equal(partial.status, 206);
    assert.equal(partial.headers.get("content-range"), `bytes 4-7/${bytes.length}`);
    assert.deepEqual(Buffer.from(await partial.arrayBuffer()), bytes.subarray(4, 8));
    assert.equal((await fetch(media, { headers: { range: "bytes=100-" } })).status, 416);
    assert.equal((await fetch(`${base}/products/media/videos/${productId}`)).status, 404);
    const adminMedia = `${base}/products/manage/videos/${videoId}`;
    assert.equal((await fetch(adminMedia)).status, 401);
    assert.equal((await fetch(adminMedia, { headers })).status, 403);
    canRead = true;
    const adminVideo = await fetch(adminMedia, { headers });
    assert.equal(adminVideo.status, 200);
    assert.deepEqual(Buffer.from(await adminVideo.arrayBuffer()), bytes);
  } finally {
    Reflect.set(prisma.user, "findFirst", originals.user);
    Reflect.set(prisma, "$transaction", originals.transaction);
    Reflect.set(prisma.productVideo, "findFirst", originals.video);
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
    server.close();
    server.closeAllConnections();
  }
});
