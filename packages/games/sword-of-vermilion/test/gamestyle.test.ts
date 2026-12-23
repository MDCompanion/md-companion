// All synthetic tiles here are simple strokes. The separate run uses the
// player's own cartridge, and never saves a picture or font.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { captureLook, capitalRows, duoScales } from "../../../../tools/dev/styleguide.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { readGameStyle, contrast, GAME_STYLE_EVENT } from "../../shared/gamestyle.ts";
import { lookFits } from "../../shared/panelstyle.ts";
import { base64ToBytes } from "../../shared/artmap.ts";
import { game } from "../module.ts";
import { SOV_STYLE } from "../gamestyle.ts";
import { STYLE_GUIDE } from "../companion/styleguide.ts";
import { SOV_TEXT } from "../companion/panelstyle.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import { openCompanion } from "../companion.ts";

test("the menu needs its nine tiles, ASCII letters and a readable palette, excluding shadows", () => {
  const vram = new Uint8Array(65536),
    cram = new Uint16Array(64),
    reg = new Uint8Array(32);
  const vdp = { vram, cram, reg };
  reg[2] = 48;
  cram[3] = 0x600;
  cram[15] = 0xeee;
  for (let c = 33; c < 123; c++) {
    const start = (0x4c0 + c) * 32;
    vram.fill(0x33, start, start + 32);
    vram[start] = 0xf4;
  }
  assert.equal(readGameStyle(SOV_STYLE, vdp), null);
  for (let i = 0; i < 9; i++) {
    const at = 0xc000 + Math.floor(i / 3) * 64 + (i % 3) * 2;
    vram[at] = 5;
    vram[at + 1] = 0xa0 + i;
  }
  const style = readGameStyle(SOV_STYLE, vdp)!;
  const pixels = base64ToBytes(style.glyphs)!;
  for (const ch of "Az09+-./?()") assert.equal(pixels[(ch.charCodeAt(0) - 1) * 8], 128);
  for (const ch of "$#@%") assert.equal(SOV_STYLE.charOf(ch.charCodeAt(0)), "");
  assert.ok(lookFits(style, SOV_TEXT));
  assert.ok(!lookFits({ ...style, text: "#222222" }, SOV_TEXT));
  assert.ok(!lookFits({ ...style, back: "#eeeeee" }, SOV_TEXT));
  vram[0x501 * 32] = 0x77;
  assert.equal(readGameStyle(SOV_STYLE, vdp), null);
  assert.equal(pagePanels.displaySettings?.[0].normal, "game");
  assert.ok(pagePanels.dress);
});

const found = findGames().find((f) => f.known.game === game);
test("the title alone supplies a panel font from power, with the Duo guide's Sizes", { skip: !found && "no ROM" }, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  const style = captureLook(game, rom, STYLE_GUIDE.presses);
  assert.equal(capitalRows(style, SOV_STYLE), 7);
  assert.ok(contrast(style.text, style.back) > 15);
  assert.ok(lookFits(style, SOV_TEXT));
  const scales = duoScales(STYLE_GUIDE);
  assert.deepEqual([scales.body, scales.head, scales.small], [4, 5, 3]);
  const logic = openCompanion({ rom, kept: {}, keep() {} });
  logic.event!({ kind: GAME_STYLE_EVENT, frame: 540, fields: { ...style }, data: new Uint8Array() });
  assert.deepEqual(logic.observe(new Uint8Array(65536)).gameStyle, style);
});
