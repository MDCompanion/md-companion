// Phantasy Star II's wide view: the map copy and the object sprite rule, on invented memory only.

import { test } from "node:test";
import assert from "node:assert/strict";
import { BLOCKS, LAYOUT_A, LAYOUT_B, MAP_HEIGHT, MAP_WIDTH, MapCopy } from "../wideview.ts";
import { ObjectSprites, OBJECTS, SPRITE_BUFFER } from "../sprites.ts";

const put16 = (m: Uint8Array, at: number, v: number) => {
  m[at] = (v >> 8) & 0xff;
  m[at + 1] = v & 0xff;
};

test("a cell's entry comes from the layout's block and the block's definition; outside the map it is 0", () => {
  const ram = new Uint8Array(0x10000);
  put16(ram, MAP_WIDTH, 64); // 2 blocks across
  put16(ram, MAP_HEIGHT, 32); // 1 block down
  ram[LAYOUT_A + 1] = 3; // block 1 of plane A's layout is definition 3
  ram[LAYOUT_B] = 2;
  put16(ram, BLOCKS + 3 * 32 + (2 * 4 + 1) * 2, 0x1234); // definition 3, cell row 2, column 1
  put16(ram, BLOCKS + 2 * 32, 0x0567);
  ram[0xf600] = 0x0c;
  const copy = new MapCopy();
  copy.take(ram);
  assert.equal(copy.valid, true);
  assert.equal(copy.tile(0, 4 + 1, 2), 0x1234);
  assert.equal(copy.tile(1, 0, 0), 0x0567);
  assert.equal(copy.tile(0, 8, 0), 0);
  assert.equal(copy.inside(7, 3), true);
  assert.equal(copy.inside(8, 3), false);
  assert.equal(copy.inside(-1, 0), false);
});

test("objects the game left out of its buffer are given; those in it are not; a buffer the rule does not explain gives none", () => {
  const rom = new Uint8Array(0x100);
  // A frame table at $40: frame 0 at offset 4: one piece (y -32, size 7, tile 8, x -8).
  put16(rom, 0x40, 4);
  put16(rom, 0x42, 4);
  rom.set([1, 0xe0, 7, 0, 8, 0xf8], 0x44);
  const ram = new Uint8Array(0x10000);
  const object = (n: number, x: number, y: number) => {
    const a = OBJECTS + n * 64;
    put16(ram, a, 0x16);
    put16(ram, a + 6, 0x40);
    put16(ram, a + 8, 0x2400);
    put16(ram, a + 0x0a, x);
    put16(ram, a + 0x0e, y);
  };
  object(0, 100, 100); // on the picture (camera 0,0)
  object(1, 600, 100); // beyond its right edge
  // The game's buffer holds object 0's piece: y 100-32+128, size 7, tile $2408, x 100-8+128.
  put16(ram, SPRITE_BUFFER, 196);
  ram[SPRITE_BUFFER + 2] = 7;
  put16(ram, SPRITE_BUFFER + 4, 0x2408);
  put16(ram, SPRITE_BUFFER + 6, 220);
  const s = new ObjectSprites(rom);
  s.take(ram, 0, 0);
  assert.equal(s.count, 1);
  assert.deepEqual([...s.entries.subarray(0, 4)], [592, 68, 7, 0x2408]);
  // A sprite in the buffer that no object explains: nothing is given.
  ram[SPRITE_BUFFER + 3] = 1;
  put16(ram, SPRITE_BUFFER + 8, 300);
  put16(ram, SPRITE_BUFFER + 14, 300);
  s.take(ram, 0, 0);
  assert.equal(s.count, 0);
});
