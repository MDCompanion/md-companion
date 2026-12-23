import { test } from "node:test";
import assert from "node:assert/strict";
import { buttonMask } from "../../machine/src/genesis.ts";
import { RightStick } from "../pad.ts";

test("right stick needs an action and a return to centre, independently for each pad", () => {
  const stick = new RightStick();
  const actions = { left: "X", right: "Z", up: "A", down: "B" } as const;
  const move = (x: number, y = 0, index = 0) => stick.flick({ index, axes: [0, 0, x, y] }, actions);
  assert.equal(stick.flick({ index: 0, axes: [0, 0, 1, 0] }, undefined), 0);
  assert.equal(stick.flick({ index: 0, axes: [] }, actions), 0);
  assert.equal(move(0.5), 0);
  assert.equal(move(0.6), buttonMask("Z"));
  assert.equal(move(1), 0);
  assert.equal(move(-1), 0);
  assert.equal(move(-1, 0, 1), buttonMask("X"));
  assert.equal(move(0.4), 0);
  assert.equal(move(0, -1), 0);
  assert.equal(move(0.1), 0);
  assert.equal(move(0.6, -1), buttonMask("A"));
  assert.equal(move(0), 0);
  assert.equal(move(0, 1), buttonMask("B"));
});
