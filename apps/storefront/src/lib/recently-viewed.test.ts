import assert from "node:assert/strict";
import { test } from "node:test";
import { readRecentlyViewed, RECENTLY_VIEWED_LIMIT, updateRecentlyViewed } from "./recently-viewed";

const id = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;

test("recent history moves revisited products to the front and is bounded", () => {
  let history: string[] = [];
  for (let number = 1; number <= 12; number++) {
    history = updateRecentlyViewed(history, id(number));
  }
  assert.equal(history.length, RECENTLY_VIEWED_LIMIT + 1);
  history = updateRecentlyViewed(history, id(8));
  assert.deepEqual(history.slice(0, 3), [id(8), id(12), id(11)]);
  assert.equal(history.filter((value) => value === id(8)).length, 1);
  assert.equal(history.includes(id(1)), false);
});

test("stored history rejects corrupt data and removes invalid or duplicate IDs", () => {
  assert.deepEqual(readRecentlyViewed(null), []);
  assert.deepEqual(
    readRecentlyViewed(JSON.stringify([id(1), "invalid", id(1), null, id(2)])),
    [id(1), id(2)],
  );
  assert.throws(() => readRecentlyViewed("{"));
  assert.throws(() => readRecentlyViewed("{}"));
  assert.equal(
    readRecentlyViewed(JSON.stringify(Array.from({ length: 20 }, (_, index) => id(index)))).length,
    RECENTLY_VIEWED_LIMIT + 1,
  );
});
