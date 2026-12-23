// The shared patch maker keeps a made-up ROM's sum of words or longs, whatever the spare holds.

import { test } from "node:test";
import assert from "node:assert/strict";
import { balancer } from "../balanced.ts";

const sum = (rom: Uint8Array, size: number) => {
  let s = 0;
  for (let i = 0; i < rom.length; i += size)
    for (let b = 0; b < size; b++) s = (s + rom[i + b] * 2 ** ((size - 1 - b) * 8)) % 2 ** (size * 8);
  return s;
};

for (const [size, holds, spare] of [
  [2, 0xffff],
  [2, 0],
  [4, 0xffffffff],
  [4, 0],
  [4, 0x1076],
  [4, 0x04500018, 0xc2],
  [2, 0x1234, 0xc1],
] as const) {
  const at = spare ?? 0xc0;
  test(`a balanced patch keeps the sum of ${size === 2 ? "words" : "longs"} with a spare at ${at.toString(16)} holding ${holds.toString(16)}`, () => {
    const rom = new Uint8Array(0x100);
    rom.set([0x12, 0x34, 0x56], 0x41);
    for (let i = 0; i < size; i++) rom[at + i] = Math.floor(holds / 2 ** ((size - 1 - i) * 8)) % 256;
    const before = sum(rom, size);
    const patch = balancer(size, holds)("t", [{ at: 0x41, expect: [0x12, 0x34, 0x56], put: [0xfe, 0x01, 0x99] }], at);
    for (const e of patch.edits) {
      assert.deepEqual([...rom.subarray(e.at, e.at + e.expect.length)], e.expect);
      rom.set(e.put, e.at);
    }
    assert.equal(sum(rom, size), before);
  });
}
