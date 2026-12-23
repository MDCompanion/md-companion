// "Second screen theme: Game" for Phantasy Star II: the window font at the codes the party's names
// are kept in, and a box of nine named tiles (no mirroring) on plane A. Made-up tiles and colours only.

import assert from "node:assert/strict";
import { test } from "node:test";
import { base64ToBytes } from "../../shared/artmap.ts";
import { readGameStyle, styleGlyphs } from "../../shared/gamestyle.ts";
import { PS2_STYLE } from "../gamestyle.ts";

const PLANE_A = 0xc000;

function fillTile(vram: Uint8Array, tile: number, colour: (x: number, y: number) => number) {
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x += 2) vram[tile * 32 + y * 4 + (x >> 1)] = (colour(x, y) << 4) | colour(x + 1, y);
}

function vdpWith(box: boolean) {
  const vram = new Uint8Array(0x10000);
  const cram = new Uint16Array(64);
  const reg = new Uint8Array(32);
  reg[2] = PLANE_A >> 10;
  reg[4] = 0xe000 >> 13;
  reg[16] = 1; // 64 x 32 cells
  cram[1] = 0xeee; // text
  cram[11] = 0x800; // back
  // Every code: back colour, with a made-up stroke on row 3 for each code that is a character.
  for (let code = 0; code <= PS2_STYLE.lastCode; code++)
    fillTile(vram, PS2_STYLE.fontTile + code, (x, y) => (PS2_STYLE.charOf(code) && y === 3 && x >= 1 && x <= 3 ? 1 : 11));
  const nine = PS2_STYLE.frameTiles!;
  for (const [i, t] of nine.entries()) if (i !== 4) fillTile(vram, t, () => 5);
  if (box) {
    const put = (x: number, y: number, tile: number) => {
      vram[PLANE_A + 2 * (y * 64 + x)] = tile >> 8;
      vram[PLANE_A + 2 * (y * 64 + x) + 1] = tile & 255;
    };
    for (let y = 21; y <= 26; y++)
      for (let x = 1; x <= 8; x++) put(x, y, nine[(y === 21 ? 0 : y === 26 ? 2 : 1) * 3 + (x === 1 ? 0 : x === 8 ? 2 : 1)]!);
  }
  return { vram, cram, reg };
}

test("Phantasy Star II's style: capitals, small letters and digits at the name codes; the box is found by its named tiles", () => {
  assert.equal(readGameStyle(PS2_STYLE, vdpWith(false)), null, "no box on screen: no style");
  const style = readGameStyle(PS2_STYLE, vdpWith(true));
  assert.ok(style);
  assert.equal(style.text, "#eeeeee");
  assert.equal(style.back, "#000088");
  const chars = String.fromCodePoint(...styleGlyphs(PS2_STYLE, style).map((g) => g.char));
  assert.ok(chars.includes("ABC") && chars.includes("XYZabc") && chars.includes("xyz"), chars);
  assert.ok(chars.includes("0123456789"));
  for (const mark of ",.?!'/-") assert.ok(chars.includes(mark), mark);
  const rows = base64ToBytes(style.glyphs)!;
  assert.equal(rows[(0x27 - 1) * 8 + 3], 0b01110000, "A's made-up stroke");
  const frame = base64ToBytes(style.frame)!;
  assert.equal(frame[0], 5, "the corner tile's colour");
  assert.equal(frame[8 * 24 + 8], 11, "the fill (the space) in the middle");
});

test("Phantasy Star II's style: a portrait in the tiles before the space does not change the style", () => {
  const vdp = vdpWith(true);
  const before = readGameStyle(PS2_STYLE, vdp);
  // The battle bar's portraits use the tiles from the font's code 0 up to the space.
  fillTile(vdp.vram, PS2_STYLE.fontTile + 3, () => 7);
  assert.ok(before);
  assert.deepEqual(readGameStyle(PS2_STYLE, vdp), before);
});
