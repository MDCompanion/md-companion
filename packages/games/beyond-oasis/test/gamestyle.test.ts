// Beyond Oasis's look for the second screen: read from a made-up ROM (a stand-in for the game's
// unpacking routine and a made-up palette line, never game data), refused for another build, sent
// once by the watcher and again after a loaded state; the Items and Spirits rows from made-up
// status; and (with a local game file, skipped without it) the real font has its letters and the
// colours are readable.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Genesis } from "../../../machine/src/genesis.ts";
import { GAME_STYLE_EVENT, contrast, styleGlyphs } from "../../shared/gamestyle.ts";
import { BUILDS } from "../builds.ts";
import { ROOM_LEGEND } from "../companion/draw.ts";
import { itemRows, mapReserve, spiritRows } from "../companion/pagepanels.ts";
import { OASIS_PANEL_TEXT } from "../companion/panelstyle.ts";
import { SPIRIT_NOTE } from "../companion/spirits.ts";
import { FONT_BYTES, FONT_PACKED, OASIS_STYLE, PALETTE_AT, UNPACK_AT, oasisStyle, oasisStyleWatch } from "../gamestyle.ts";
import { styleScales } from "../../shared/panelstyle.ts";
import type { StatusView } from "../panels.ts";
import { romOf, stamp } from "./builds.ts";

/** A ROM whose "unpacker" writes `bytes` bytes of $FE (face and outline side by side) and returns, with a palette line of our own. */
function madeUpRom(bytes = FONT_BYTES): Uint8Array {
  const rom = stamp(new Uint8Array(FONT_PACKED + 0x1000));
  // move.w #bytes-1,d0 ; move.b #$FE,(a1)+ ; dbra d0,*-4 ; rts
  rom.set([0x30, 0x3c, (bytes - 1) >> 8, (bytes - 1) & 0xff, 0x12, 0xfc, 0x00, 0xfe, 0x51, 0xc8, 0xff, 0xfa, 0x4e, 0x75], UNPACK_AT);
  const line = [0, 0x008, 0x00c, 0x08e, 0x0ee, 0x800, 0xe00, 0xee0, 0x222, 0x444, 0x666, 0x888, 0xaaa, 0xccc, 0x002, 0xeec];
  for (let i = 0; i < 16; i++) rom.set([line[i] >> 8, line[i] & 0xff], PALETTE_AT + i * 2);
  return rom;
}

test("the look from a made-up ROM: letters by the unpacking routine, colours from the palette line", () => {
  const style = oasisStyle(madeUpRom())!;
  assert.ok(style, "a look was read");
  assert.equal(style.text, "#cceeee", "colour 15 of the line");
  assert.equal(style.back, "#220000", "colour 14 of the line");
  assert.equal(style.accents, "health=#cc0000,spirit=#0000ee,gold=#eeee00");
  const glyphs = styleGlyphs(OASIS_STYLE, style);
  assert.equal(glyphs.length, 0x5e, "one glyph per character from ! to ~");
});

test("another build keeps the Standard look: an unpacker that ends elsewhere, or a line that is not colours", () => {
  assert.equal(oasisStyle(madeUpRom(FONT_BYTES - 32)), null, "one tile short");
  const rom = madeUpRom();
  rom[PALETTE_AT + 6] = 0x1f;
  assert.equal(oasisStyle(rom), null, "a word that is not a colour");
  assert.equal(oasisStyle(new Uint8Array(0x400)), null, "a ROM too small to hold the font");
});

test("the watcher sends the look once, and again after a loaded state", () => {
  const machine = new Genesis(madeUpRom());
  const sent: string[] = [];
  const watch = oasisStyleWatch(machine, { push: (kind) => sent.push(kind) });
  watch.afterFrame();
  watch.afterFrame();
  assert.deepEqual(sent, [GAME_STYLE_EVENT]);
  watch.reset();
  watch.afterFrame();
  assert.equal(sent.length, 2);
});

test("the Sizes on the handheld's bottom screen: nothing under Size 4", () => {
  // The panel page's unit there is 8.13 device pixels (panelUiMm at 1280 x 960).
  const scales = styleScales(8.13, 1, OASIS_PANEL_TEXT);
  assert.equal(scales.body, 4);
  assert.equal(scales.head, 5);
  assert.equal(scales.large, 5);
  assert.equal(OASIS_PANEL_TEXT.small, undefined, "no small print");
});

test("the Items and Spirits rows", () => {
  const status: StatusView = {
    hp: 10,
    hpMax: 20,
    sp: 3,
    spMax: 9,
    spirit: "Second",
    goal: "Visit the king",
    met: ["First", "Second"],
    stones: [2, 5, 0, 0],
    weapons: [
      { name: "BLADE", count: null, chosen: false },
      { name: "BOW", count: 12, chosen: true },
    ],
    items: [{ name: "FRUIT", count: null }],
    keys: [{ name: "KEY", count: 2 }],
    boons: [],
  };
  assert.deepEqual(itemRows(status), { weapons: ["BLADE", "> BOW 12"], items: ["FRUIT", "KEY 2"] });
  assert.deepEqual(spiritRows(status, ["First", "Second", "Third"]), ["First: stone 2", "Second: stone 5, out now", "Third: not met"]);
});

for (const build of BUILDS) {
  const rom = romOf(build);
  test(`${build.version}: the real font has every letter and digit drawn, white on black that reads`, {
    skip: rom ? false : "this version is not here",
  }, () => {
    const style = oasisStyle(rom!)!;
    const glyphs = styleGlyphs(OASIS_STYLE, style);
    assert.equal(glyphs.length, 0x5e);
    assert.ok(contrast(style.text, style.back) >= 7, "text on back");
    assert.match(style.accents ?? "", /^health=#[0-9a-f]{6},spirit=#[0-9a-f]{6},gold=#[0-9a-f]{6}$/);
    // The apostrophe is a short mark at the top, never one of the accented letters.
    const mark = Array.from(glyphs.find((g) => g.char === 0x27)!.rows);
    assert.ok(mark[0] || mark[1]);
    assert.deepEqual(mark.slice(4), [0, 0, 0, 0]);
  });

  // Some fonts draw an accented letter in place of a sign: the panels' own lines keep to signs that look the same everywhere.
  test(`${build.version}: the map's key and the spirits' line are drawn with the signs meant`, {
    skip: rom && romOf(BUILDS[0]) ? false : "this version or the US one is not here",
  }, () => {
    const drawn = (file: Uint8Array) =>
      new Map(styleGlyphs(OASIS_STYLE, oasisStyle(file)!).map((g) => [g.char, Array.from(g.rows).join()]));
    const here = drawn(rom!);
    const us = drawn(romOf(BUILDS[0])!);
    for (const ch of new Set((ROOM_LEGEND + SPIRIT_NOTE).replace(/[A-Za-z0-9 ]/g, "")))
      assert.equal(here.get(ch.charCodeAt(0)), us.get(ch.charCodeAt(0)), `the sign ${ch}`);
  });
}

test("the Map panel keeps room for the caption and legend as tall as they are drawn", () => {
  const box = (height: number) => ({ getBoundingClientRect: () => ({ height }) }) as Element;
  // One line each in Standard; the Game look's letters wrap the legend to two.
  assert.equal(mapReserve(box(22), box(22), 4), 22 + 22 + 12);
  assert.equal(mapReserve(box(24), box(48), 4), 24 + 48 + 12);
});
