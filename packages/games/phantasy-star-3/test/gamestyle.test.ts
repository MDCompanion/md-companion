// "Second screen theme: Game" for Phantasy Star III: the window font at ASCII codes, the field's
// rounded boxes on plane A (one corner tile mirrored with the flip bits) and the battle's boxes on
// the window plane (named tiles, mirrored left to right only). Made-up tiles and colours only.

import assert from "node:assert/strict";
import { test } from "node:test";
import { base64ToBytes } from "../../shared/artmap.ts";
import { readGameStyle, styleGlyphs } from "../../shared/gamestyle.ts";
import { PS3_BATTLE_STYLE, PS3_STYLE, ps3Style } from "../gamestyle.ts";

const PLANE_A = 0xc000;
const WINDOW = 0xb000;
const CORNER = 0x9b;

function fillTile(vram: Uint8Array, tile: number, colour: (x: number, y: number) => number) {
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x += 2) vram[tile * 32 + y * 4 + (x >> 1)] = (colour(x, y) << 4) | colour(x + 1, y);
}

function vdpWith(box: "field" | "battle" | "none") {
  const vram = new Uint8Array(0x10000);
  const cram = new Uint16Array(64);
  const reg = new Uint8Array(32);
  reg[2] = PLANE_A >> 10;
  reg[3] = WINDOW >> 10;
  reg[4] = 0xe000 >> 13;
  reg[12] = 0x81; // 40 cells wide: a window plane of 64 x 32
  reg[16] = 0x11; // 64 x 64 cells
  cram[1] = 0xcee; // text
  cram[2] = box === "battle" ? 0x420 : 0x444; // back
  cram[3] = 0x0ee; // edge
  for (let code = 0; code <= PS3_STYLE.lastCode; code++)
    fillTile(vram, code, (x, y) => (PS3_STYLE.charOf(code) && y === 3 && x >= 2 && x <= 4 ? 1 : 2));
  fillTile(vram, CORNER, (x, y) => (x + y < 3 ? 0 : 3));
  for (const t of PS3_BATTLE_STYLE.frameTiles!) if ((t & 0x7ff) !== 0x1f) fillTile(vram, t & 0x7ff, () => 3);
  const put = (base: number, w: number, x: number, y: number, entry: number) => {
    vram[base + 2 * (y * w + x)] = entry >> 8;
    vram[base + 2 * (y * w + x) + 1] = entry & 255;
  };
  if (box === "field") {
    // A 10 x 6 box at (15, 1): the corner mirrored at each end, the rest the fill.
    for (let y = 1; y <= 6; y++)
      for (let x = 15; x <= 24; x++) {
        const edgeX = x === 15 || x === 24;
        const edgeY = y === 1 || y === 6;
        put(PLANE_A, 64, x, y, edgeX && edgeY ? CORNER | (x === 24 ? 0x800 : 0) | (y === 6 ? 0x1000 : 0) : 0x1f);
      }
  }
  if (box === "battle") {
    reg[18] = 0x93; // the window plane from row 19 down
    const nine = PS3_BATTLE_STYLE.frameTiles!;
    for (let y = 19; y <= 26; y++)
      for (let x = 3; x <= 30; x++) put(WINDOW, 64, x, y, nine[(y === 19 ? 0 : y === 26 ? 2 : 1) * 3 + (x === 3 ? 0 : x === 30 ? 2 : 1)]!);
  }
  return { vram, cram, reg };
}

test("Phantasy Star III's style: ASCII letters, digits and marks; the field's box found by its mirrored corner", () => {
  assert.equal(readGameStyle(ps3Style({ vdp: vdpWith("none") } as never), vdpWith("none")), null, "no box on screen: no style");
  const vdp = vdpWith("field");
  const facts = ps3Style({ vdp } as never);
  assert.equal(facts, PS3_STYLE);
  const style = readGameStyle(facts, vdp);
  assert.ok(style);
  assert.equal(style.back, "#444444");
  const chars = String.fromCodePoint(...styleGlyphs(PS3_STYLE, style).map((g) => g.char));
  for (const part of ["0123456789", "ABC", "XYZ", "abc", "xyz", "?", "!", "'", ",", "."]) assert.ok(chars.includes(part), part);
  assert.equal(base64ToBytes(style.glyphs)![(0x41 - 1) * 8 + 3], 0b00111000, "A's made-up stroke");
  assert.equal(base64ToBytes(style.frame)![0], 0, "the corner's cut-away pixel");
});

test("Phantasy Star III's style: in battle the box is found on the window plane by its named tiles", () => {
  const vdp = vdpWith("battle");
  const facts = ps3Style({ vdp } as never);
  assert.equal(facts, PS3_BATTLE_STYLE);
  const style = readGameStyle(facts, vdp);
  assert.ok(style);
  assert.equal(style.back, "#002244");
  const frame = base64ToBytes(style.frame)!;
  assert.equal(frame[0], 3, "the corner's colour");
  assert.equal(frame[8 * 24 + 8], 2, "the fill in the middle");
  // Without the window plane shown, the same cells are not looked at.
  vdp.reg[18] = 0;
  assert.equal(readGameStyle(PS3_BATTLE_STYLE, vdp), null);
});
