import assert from "node:assert/strict";
import test from "node:test";
import { ZodError } from "zod";
import { pageInfo, parsePagination } from "./pagination.js";

test("pagination applies bounded defaults and calculates offsets", () => {
  assert.deepEqual(parsePagination({}), { page: 1, limit: 20, skip: 0 });
  assert.deepEqual(parsePagination({ page: "3", limit: "25" }), {
    page: 3,
    limit: 25,
    skip: 50,
  });
  assert.deepEqual(pageInfo(51, { page: 3, limit: 25, skip: 50 }), {
    page: 3,
    limit: 25,
    total: 51,
    totalPages: 3,
  });
});

test("pagination rejects invalid and excessive page sizes", () => {
  assert.throws(() => parsePagination({ page: "0" }), ZodError);
  assert.throws(() => parsePagination({ limit: "101" }), ZodError);
});
