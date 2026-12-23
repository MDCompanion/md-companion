// Thunder Force II: a side view's map unpacked from the ROM, against the one the game unpacks.

import { test } from "node:test";
import assert from "node:assert/strict";
import { buttonMask } from "../../../machine/src/genesis.ts";
import { sideColumns, sideMap, unpack } from "../sidemap.ts";
import { cellEntry } from "../wideview.ts";
import { copies, demoAt } from "./uncut.ts";

const word = (mem: Uint8Array, at: number) => (mem[at] << 8) | mem[at + 1];
const found = copies();
const skip = found.length === 0 && "Thunder Force II ROM not present locally";

test("both releases are checked", { skip }, () => assert.equal(found.length, 2));

test("the unpacker: strings that grow, a run, and a plain $90", () => {
  // Nine-bit codes, low bits first: "a", "b", 257 = "ab", $90 $04 (three more b), $90 $00 (a $90).
  const codes = [0x61, 0x62, 257, 0x90, 4, 0x90, 0];
  const packed = new Uint8Array(12);
  codes.forEach((code, i) => {
    for (let b = 0; b < 9; b++) if (code & (1 << b)) packed[(i * 9 + b) >> 3] |= 1 << ((i * 9 + b) & 7);
  });
  const bytes = Math.ceil((codes.length * 9) / 8);
  assert.deepEqual([...unpack(packed, 0, bytes)], [...Buffer.from("abab"), 0x62, 0x62, 0x62, 0x90]);
});

for (const { version, rom } of found) {
  test(`${version}: a side view's map from the ROM is the one the game unpacks`, () => {
    for (const stage of [1, 2, 3, 4]) {
      // The stage and view are written into the game's memory on the title screen: an extra check of the
      // map, not evidence that these stages were reached by play.
      const m = demoAt(rom, 700);
      m.ram[0x9825] = stage;
      m.ram[0x9827] = 1;
      m.setButtons(0, buttonMask("Start"));
      for (let i = 0; i < 10; i++) m.runFrame();
      m.setButtons(0, 0);
      for (let i = 0; i < 600; i++) m.runFrame();
      assert.equal(word(m.ram, 0x9a38), 1);
      const map = sideMap(rom, stage);
      for (const layer of [0, 1])
        for (let x = 0; x < sideColumns(layer, stage) * 4; x++)
          for (let y = 0; y < 32; y++)
            if (cellEntry(map, 1, layer, x, y, stage) !== cellEntry(m.ram, 1, layer, x, y, stage))
              assert.fail(`stage ${stage} layer ${layer} cell ${x},${y}`);
    }
  });
}
