// "Second screen theme: Game" for Shining in the Darkness: the window font at the codes the party's
// names are kept in (capitals, digits, marks), drawn in colour 1 over see-through pixels, and a
// mirrored box of three named tiles on plane A. Made-up tiles and colours only.

import assert from "node:assert/strict";
import { test } from "node:test";
import { base64ToBytes } from "../../shared/artmap.ts";
import { readGameStyle, styleGlyphs } from "../../shared/gamestyle.ts";
import { SITD_STYLE } from "../gamestyle.ts";

const PLANE_A = 0xe000;

function fillTile(vram: Uint8Array, tile: number, colour: (x: number, y: number) => number) {
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x += 2) vram[tile * 32 + y * 4 + (x >> 1)] = (colour(x, y) << 4) | colour(x + 1, y);
}

function vdpWith(box: boolean) {
  const vram = new Uint8Array(0x10000);
  const cram = new Uint16Array(64);
  const reg = new Uint8Array(32);
  reg[2] = PLANE_A >> 10;
  reg[4] = PLANE_A >> 13;
  reg[16] = 0x10; // 32 x 64 cells
  cram[2 * 16 + 1] = 0xeee; // text, line 2
  cram[2 * 16 + 15] = 0xe00; // the windows' blue, line 2
  for (let code = 1; code <= SITD_STYLE.lastCode; code++)
    fillTile(vram, code, (x, y) => (SITD_STYLE.charOf(code) && y === 3 && x >= 1 && x <= 3 ? 1 : 0));
  for (const t of [0x8d, 0x8e, 0x8f]) fillTile(vram, t, (x) => (x === 1 ? 2 : 0));
  if (box) {
    const put = (x: number, y: number, entry: number) => {
      vram[PLANE_A + 2 * (y * 32 + x)] = entry >> 8;
      vram[PLANE_A + 2 * (y * 32 + x) + 1] = entry & 255;
    };
    const line = 0x4000;
    const nine = SITD_STYLE.frameTiles!;
    for (let y = 1; y <= 5; y++)
      for (let x = 11; x <= 19; x++) put(x, y, line | nine[(y === 1 ? 0 : y === 5 ? 2 : 1) * 3 + (x === 11 ? 0 : x === 19 ? 2 : 1)]!);
  }
  return { vram, cram, reg };
}

test("Shining in the Darkness's style: capitals, digits and marks at the name codes; the box is found by its named tiles", () => {
  assert.equal(readGameStyle(SITD_STYLE, vdpWith(false)), null, "no box on screen: no style");
  const style = readGameStyle(SITD_STYLE, vdpWith(true));
  assert.ok(style);
  assert.equal(style.text, "#eeeeee");
  assert.equal(style.back, "#0000ee");
  assert.equal(style.accents, "screen=#000000,window=#0000ee");
  const chars = String.fromCodePoint(...styleGlyphs(SITD_STYLE, style).map((g) => g.char));
  assert.ok(chars.includes("ABCDEFGHIJKLMNOPQRSTUVWXYZ"), chars);
  assert.ok(chars.includes("0123456789"));
  assert.ok(!/[a-z]/.test(chars), "no small letters: the font has none");
  for (const mark of "',!?-/") assert.ok(chars.includes(mark), mark);
  assert.equal(base64ToBytes(style.glyphs)![(0x25 - 1) * 8 + 3], 0b01110000, "A's made-up stroke");
});
