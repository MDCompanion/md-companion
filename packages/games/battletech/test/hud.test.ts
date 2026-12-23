// The status display moved to the edges of a bigger picture (wideview.ts, hudPlaces).

import { test } from "node:test";
import assert from "node:assert/strict";
import { hudInPlace, hudPlaces } from "../wideview.ts";

const TABLE = 0xf800;

/** A sprite table with the status display where the game puts it: four 32 by 16 sprites at y 16. */
function table(tile = 0x6e0): Uint8Array {
  const vram = new Uint8Array(0x10000);
  [16, 48, 240, 272].forEach((x, i) => {
    const at = TABLE + i * 8;
    vram[at + 1] = 16 + 128;
    vram[at + 2] = 0x0d;
    vram[at + 4] = (0xa000 | (tile + i * 8)) >> 8;
    vram[at + 5] = (tile + i * 8) & 0xff;
    vram[at + 6] = (x + 128) >> 8;
    vram[at + 7] = (x + 128) & 0xff;
  });
  return vram;
}

test("at 640 by 360 each half keeps its fraction from its nearest edges: 16 of 320 is 32 of 640, 16 of 224 is 26 of 360", () => {
  const out = new Int16Array(16);
  assert.equal(hudPlaces(table(), TABLE, 640, 360, out), 4);
  // From the console picture's top-left, which is at 160, 68 in the bigger picture.
  assert.deepEqual([out[0], out[1], out[4], out[8], out[12]], [32 - 160, 26 - 68, 64 - 160, 544 - 160, 576 - 160]);
  assert.equal(out[2], 0x0d);
  assert.equal(out[3] & 0xffff, 0xa6e0);
});

test("left where the console has it when a moved half would still touch the console's picture, or the sprites are not the display", () => {
  const out = new Int16Array(16);
  assert.equal(hudPlaces(table(), TABLE, 340, 240, out), 0);
  assert.equal(hudPlaces(table(0x400), TABLE, 640, 360, out), 0);
});

test("in place: the four entries as the game's list has them, or nothing when the sprites are not the display", () => {
  const out = new Int16Array(16);
  assert.equal(hudInPlace(table(), TABLE, out), 4);
  assert.deepEqual([out[0], out[1], out[4], out[8], out[12], out[13]], [16, 16, 48, 240, 272, 16]);
  assert.equal(out[2], 0x0d);
  assert.equal(out[3] & 0xffff, 0xa6e0);
  assert.equal(hudInPlace(table(0x400), TABLE, new Int16Array(16)), 0);
});
