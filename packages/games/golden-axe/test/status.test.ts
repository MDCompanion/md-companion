import assert from "node:assert/strict";
import { test } from "node:test";
import { status } from "../status.ts";

test("Status lists only active players and keeps their counters separate", () => {
  const ram = new Uint8Array(65536);
  assert.equal(status(ram), null);
  ram[0xc203] = 20;
  ram[0xfe2d] = 7;
  ram.set([3, 0, 48, 0, 1], 0xfe7c);
  ram.set([2, 0, 16, 0, 4], 0xfe8c);
  const first = { number: 1, lives: 3, health: 48, pots: 1 };
  const second = { number: 2, lives: 2, health: 16, pots: 4 };
  ram[0xc105] = 2;
  assert.deepEqual(status(ram), { stage: 8, players: [first] });
  ram[0xc105] = 3;
  assert.deepEqual(status(ram), { stage: 8, players: [first, second] });
  ram[0xc105] = 1;
  assert.deepEqual(status(ram), { stage: 8, players: [second] });
  ram[0xc105] = 0;
  assert.equal(status(ram), null);
});
