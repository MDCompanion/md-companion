// The goal line follows the party bits, the trial bits and the levels walked on.

import { test } from "node:test";
import assert from "node:assert/strict";
import { GOALS, TRIALS, readGoal } from "../goals.ts";
import { PARTY_FLAGS, VISITED_RAM, VISITED_STRIDE } from "../panels.ts";

const step = (ram: Uint8Array) => GOALS.findIndex((g) => g.line === readGoal(ram));

test("goal line: each step in story order", () => {
  const ram = new Uint8Array(0x10000);
  assert.equal(step(ram), 0);
  ram[PARTY_FLAGS] = 2; // Pyra
  assert.equal(step(ram), 1);
  ram[PARTY_FLAGS] = 3; // and Milo
  assert.equal(step(ram), 2);
  for (const [bit, next] of [
    [0, 3],
    [1, 4],
    [2, 5],
    [3, 6],
  ]) {
    ram[TRIALS] |= 1 << bit;
    assert.equal(step(ram), next);
  }
  for (let floor = 1; floor <= 4; floor++) {
    ram[VISITED_RAM + floor * VISITED_STRIDE + 59] = 0x10;
    assert.equal(step(ram), 6 + floor);
  }
  assert.equal(step(ram), GOALS.length - 1);
});

test("goal line: a trial passed skips the opening steps even with the party bits clear", () => {
  const ram = new Uint8Array(0x10000);
  ram[TRIALS] = 1;
  assert.equal(step(ram), 3);
});
