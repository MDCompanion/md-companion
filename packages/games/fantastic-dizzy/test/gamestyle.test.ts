// Fantastic Dizzy's Game theme (gamestyle.ts): letters two tiles tall from the text font through the
// game's own character table, the status bar's figures as digits, and the panels' Sizes. Made-up
// tiles and a made-up table first (never game data); then, with the ROM in the library (skipped
// without it), the look read by the watcher's hidden console from power-on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { CHAR_TABLE, FIGURES_TILE, dizzyStyle, readDizzyStyle, styleWatch } from "../gamestyle.ts";
import { type GameStyleView, contrast, styleGlyphs } from "../../shared/gamestyle.ts";
import { buildPixelFont } from "../../shared/pixelfont.ts";
import { lookFits, styleScales } from "../../shared/panelstyle.ts";
import { text } from "../companion/panelstyle.ts";

const BASE = 0x113;

/** A made-up table (letters from 0 and 40, "," "." "!" "'" from 26, "?" at 66), font and figures. */
function madeUp() {
  const rom = new Uint8Array(0x6000);
  for (let c = 0; c < 26; c++) [rom[CHAR_TABLE + 0x41 + c - 0x20], rom[CHAR_TABLE + 0x61 + c - 0x20]] = [40 + c, c];
  [...",.!'"].forEach((ch, i) => {
    rom[CHAR_TABLE + ch.charCodeAt(0) - 0x20] = 26 + i;
  });
  rom[CHAR_TABLE + 0x3f - 0x20] = 66;
  const vram = new Uint8Array(65536);
  // Every glyph's upper half: one dark pixel (3) and an edge pixel (4) in its first row, the rest see-through.
  for (let g = 0; g < 80; g++) vram[(BASE + g + (g >= 40 ? 40 : 0)) * 32] = 0x34;
  // A descender for "g" (glyph 6): the lower half's top row.
  vram[(BASE + 6 + 40) * 32] = 0x33;
  const figures = new Uint8Array(65536);
  // Each figure: colour 3 then its black plate (7) in the first row.
  for (let d = 0; d < 10; d++) figures[(FIGURES_TILE + d) * 32] = 0x37;
  const cram = new Uint16Array(64);
  cram[16 + 3] = 0x026; // dark brown letters
  cram[16 + 4] = 0x048;
  cram[16 + 6] = 0x06a; // the item boxes
  cram[16 + 9] = 0x6ac; // the parchment's lightest tan
  return { rom, text: { vram, cram, base: BASE }, figures };
}

test("letters two tiles tall, the status bar's figures and the game's apostrophe for the curly one", () => {
  const { rom, text: t, figures } = madeUp();
  assert.equal(readDizzyStyle(rom, { ...t, base: 0 }, figures), null, "no text screen has loaded the font");
  const look = readDizzyStyle(rom, t, figures)!;
  assert.ok(look);
  assert.deepEqual([look.text, look.back, look.accents], ["#662200", "#ccaa66", "box=#aa6600"]);
  assert.ok(contrast(look.text, look.back) >= 4.5 && lookFits(look, text));
  const glyphs = new Map(styleGlyphs(dizzyStyle, look).map((g) => [String.fromCharCode(g.char), g.rows]));
  assert.equal(glyphs.size, 26 * 2 + 5 + 10 + 1);
  assert.equal(glyphs.get("A")!.length, 16);
  assert.equal(glyphs.get("A")![0], 0b11000000, "the dark pixel and its edge");
  assert.equal(glyphs.get("g")![8], 0b11000000, "the descender, under the baseline");
  assert.equal(glyphs.get("7")![0], 0, "a figure sits a row lower");
  assert.equal(glyphs.get("7")![1], 0b10000000, "its colour 3 only, not the black plate");
  assert.deepEqual(Array.from(glyphs.get("’")!), Array.from(glyphs.get("'")!));
  // Another ROM keeps no such table: no look rather than wrong letters.
  rom[CHAR_TABLE + 0x41 - 0x20] = 0;
  assert.equal(readDizzyStyle(rom, t, figures), null);
});

test("a font of letters two tiles tall reaches under the baseline; an 8 x 8 one keeps its descent", () => {
  const descent = (font: Uint8Array) => {
    const view = new DataView(font.buffer);
    for (let i = 0; i < view.getUint16(4); i++) {
      const at = 12 + 16 * i;
      if (String.fromCharCode(...font.subarray(at, at + 4)) === "hhea") return -view.getInt16(view.getUint32(at + 8) + 6);
    }
    return NaN;
  };
  const tall = new Uint8Array(16);
  tall[10] = 0x80;
  assert.equal(descent(buildPixelFont("Tall", [{ char: 0x67, rows: tall }])), 300);
  assert.equal(descent(buildPixelFont("Short", [{ char: 0x67, rows: new Uint8Array(8).fill(0x80) }])), 200);
});

test("the panels' Sizes on the Duo: body 4, headings and figures 5, small print 3", () => {
  const scale = styleScales(8.13, 1, text);
  assert.deepEqual([scale.body, scale.head, scale.large, scale.small], [4, 5, 5, 3]);
});

const found = findGames().find((g) => g.known.game.id === "fantastic-dizzy");
test("the watcher's hidden console reads every letter and figure from power-on", { skip: !found && "no ROM" }, () => {
  const m = new Genesis(new Uint8Array(readFileSync(found!.path)), { sound: false });
  let look: GameStyleView | null = null;
  const watch = styleWatch(m, { push: (_kind: string, fields: unknown) => (look = fields as GameStyleView) } as never);
  for (let i = 0; i < 1300 && !look; i++) {
    m.runFrame();
    watch.afterFrame();
  }
  assert.ok(look, "a look within 1,300 frames");
  const chars = styleGlyphs(dizzyStyle, look!)
    .map((g) => String.fromCharCode(g.char))
    .join("");
  assert.equal(chars, "!',.0123456789?ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz’");
  assert.ok(lookFits(look!, text));
});
