// Shining Force II's Game theme reader and watcher (gamestyle.ts): made-up VRAM/CRAM tiles first,
// then (when the ROM and battle2_start.state exist) checked against live game VRAM.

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
import { FILL_TILE, FONT_BASE, FRAME_CORNER, FRAME_SIDE, FRAME_TOP, SF2_STYLE, readSf2Style, sf2StyleWatch } from "../gamestyle.ts";
import { SF2_PANEL_TEXT } from "../companion/panelstyle.ts";

function putGlyph(vram: Uint8Array, tile: number, rows: number[]): void {
  const off = tile * 32;
  for (let y = 0; y < 8; y++) {
    const bits = rows[y] ?? 0;
    for (let x = 0; x < 4; x++) {
      const hi = bits & (0x80 >> (x * 2)) ? 1 : 15;
      const lo = bits & (0x40 >> (x * 2)) ? 1 : 15;
      vram[off + y * 4 + x] = (hi << 4) | lo;
    }
  }
}

function fakeSf2Vdp(): { vram: Uint8Array; cram: Uint16Array } {
  const vram = new Uint8Array(65536);
  const cram = new Uint16Array(64);
  // Palette line 2: white text (1), black (2), green (5), sky (6), orange (7), peach (8), crimson (10), gold (11), bronze (12), sapphire (15).
  cram[2 * 16 + 1] = 0x0eee;
  cram[2 * 16 + 2] = 0x0000;
  cram[2 * 16 + 5] = 0x04a0;
  cram[2 * 16 + 6] = 0x0c64;
  cram[2 * 16 + 7] = 0x048e;
  cram[2 * 16 + 8] = 0x0ace;
  cram[2 * 16 + 10] = 0x022c;
  cram[2 * 16 + 11] = 0x04ce;
  cram[2 * 16 + 12] = 0x0048;
  cram[2 * 16 + 15] = 0x0820; // #002288

  vram.fill(0xff, FILL_TILE * 32, FILL_TILE * 32 + 32);
  for (const t of [FRAME_CORNER, FRAME_TOP, FRAME_SIDE]) {
    vram.fill(0xbc, t * 32, t * 32 + 32);
  }
  for (let t = 0x21; t <= 0x5f; t++) putGlyph(vram, t, [0x3c, 0x66, 0x66, 0x7e, 0x66, 0x66, 0x00, 0x00]);
  for (let t = 0x81; t <= 0x9a; t++) putGlyph(vram, t, [0x00, 0x00, 0x3c, 0x06, 0x3e, 0x66, 0x3e, 0x00]);
  return { vram, cram };
}

test("readSf2Style reads made-up ASCII uppercase, lowercase $81-$9A, curly apostrophe and golden frame", () => {
  const { vram, cram } = fakeSf2Vdp();
  const look = readSf2Style(vram, cram);
  assert.ok(look, "expected valid look");
  assert.equal(look.text, "#eeeeee");
  assert.equal(look.back, "#002288");
  assert.ok(contrast(look.text, look.back) >= 4.5);
  assert.equal(lookFits(look, SF2_PANEL_TEXT), true);
  assert.ok(look.accents?.includes("gold=#eecc44"));
  const glyphs = styleGlyphs(SF2_STYLE, look);
  const byChar = new Map(glyphs.map((g) => [String.fromCharCode(g.char), Array.from(g.rows)]));
  assert.ok(byChar.has("A"));
  assert.ok(byChar.has("z"));
  assert.ok(byChar.has("0"));
  assert.ok(byChar.has("’"));
  assert.equal(FONT_BASE, 0x20);
});

test("readSf2Style rejects black fade palette or corrupted golden frame", () => {
  const { vram, cram } = fakeSf2Vdp();
  cram[2 * 16 + 15] = 0x0000;
  assert.equal(readSf2Style(vram, cram), null);
  cram[2 * 16 + 15] = 0x0820;
  vram[FRAME_CORNER * 32] = 0x77; // colour 7 is not in golden frame colours
  assert.equal(readSf2Style(vram, cram), null);
});

const romFile = findGames().find((g) => g.known.game.id === "shining-force-2")?.path;
const state = join(localPath("states/shining-force-2"), "battle2_start.state");

test("sf2StyleWatch reads the real game's look directly from live VRAM in battle 2", {
  skip: !romFile ? "no ROM found" : !existsSync(state) ? "no battle2_start.state" : false,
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
  const watch = sf2StyleWatch(m, feed as never);
  for (let i = 0; i < 90; i++) {
    m.runFrame();
    watch.afterFrame();
  }
  const look = events.find((e) => e !== null);
  assert.ok(look, "expected game_style event from live VRAM");
  assert.equal(look.text, "#eeeeee");
  assert.equal(look.back, "#002288");
  assert.equal(lookFits(look, SF2_PANEL_TEXT), true);
});
