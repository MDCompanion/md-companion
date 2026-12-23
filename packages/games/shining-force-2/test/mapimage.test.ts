// A map's picture (mapimage.ts) from an invented copy: layout, blocks, tiles and colours made up here.

import { test } from "node:test";
import assert from "node:assert/strict";
import { hashBytes as copyHash } from "../../shared/fog.ts";
import {
  BLOCK_BYTES,
  COPY_BYTES,
  CRAM_BYTES,
  LAYOUT_BYTES,
  MAP_PIXELS,
  VRAM_BYTES,
  copyMap,
  cropSquares,
  drawMapCopy,
  readRoof,
  roofField,
  roofOffset,
  seenBounds,
} from "../mapimage.ts";

const VRAM_AT = LAYOUT_BYTES + BLOCK_BYTES;
const CRAM_AT = VRAM_AT + VRAM_BYTES;

/**
 * An invented copy. Every square uses block 1, whose nine tiles all show pattern 1 with palette 0;
 * pattern 1 is filled with colour 1 (pure red), except its first row, which is colour 0 (the backdrop).
 * Colour 2 (pure blue) is the backdrop.
 */
function inventedCopy(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  for (let s = 0; s < 64 * 64; s++) ram[s * 2 + 1] = 1;
  for (let t = 0; t < 9; t++) ram[0x2000 + 18 + t * 2 + 1] = 1;
  const vram = new Uint8Array(0x10000);
  vram.fill(0x11, 32 + 4, 64); // pattern 1, rows 1-7
  const cram = new Uint16Array(64);
  cram[1] = 0x000e; // red 7
  cram[2] = 0x0e00; // blue 7
  return copyMap(ram, vram, cram);
}

const pixel = (rgba: Uint8Array, x: number, y: number, width = MAP_PIXELS) =>
  Array.from(rgba.subarray((y * width + x) * 4, (y * width + x) * 4 + 4));
const RED = [238, 0, 0, 255];
const BLUE = [0, 0, 238, 255];

test("the copy holds the layout, the blocks, video memory and the colours, in that order", () => {
  const ram = new Uint8Array(0x10000);
  ram[0] = 0xa1;
  ram[LAYOUT_BYTES - 1] = 0xa2;
  ram[LAYOUT_BYTES] = 0xee; // just past the layout: not copied
  ram[0x2000] = 0xb1;
  ram[0x2000 + BLOCK_BYTES - 1] = 0xb2;
  const vram = new Uint8Array(0x10000);
  vram[0] = 0xc1;
  vram[0xffff] = 0xc2;
  const cram = new Uint16Array(64);
  cram[0] = 0x0abc;
  cram[63] = 0x0def;
  const copy = copyMap(ram, vram, cram);
  assert.equal(COPY_BYTES, 8192 + 18432 + 65536 + 128);
  assert.equal(CRAM_BYTES, 128);
  assert.equal(copy.length, COPY_BYTES);
  assert.equal(copy[0], 0xa1);
  assert.equal(copy[LAYOUT_BYTES - 1], 0xa2);
  assert.equal(copy[LAYOUT_BYTES], 0xb1);
  assert.equal(copy[LAYOUT_BYTES + BLOCK_BYTES - 1], 0xb2);
  assert.equal(copy[VRAM_AT], 0xc1);
  assert.equal(copy[VRAM_AT + 0xffff], 0xc2);
  assert.deepEqual(Array.from(copy.subarray(CRAM_AT, CRAM_AT + 2)), [0x0a, 0xbc], "colours big-endian");
  assert.deepEqual(Array.from(copy.subarray(COPY_BYTES - 2)), [0x0d, 0xef]);
  assert.equal(copyHash(copy), copyHash(copy.slice()));
  assert.match(copyHash(copy), /^[0-9a-f]{8}$/);
  const other = copy.slice();
  other[5] ^= 1;
  assert.notEqual(copyHash(other), copyHash(copy));
});

test("a square seen is drawn from its tiles; a square not seen is all dark", () => {
  const copy = inventedCopy();
  const seen = new Uint8Array(64 * 64);
  seen[0] = 1; // square (0, 0)
  seen[64 + 2] = 1; // square (2, 1)
  const rgba = drawMapCopy(copy, seen, 2)!;
  assert.equal(rgba.length, MAP_PIXELS * MAP_PIXELS * 4);
  assert.equal(MAP_PIXELS, 1536);
  // Square (0, 0): each tile's first row is the backdrop, the rest the pattern's colour.
  assert.deepEqual(pixel(rgba, 0, 0), BLUE);
  assert.deepEqual(pixel(rgba, 0, 1), RED);
  assert.deepEqual(pixel(rgba, 23, 8), BLUE);
  assert.deepEqual(pixel(rgba, 23, 23), RED);
  assert.deepEqual(pixel(rgba, 2 * 24 + 5, 24 + 5), RED);
  // Square (1, 0), drawn from the same block, was not seen: every pixel is the dark colour.
  for (let y = 0; y < 24; y++) for (let x = 24; x < 48; x++) assert.deepEqual(pixel(rgba, x, y), [10, 12, 18, 255]);
  // So is the far corner.
  assert.deepEqual(pixel(rgba, MAP_PIXELS - 1, MAP_PIXELS - 1), [10, 12, 18, 255]);
});

