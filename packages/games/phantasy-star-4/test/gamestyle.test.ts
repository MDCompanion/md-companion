// "Second screen theme: Game": the window font, colours and frame read from video and colour memory,
// and the font file made from them. Made-up tiles and colours only (no game data).

import assert from "node:assert/strict";
import { test } from "node:test";
import { contrast, findFrame, readGameStyle, styleGlyphs } from "../../shared/gamestyle.ts";
import { buildPixelFont } from "../../shared/pixelfont.ts";
import { base64ToBytes } from "../../shared/artmap.ts";
import { PS4_STYLE } from "../gamestyle.ts";

const PLANE_A = 0xc000;
const CORNER = 0x10;
const EDGE = 0x11;
const SIDE = 0x12;
const FILL = 0x13;

function fillTile(vram: Uint8Array, tile: number, colour: (x: number, y: number) => number) {
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x += 2) vram[tile * 32 + y * 4 + (x >> 1)] = (colour(x, y) << 4) | colour(x + 1, y);
}

/** A console with the font (a bar `width` pixels wide on row 3 of every letter) and, if asked, a window on plane A. */
function vdpWith(width: number, window: boolean) {
  const vram = new Uint8Array(0x10000);
  const reg = new Uint8Array(32);
  reg[2] = PLANE_A >> 10;
  reg[16] = 1; // 64 x 32 cells
  for (let code = 1; code <= 85; code++) fillTile(vram, 0x680 + code, (x, y) => (y === 3 && x >= 1 && x <= width ? 15 : 14));
  fillTile(vram, CORNER, (x, y) => (x === 0 || y === 0 ? 3 : 14));
  fillTile(vram, EDGE, (_x, y) => (y === 0 ? 3 : 14));
  fillTile(vram, SIDE, (x) => (x === 0 ? 2 : 14));
  fillTile(vram, FILL, () => 14);
  const put = (x: number, y: number, entry: number) => {
    vram[PLANE_A + 2 * (y * 64 + x)] = entry >> 8;
    vram[PLANE_A + 2 * (y * 64 + x) + 1] = entry & 255;
  };
  if (window) {
    // Palette line 2 (bits 13-14), corners mirrored by the flip bits, a 4 x 3 inside.
    const line = 2 << 13;
    for (let x = 4; x <= 9; x++) for (let y = 2; y <= 6; y++) put(x, y, line | FILL);
    for (let x = 5; x <= 8; x++) {
      put(x, 2, line | EDGE);
      put(x, 6, line | 0x1000 | EDGE);
    }
    for (let y = 3; y <= 5; y++) {
      put(4, y, line | SIDE);
      put(9, y, line | 0x800 | SIDE);
    }
    put(4, 2, line | CORNER);
    put(9, 2, line | 0x800 | CORNER);
    put(4, 6, line | 0x1000 | CORNER);
    put(9, 6, line | 0x1800 | CORNER);
  }
  const cram = new Uint16Array(64);
  cram[32 + 2] = 0xaaa;
  cram[32 + 3] = 0x666;
  cram[32 + 14] = 0x620;
  cram[32 + 15] = 0xeee;
  return { vram, cram, reg };
}

test("a window with mirrored corners is found on the plane, with its palette line and fill", () => {
  const frame = findFrame(vdpWith(3, true));
  assert.ok(frame);
  assert.equal(frame.line, 2);
  assert.deepEqual(
    frame.nine.map((e) => (e & 0x7ff).toString(16)),
    ["10", "11", "10", "12", "13", "12", "10", "11", "10"],
  );
  assert.equal(findFrame(vdpWith(3, false)), null);
});

test("the style is read only while a window is open and the font is in video memory", () => {
  const style = readGameStyle(PS4_STYLE, vdpWith(3, true));
  assert.ok(style);
  assert.deepEqual([style.back, style.text], ["#002266", "#eeeeee"]);
  assert.equal(style.palette.split(",")[2], "#aaaaaa");
  const frame = base64ToBytes(style.frame)!;
  // The nine-slice: the top-right corner is the corner tile mirrored, so its right column is the dark edge.
  assert.equal(frame[0], 3);
  assert.equal(frame[23], 3);
  assert.equal(frame[12 * 24 + 12], 14);
  const glyphs = styleGlyphs(PS4_STYLE, style);
  assert.equal(glyphs.length, 26 + 26 + 10 + 7);
  assert.deepEqual(Array.from(glyphs.find((g) => g.char === 65)!.rows), [0, 0, 0, 0x70, 0, 0, 0, 0]);
  assert.equal(readGameStyle(PS4_STYLE, vdpWith(3, false)), null);
  const noFont = vdpWith(3, true);
  noFont.vram.fill(0, 0x681 * 32, 0x6d5 * 32);
  assert.equal(readGameStyle(PS4_STYLE, noFont), null);
});

test("the window's text reads well on its back", () => {
  assert.ok(contrast("#eeeeee", "#002266") > 7);
  assert.equal(Math.round(contrast("#000000", "#ffffff")), 21);
});

test("the font file sums to the TrueType magic and letters start at their first lit column", () => {
  const style = readGameStyle(PS4_STYLE, vdpWith(3, true))!;
  const font = buildPixelFont("Test", styleGlyphs(PS4_STYLE, style));
  let sum = 0;
  for (let i = 0; i < font.length; i += 4)
    sum = (sum + ((font[i]! << 24) | (font[i + 1]! << 16) | (font[i + 2]! << 8) | font[i + 3]!)) >>> 0;
  assert.equal(sum, 0xb1b0afba);
  const view = new DataView(font.buffer);
  const tables = new Map<string, number>();
  for (let t = 0; t < view.getUint16(4); t++) {
    const at = 12 + t * 16;
    tables.set(String.fromCharCode(...font.subarray(at, at + 4)), view.getUint32(at + 8));
  }
  assert.equal(tables.size, 10);
  // hmtx: .notdef, space, then ! ' ( ) + , - . / (brackets, + and / drawn here: the font has none), the digits, : ? and "A".
  const hmtx = tables.get("hmtx")!;
  const metrics = (i: number) => [view.getUint16(hmtx + i * 4), view.getInt16(hmtx + i * 4 + 2)];
  assert.deepEqual(metrics(1), [400, 0]);
  assert.deepEqual(metrics(23), [400, 0]); // a 3-pixel bar moved to column 0, plus one pixel
  assert.deepEqual(metrics(11), [500, 100]); // "0": the widest digit's advance, left where it is
});
