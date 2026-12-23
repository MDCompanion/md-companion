import { test } from "node:test";
import assert from "node:assert/strict";
import { healTarget } from "../src/heal.ts";

test("the member furthest under the threshold is chosen", () => {
  assert.equal(healTarget([20, 8, 40], [30, 30, 40], 12), 1);
});

test("full, down, or empty members are not chosen", () => {
  assert.equal(healTarget([12, 0, 5], [12, 20, 0], 12), -1);
  assert.equal(healTarget([11], [20], 12), 0);
});

test("a share of the maximum raises the line for a member with more hit points", () => {
  // 20 of 53 is over the fixed line of 12 but under half of the maximum.
  assert.equal(healTarget([20, 25], [53, 30], 12), -1);
  assert.equal(healTarget([20, 25], [53, 30], 12, 0.5), 0);
  // The fixed line still holds where it is the higher of the two.
  assert.equal(healTarget([11, 30], [16, 31], 12, 0.5), 0);
});
