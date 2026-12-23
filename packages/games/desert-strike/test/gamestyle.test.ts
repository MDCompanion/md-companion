// "Second screen theme: Game" for Desert Strike: letters drawn in a face colour, a lit edge and a
// drop shadow, and a box of nine named tiles (no mirroring) on plane B. Made-up tiles and colours only.

import assert from "node:assert/strict";
import { test } from "node:test";
import { base64ToBytes } from "../../shared/artmap.ts";
import { readGameStyle } from "../../shared/gamestyle.ts";
import { DESERT_STYLE } from "../gamestyle.ts";

const PLANE_B = 0xe000;

function fillTile(vram: Uint8Array, tile: number, colour: (x: number, y: number) => number) {
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x += 2) vram[tile * 32 + y * 4 + (x >> 1)] = (colour(x, y) << 4) | colour(x + 1, y);
}

function vdpWith(box: boolean) {
  const vram = new Uint8Array(0x10000);
  const cram = new Uint16Array(64);
  const reg = new Uint8Array(32);
  reg[2] = 0xc000 >> 10;
  reg[4] = PLANE_B >> 13;
  reg[16] = 1; // 64 x 32 cells
  cram[2] = 0x020; // back
  cram[6] = 0xeee; // text
  // Every letter: face on row 2 (x 1-3), lit edge at x 4, shadow under it on row 3.
  for (let code = 1; code <= DESERT_STYLE.lastCode; code++)
    fillTile(vram, DESERT_STYLE.fontTile + code, (x, y) => (y === 2 && x >= 1 && x <= 3 ? 6 : y === 2 && x === 4 ? 7 : y === 3 ? 8 : 0));
  const nine = DESERT_STYLE.frameTiles!;
  for (const [i, t] of nine.entries()) fillTile(vram, t, () => (i === 4 ? 2 : 1));
  if (box) {
    // A 5 x 4 box at (3, 2): corners, edges and fill as laid out on the pause screen.
    const put = (x: number, y: number, tile: number) => {
      vram[PLANE_B + 2 * (y * 64 + x)] = tile >> 8;
      vram[PLANE_B + 2 * (y * 64 + x) + 1] = tile & 255;
    };
    for (let y = 2; y <= 5; y++) {
      for (let x = 3; x <= 7; x++) {
        const col = x === 3 ? 0 : x === 7 ? 2 : 1;
        const row = y === 2 ? 0 : y === 5 ? 2 : 1;
        put(x, y, nine[row * 3 + col]!);
      }
    }
  }
  return { vram, cram, reg };
}

test("Desert Strike's style: the face and lit edge make the letter, the shadow does not; the box is found by its named tiles", () => {
  assert.equal(readGameStyle(DESERT_STYLE, vdpWith(false)), null, "no box on screen: no style");
  const style = readGameStyle(DESERT_STYLE, vdpWith(true));
  assert.ok(style);
  const rows = base64ToBytes(style.glyphs)!;
  assert.deepEqual([...rows.subarray(0, 8)], [0, 0, 0b01111000, 0, 0, 0, 0, 0], "row 2: face and edge lit; row 3 (shadow) not");
  assert.equal(style.back, "#002200");
  assert.equal(style.text, "#eeeeee");
  const frame = base64ToBytes(style.frame)!;
  assert.equal(frame[0], 1, "the corner tile's colour");
  assert.equal(frame[8 * 24 + 8], 2, "the fill tile's colour in the middle");
  // The game's named colours come from the palette lines it draws them with.
  assert.match(style.accents!, /^value=#[0-9a-f]{6},alert=#[0-9a-f]{6},caution=#[0-9a-f]{6},story=#[0-9a-f]{6},screen=#[0-9a-f]{6}$/);
});

test("Desert Strike's style: a letter tile with any other colour is not the font", () => {
  const vdp = vdpWith(true);
  vdp.vram[(DESERT_STYLE.fontTile + 1) * 32] = 0x55;
  assert.equal(readGameStyle(DESERT_STYLE, vdp), null);
});

test("Desert Strike's style: a tile of a code with no character does not change the style", () => {
  const vdp = vdpWith(true);
  const before = readGameStyle(DESERT_STYLE, vdp);
  // Code 39 is not a letter; the game changes that tile from one pause to the next.
  vdp.vram[(DESERT_STYLE.fontTile + 39) * 32] ^= 0x66;
  assert.ok(before);
  assert.deepEqual(readGameStyle(DESERT_STYLE, vdp), before);
});
