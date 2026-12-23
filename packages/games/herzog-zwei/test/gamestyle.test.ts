// "Second screen theme: Game" for Herzog Zwei: the order menu's font from tile $6A0 with its
// digits away from ASCII, the radar's box on plane A (one corner tile mirrored), the menu's yellow,
// and a look read while another palette line keeps changing. Made-up tiles and colours only.

import assert from "node:assert/strict";
import { test } from "node:test";
import type { Genesis } from "../../../machine/src/genesis.ts";
import { base64ToBytes } from "../../shared/artmap.ts";
import { GAME_STYLE_EVENT, gameStyleWatch, readGameStyle } from "../../shared/gamestyle.ts";
import { styleScales } from "../../shared/panelstyle.ts";
import { panelUiMm, surfaceSize } from "../../../standalone/panelpage.ts";
import { HZ_PANEL_TEXT, HZ_TAB_FRAME } from "../companion/panelstyle.ts";
import { HZ_STYLE } from "../gamestyle.ts";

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
  reg[16] = 0x01; // 64 x 32 cells
  cram[16 + 8] = 0xee0; // line 1: the letters' cyan
  cram[16 + 3] = 0xe60; // their blue edge
  cram[16 + 13] = 0x0ee; // the prices' yellow
  cram[16 + 15] = 0xeee;
  // Letters: a stroke in colour 8 with its edge in 3; the codes that are not letters hold colour 13 (the large digits).
  for (let code = 1; code <= HZ_STYLE.lastCode; code++)
    fillTile(vram, 0x6a0 + code, (x, y) => (y !== 3 ? 0 : x >= 2 && x <= 4 ? (HZ_STYLE.charOf(code) ? 8 : 13) : x === 5 ? 3 : 0));
  for (const t of HZ_STYLE.frameTiles!) if (t & 0x7ff) fillTile(vram, t & 0x7ff, (x) => (x === 4 ? 15 : 0));
  if (box) {
    const nine = HZ_STYLE.frameTiles!;
    for (let y = 14; y <= 23; y++)
      for (let x = 1; x <= 10; x++) {
        const row = y === 14 ? 0 : y === 23 ? 2 : 1;
        const col = x === 1 ? 0 : x === 10 ? 2 : 1;
        const e = row === 1 && col === 1 ? 0x0760 : nine[row * 3 + col]!; // the radar's picture inside
        vram[PLANE_A + 2 * (y * 64 + x)] = e >> 8;
        vram[PLANE_A + 2 * (y * 64 + x) + 1] = e & 255;
      }
  }
  return { vram, cram, reg };
}

test("Herzog Zwei's style: capitals and digits from tile $6A0, the radar's box, the menu's yellow", () => {
  assert.equal(readGameStyle(HZ_STYLE, vdpWith(false)), null, "no order menu: no style");
  const style = readGameStyle(HZ_STYLE, vdpWith(true));
  assert.ok(style);
  assert.equal(style.back, "#000000");
  assert.equal(style.text, "#00eeee");
  assert.equal(style.accents, "figure=#eeee00,white=#eeeeee");
  // The stroke and its edge are both drawn.
  const glyphs = base64ToBytes(style.glyphs)!;
  assert.equal(glyphs[(0x41 - 1) * 8 + 3], 0b00111100);
  assert.deepEqual(
    [0x40, 0x18, 0x1f, 0x3f, 0x5f, 0x30, 0x2f].map((c) => HZ_STYLE.charOf(c)),
    ["0", "1", "8", "9", "-", "", ""],
  );
});

test("the look is sent while palette line 0 keeps changing, and not without the still lines named", () => {
  const sent = (facts: typeof HZ_STYLE) => {
    const vdp = vdpWith(true);
    const machine = { vdp } as unknown as Genesis;
    let n = 0;
    const watch = gameStyleWatch(facts)(machine, {
      holding: false,
      push: (kind: string) => void (kind === GAME_STYLE_EVENT && n++),
    } as never);
    for (let f = 0; f < 300; f++) {
      vdp.cram[2] = f; // line 0's colour 2, as the battle's animation
      watch.afterFrame();
    }
    return n;
  };
  assert.equal(sent(HZ_STYLE), 1);
  assert.equal(sent({ ...HZ_STYLE, stillLines: undefined }), 0);
});

test("on the handheld's bottom screen the tab row's box leaves room for the name between its lines", () => {
  // The bottom screen as the app addresses its panel page, at that web view's pixel ratio.
  const dpr = 2.25;
  const mm = panelUiMm(surfaceSize(new URLSearchParams("panel=1&size=1280x960&mm=14.02"), { width: 0, height: 0 }, dpr).mm);
  const button = 8 * mm * dpr; // the tab row's buttons are 8 units tall
  const scales = styleScales(mm, dpr, HZ_PANEL_TEXT);
  const letters = 7 * scales.body; // a letter is 7 game pixels tall
  // The box's tiles are 8 game pixels, top and bottom, with its lines at their inner side.
  assert.ok(2 * 8 * scales.button + letters > button, "at the buttons' own Size the box's lines would cross the name");
  assert.ok(2 * 8 * HZ_TAB_FRAME + letters <= button, "the tab row's box clears the name");
  assert.ok(
    HZ_PANEL_TEXT.extraCss!("ON", "SURFACE").includes(
      `SURFACE .pp-nav .pp-name, SURFACE .pp-tabs button, SURFACE .pp-list button { border-image-width: calc(var(--gs-step) * ${0.8 * HZ_TAB_FRAME}); }`,
    ),
    "the rule is in the game's styles",
  );
});