test("the roof layer is drawn over the map where it is not see-through", () => {
  const ram = new Uint8Array(0x10000);
  for (let s = 0; s < 64 * 64; s++) ram[s * 2 + 1] = 1;
  ram[(32 * 64 + 0) * 2 + 1] = 2; // the roof over square (0, 0): block 2
  ram[(32 * 64 + 1) * 2 + 1] = 0; // over square (1, 0): block 0, all see-through (roof taken off)
  for (let t = 0; t < 9; t++) {
    ram[0x2000 + 18 + t * 2 + 1] = 1;
    ram[0x2000 + 36 + t * 2 + 1] = 2;
  }
  const vram = new Uint8Array(0x10000);
  vram.fill(0x11, 32 + 4, 64); // pattern 1: colour 1, rows 1-7
  vram.fill(0x33, 64 + 16, 96); // pattern 2: colour 3, rows 4-7 only
  const cram = new Uint16Array(64);
  cram[1] = 0x000e;
  cram[3] = 0x00e0; // green 7
  const copy = copyMap(ram, vram, cram);
  const seen = new Uint8Array(64 * 64).fill(1);
  const GREEN = [0, 238, 0, 255];
  const roofed = drawMapCopy(copy, seen, 0, undefined, { dx: 0, dy: 32 })!;
  assert.deepEqual(pixel(roofed, 0, 1), RED); // the map shows through the roof's empty rows
  assert.deepEqual(pixel(roofed, 0, 5), GREEN);
  assert.deepEqual(pixel(roofed, 24, 5), RED); // no roof over square (1, 0)
  assert.deepEqual(pixel(drawMapCopy(copy, seen, 0)!, 0, 5), RED); // without the offset, no roofs
  // The offset comes from the two planes' view corners, when the map is on plane B.
  const r = new Uint8Array(0x10000);
  r[0xa812] = (32 * 24 * 16) >> 8; // plane A's view Y, 32 squares below plane B's (0)
  assert.deepEqual(roofOffset(r), { dx: 0, dy: 32 });
  assert.equal(roofField(roofOffset(r)), "0,32");
  assert.deepEqual(readRoof("0,32"), { dx: 0, dy: 32 });
  assert.equal(readRoof(undefined), null);
  r[0xaf46] = 0xff; // the map on plane A: plane B is a background
  assert.equal(roofOffset(r), null);
});

test("nothing seen draws nothing of the map; the dark colour can be chosen", () => {
  const copy = inventedCopy();
  const rgba = drawMapCopy(copy, null, 0, [1, 2, 3])!;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i] !== 1 || rgba[i + 1] !== 2 || rgba[i + 2] !== 3 || rgba[i + 3] !== 255) assert.fail(`pixel ${i / 4} is not dark`);
  }
  // A mark other than 1 is not "seen".
  const odd = new Uint8Array(64 * 64).fill(2);
  assert.deepEqual(pixel(drawMapCopy(copy, odd)!, 5, 5), [10, 12, 18, 255]);
});

test("a copy of the wrong size draws nothing", () => {
  assert.equal(drawMapCopy(new Uint8Array(COPY_BYTES - 1), null), null);
  assert.equal(drawMapCopy(new Uint8Array(0), new Uint8Array(4096)), null);
});

test("the rectangle of what was seen, with a margin clipped to the map", () => {
  assert.equal(seenBounds(null), null);
  assert.equal(seenBounds(new Uint8Array(4096)), null);
  const seen = new Uint8Array(4096);
  seen[6 * 64 + 5] = 1;
  seen[9 * 64 + 8] = 1;
  assert.deepEqual(seenBounds(seen), { x0: 4, y0: 5, x1: 9, y1: 10 });
  assert.deepEqual(seenBounds(seen, 0), { x0: 5, y0: 6, x1: 8, y1: 9 });
  seen[0] = 1;
  seen[4095] = 1;
  assert.deepEqual(seenBounds(seen, 3), { x0: 0, y0: 0, x1: 63, y1: 63 });
});

test("cutting squares out of a drawn map", () => {
  const copy = inventedCopy();
  const seen = new Uint8Array(4096);
  seen[64 + 2] = 1; // square (2, 1)
  const rgba = drawMapCopy(copy, seen, 2)!;
  const cut = cropSquares(rgba, { x0: 1, y0: 1, x1: 2, y1: 2 });
  assert.equal(cut.width, 48);
  assert.equal(cut.height, 48);
  assert.equal(cut.rgba.length, 48 * 48 * 4);
  assert.deepEqual(pixel(cut.rgba, 0, 0, 48), [10, 12, 18, 255], "square (1, 1): not seen");
  assert.deepEqual(pixel(cut.rgba, 24, 0, 48), BLUE, "square (2, 1)'s first row");
  assert.deepEqual(pixel(cut.rgba, 30, 5, 48), RED);
  assert.deepEqual(pixel(cut.rgba, 30, 30, 48), [10, 12, 18, 255], "square (2, 2): not seen");
  const one = cropSquares(rgba, { x0: 2, y0: 1, x1: 2, y1: 1 });
  assert.equal(one.width * one.height, 24 * 24);
});
