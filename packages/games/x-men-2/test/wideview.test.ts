// X-Men 2: Clone Wars's level maps from made-up work RAM: a block's cell with the plane's tile base,
// mirrored blocks, priority from the layout word, nothing past the map, and which plane holds the
// stage.

import { test } from "node:test";
import assert from "node:assert/strict";
import { PLANES, mapEntry, stagePlane, wholePlane } from "../wideview.ts";

const put16 = (ram: Uint8Array, at: number, v: number) => {
  ram[at] = v >> 8;
  ram[at + 1] = v & 0xff;
};
const put32 = (ram: Uint8Array, at: number, v: number) => {
  put16(ram, at, v >>> 16);
  put16(ram, at + 2, v & 0xffff);
};

/** Plane A: a 2 by 1 block map at $FF1000 (block 1, then block 1 mirrored left to right with priority), definitions at $FF2000. */
function ram(): Uint8Array {
  const r = new Uint8Array(0x10000);
  const a = PLANES[0];
  put32(r, a.map, 0xff1000);
  put32(r, a.defs, 0xff2000);
  put16(r, a.w, 2);
  put16(r, a.h, 1);
  put16(r, a.base, 0x40ac);
  put16(r, 0x1000, 0x0001);
  put16(r, 0x1002, 0x8201);
  for (let i = 0; i < 16; i++) put16(r, 0x2000 + (16 + i) * 2, 0x4000 + i);
  return r;
}

test("a cell is the block's word plus the tile base, low 15 bits, priority from the layout", () => {
  const r = ram();
  const rom = new Uint8Array(0);
  // $4009 + $40AC = $80B5, kept to 15 bits.
  assert.equal(mapEntry(rom, r, 0, 1, 2), 0x00b5);
  // Mirrored: column 1 reads definition column 2 ($400A), mirror bit $800, + $40AC, priority set.
  assert.equal(mapEntry(rom, r, 0, 5, 2), 0x88b6);
  assert.equal(mapEntry(rom, r, 0, 8, 0), -1);
  assert.equal(mapEntry(rom, r, 0, -1, 0), -1);
});

test("the stage is the plane with the bigger map; a one-plane map repeats", () => {
  const r = ram();
  const b = PLANES[1];
  put16(r, b.w, 16);
  put16(r, b.h, 8);
  assert.equal(wholePlane(r, 1), true);
  assert.equal(stagePlane(r), 1);
  put16(r, PLANES[0].w, 112);
  put16(r, PLANES[0].h, 37);
  assert.equal(stagePlane(r), 0);
});

test("a high tile base reverses the priority of the two layout blocks", () => {
  const r = ram();
  put16(r, PLANES[0].base, 0xc0ac);
  const rom = new Uint8Array(0);
  assert.equal(mapEntry(rom, r, 0, 1, 2), 0x80b5);
  assert.equal(mapEntry(rom, r, 0, 5, 2), 0x08b6);
});
