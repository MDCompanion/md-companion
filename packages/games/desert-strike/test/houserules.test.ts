// Desert Strike's Tweaks without a ROM: on a made-up ROM holding what each edit expects, every
// Tweak, alone and all together, keeps the sum of longs the game checks at start ($0 to $FFFA4,
// leaving out $18C), so none gives the red screen.

import { test } from "node:test";
import assert from "node:assert/strict";
import { HOUSE_RULES } from "../houserules.ts";

const sum = (rom: Uint8Array) => {
  let s = 0;
  for (let i = 0; i < 0xfffa4; i += 4)
    if (i !== 0x18c) s = (s + ((rom[i] << 24) >>> 0) + (rom[i + 1] << 16) + (rom[i + 2] << 8) + rom[i + 3]) % 2 ** 32;
  return s;
};

test("each Tweak, and all together, keeps the start-up sum", () => {
  const rom = new Uint8Array(0x100000);
  const patches = HOUSE_RULES.map((r) => r.patch!);
  for (const p of patches) for (const e of p.edits) rom.set(e.expect, e.at);
  const before = sum(rom);
  for (const one of [...patches.map((p) => [p]), patches]) {
    const copy = rom.slice();
    for (const p of one) for (const e of p.edits) copy.set(e.put, e.at);
    assert.equal(sum(copy), before, one.map((p) => p.id).join(", "));
  }
  assert.equal(new Set(patches.map((p) => p.edits.at(-1)!.at)).size, patches.length, "each Tweak has its own spare long");
});
