// Phantasy Star III's sprite rule, on invented memory. The running game is checked by
// phantasy-star-4/tools/widecheck.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import { ObjectSprites, SpriteProof, proveSprites, SPRITE_BUFFER } from "../sprites.ts";

const put16 = (m: Uint8Array, at: number, v: number) => {
  m[at] = (v >> 8) & 0xff;
  m[at + 1] = v & 0xff;
};

function setup(): { rom: Uint8Array; ram: Uint8Array } {
  const rom = new Uint8Array(0x80);
  // One piece: y -32, x -8, size 7, tile $00C0.
  rom.set([0xe0, 0xf8, 7, 0, 0x00, 0xc0], 0x40);
  const ram = new Uint8Array(0x10000);
  const a = 0xc080;
  ram[a] = 0xc0;
  put16(ram, a + 0x12, 0x40);
  put16(ram, a + 0x14, 0x4000);
  put16(ram, a + 0x1a, 200);
  put16(ram, a + 0x1c, 180);
  // The buffer holds that piece: y 148, size 7, attr $40C0, x 192.
  put16(ram, SPRITE_BUFFER, 148);
  ram[SPRITE_BUFFER + 2] = 7;
  put16(ram, SPRITE_BUFFER + 4, 0x40c0);
  put16(ram, SPRITE_BUFFER + 6, 192);
  return { rom, ram };
}

test("the arithmetic reproduces the one sprite the buffer holds", () => {
  const { rom, ram } = setup();
  const proof = proveSprites(ram, rom);
  assert.equal(proof.buffer, 1);
  assert.equal(proof.matched, 1);
  assert.equal(proof.kept, 1);
  assert.equal(proof.keptInTable, 1);
});

test("a buffer the builder did not refresh still counts as explained by the previous pieces", () => {
  const { rom, ram } = setup();
  const proof = new SpriteProof();
  const first = proof.frame(ram, rom);
  assert.equal(first.matched, first.buffer);
  // The object moves; the buffer is left as it was.
  put16(ram, 0xc080 + 0x1a, 400);
  const second = proof.frame(ram, rom);
  assert.equal(second.buffer, 1);
  assert.equal(second.matched, 1);
});

test("an object the game marked off-screen is added, and a buffer it cannot explain adds nothing", () => {
  const { rom, ram } = setup();
  const off = 0xc300;
  ram[off] = 0xe0; // bit 5 set
  put16(ram, off + 0x12, 0x40);
  put16(ram, off + 0x14, 0x4000);
  put16(ram, off + 0x1a, 400);
  put16(ram, off + 0x1c, 180);
  const sprites = new ObjectSprites(rom);
  sprites.take(ram, 0, 0);
  assert.equal(sprites.count, 1);
  assert.equal(sprites.entries[0], 400 - 8 - 128);
  assert.equal(sprites.entries[1], 180 - 32 - 128);
  assert.equal(sprites.entries[2], 7);
  assert.equal(sprites.entries[3], 0x40c0);
  // A sprite in the buffer that no object explains, and the previous table does not explain it either.
  put16(ram, SPRITE_BUFFER + 8, 300);
  ram[SPRITE_BUFFER + 3] = 1;
  ram[SPRITE_BUFFER + 10] = 7;
  put16(ram, SPRITE_BUFFER + 12, 0x1111);
  put16(ram, SPRITE_BUFFER + 14, 300);
  sprites.take(ram, 0, 0);
  assert.equal(sprites.count, 0);
});
