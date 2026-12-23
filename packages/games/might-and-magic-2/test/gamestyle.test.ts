// Might and Magic II's Game theme reader and watcher (gamestyle.ts): made-up VRAM/CRAM tiles first,
// then (when the ROM and middlegate-cartographer.state exist) checked against live game VRAM.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { contrast, gameStyleFromEvent, styleGlyphs } from "../../shared/gamestyle.ts";
import { lookFits } from "../../shared/panelstyle.ts";
import { FILL_TILE, FONT_BASE, FRAME_TILES, MM2_STYLE, mm2StyleWatch, readMm2Style } from "../gamestyle.ts";
import { MM2_PANEL_TEXT } from "../companion/panelstyle.ts";

function putGlyph(vram: Uint8Array, tile: number, rows: number[]): void {
  const off = tile * 32;
  for (let y = 0; y < 8; y++) {
    const bits = rows[y] ?? 0;
    for (let x = 0; x < 4; x++) {
      const hi = bits & (0x80 >> (x * 2)) ? 1 : 4;
      const lo = bits & (0x40 >> (x * 2)) ? 1 : 4;
      vram[off + y * 4 + x] = (hi << 4) | lo;
    }
  }
}

function fakeMm2Vdp(): { vram: Uint8Array; cram: Uint16Array } {
  const vram = new Uint8Array(65536);
  const cram = new Uint16Array(64);
  // Palette line 0: silver-white text (1), black shadow (2), grey dim (3), royal blue (4), wood (5..7), gold (8), crimson (9).
  cram[1] = 0x0ccc;
  cram[2] = 0x0000;
  cram[3] = 0x0888;
  cram[4] = 0x0622; // #222266
  cram[5] = 0x0024;
  cram[6] = 0x0468;
  cram[7] = 0x08ac;
  cram[8] = 0x04ce; // #eecc44
  cram[9] = 0x040e; // #ee0044

  vram.fill(0x44, FILL_TILE * 32, FILL_TILE * 32 + 32);
  for (const tile of FRAME_TILES) {
    if (tile !== FILL_TILE) vram.fill(0x57, tile * 32, tile * 32 + 32);
  }
  for (let code = 1; code <= MM2_STYLE.lastCode; code++) {
    if (!MM2_STYLE.charOf(code)) continue;
    putGlyph(vram, FONT_BASE + code, [0x3c, 0x66, 0x66, 0x7e, 0x66, 0x66, 0x00, 0x00]);
  }
  // Include a drop shadow pixel (colour 2) in 'A' to confirm shadowColours allows it without drawing it.
  vram[(FONT_BASE + 0x21) * 32 + 31] = 0x42;
  return { vram, cram };
}

test("readMm2Style reads made-up font with drop shadow, wooden frame and royal-blue palette", () => {
  const { vram, cram } = fakeMm2Vdp();
  const look = readMm2Style(vram, cram);
  assert.ok(look, "expected valid look");
  assert.equal(look.text, "#cccccc");
  assert.equal(look.back, "#222266");
  assert.ok(contrast(look.text, look.back) >= 4.5);
  assert.equal(lookFits(look, MM2_PANEL_TEXT), true);
  assert.ok(look.accents?.includes("gold=#eecc44"));
  const glyphs = styleGlyphs(MM2_STYLE, look);
  const byChar = new Map(glyphs.map((g) => [String.fromCharCode(g.char), Array.from(g.rows)]));
  assert.ok(byChar.has("A"));
  assert.ok(byChar.has("z"));
  assert.ok(byChar.has("0"));
  assert.ok(byChar.has("✓"));
  // Shadow pixel in row 7 of 'A' must not be drawn into the glyph mask.
  assert.equal(byChar.get("A")![7], 0);
});

test("readMm2Style rejects non-blue fade palette or corrupted wooden frame", () => {
  const { vram, cram } = fakeMm2Vdp();
  cram[4] = 0x0000; // faded to black
  assert.equal(readMm2Style(vram, cram), null);
  cram[4] = 0x0622;
  vram[FRAME_TILES[0] * 32] = 0x11; // colour 1 is outside wooden frame colours 4..7
  assert.equal(readMm2Style(vram, cram), null);
});

const romFile = findGames().find((g) => g.known.game.id === "might-and-magic-2")?.path;
const state = join(localPath("states/might-and-magic-2"), "middlegate-cartographer.state");

test("mm2StyleWatch reads the real game's look directly from live VRAM in Middlegate", {
  skip: !romFile ? "no ROM found" : !existsSync(state) ? "no middlegate-cartographer.state" : false,
  timeout: 60000,
}, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(romFile!)));
  const m = new Genesis(rom, { render: false, cartridge: readCartridge(rom) });
  m.restore(decodeState(new Uint8Array(readFileSync(state))) as MachineState);
  const events: ReturnType<typeof gameStyleFromEvent>[] = [];
  const feed = {
    holding: false,
    push(kind: string, fields: Record<string, string>, data = new Uint8Array(0)) {
      events.push(gameStyleFromEvent({ frame: m.frame, kind, fields, data }));
    },
  };
  const watch = mm2StyleWatch(m, feed as never);
  for (let i = 0; i < 90; i++) {
    m.runFrame();
    watch.afterFrame();
  }
  const look = events.find((e) => e !== null);
  assert.ok(look, "expected game_style event from live VRAM");
  assert.equal(look.text, "#cccccc");
  assert.equal(look.back, "#222266");
  assert.equal(lookFits(look, MM2_PANEL_TEXT), true);
});
