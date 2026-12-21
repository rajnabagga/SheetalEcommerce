import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_VIDEO_BYTES, videoRange, videoUploadSchema } from "./product-video.js";

const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 12]), Buffer.from("ftypisom")]);
const webm = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0]);

function upload(content: Buffer, mimeType = "video/mp4") {
  return { color: "Red", filename: "product.mp4", mimeType, content: content.toString("base64") };
}

test("video validation accepts MP4 and WebM bytes and enforces the 6 MB boundary", () => {
  assert.deepEqual(videoUploadSchema.parse(upload(mp4)).content, mp4);
  assert.deepEqual(videoUploadSchema.parse(upload(webm, "video/webm")).content, webm);
  const maximum = Buffer.alloc(MAX_VIDEO_BYTES);
  mp4.copy(maximum);
  assert.equal(videoUploadSchema.safeParse(upload(maximum)).success, true);
  assert.equal(videoUploadSchema.safeParse(upload(Buffer.concat([maximum, Buffer.from([0])]))).success, false);
  assert.equal(videoUploadSchema.safeParse(upload(mp4, "video/webm")).success, false);
  assert.equal(videoUploadSchema.safeParse(upload(Buffer.from("not a video"))).success, false);
  assert.equal(videoUploadSchema.safeParse({ ...upload(mp4), content: "AA==AA==" }).success, false);
});

test("video byte ranges support streaming and reject invalid requests", () => {
  assert.equal(videoRange(undefined, 10), null);
  assert.deepEqual(videoRange("bytes=2-5", 10), { start: 2, end: 5 });
  assert.deepEqual(videoRange("bytes=7-", 10), { start: 7, end: 9 });
  assert.deepEqual(videoRange("bytes=-3", 10), { start: 7, end: 9 });
  assert.deepEqual(videoRange("bytes=0-100", 10), { start: 0, end: 9 });
  for (const header of ["bytes=-0", "bytes=10-", "bytes=5-2", "bytes=0-1,4-5", "bytes=-"]) {
    assert.equal(videoRange(header, 10), false);
  }
});
