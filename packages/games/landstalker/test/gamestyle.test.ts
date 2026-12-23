// Landstalker's Game theme reader (gamestyle.ts): made-up letters and frame first, then, with a
// local game file and the saved states (skipped without them), the look read from the ROM's font
// and the live talk box colours in play, and nothing read in the opening.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { contrast, gameStyleFromEvent, readGameStyle, styleGlyphs } from "../../shared/gamestyle.ts";
import type { GameStyleView } from "../../shared/gamestyle.ts";
import { lookFits } from "../../shared/panelstyle.ts";
import { FRAME_CORNER, FRAME_SIDE, FRAME_TOP, GLYPH_BYTES, LS_STYLE, charOf, fontAt, fontTiles, lsStyleWatch } from "../gamestyle.ts";
import { LS_PANEL_TEXT } from "../companion/panelstyle.ts";

test("letters from a 1-bit font and the frame's tiles make a readable look", () => {
  // A made-up font: every code one bar across its first row and one down its left edge.
  const rom = new Uint8Array(0x100 * GLYPH_BYTES);
  for (let code = 1; code < 0x50; code++) {
    rom[code * GLYPH_BYTES] = 0xfc;
    for (let row = 1; row < 11; row++) rom[code * GLYPH_BYTES + row * 2] = 0x80;
  }
  const vram = fontTiles(rom, 0);
  for (const t of [FRAME_CORNER, FRAME_TOP, FRAME_SIDE]) vram.fill(0xbe, t * 32, t * 32 + 32);
  const cram = new Uint16Array(64);
  cram[3 * 16 + 10] = 0x0824; // deep violet
  cram[3 * 16 + 11] = 0x0eee; // white
  cram[3 * 16 + 14] = 0x0666; // grey
  const look = readGameStyle(LS_STYLE, { vram, cram, reg: new Uint8Array(24) })!;
  assert.ok(look);
  assert.equal(look.text, "#eeeeee");
  assert.notEqual(look.back, "#000000");
  assert.ok(look.accents?.startsWith("grey="));
  assert.equal(lookFits(look, LS_PANEL_TEXT), true);
  const chars = new Set(styleGlyphs(LS_STYLE, look).map((g) => String.fromCharCode(g.char)));
  for (const c of ["A", "Z", "a", "z", "0", "9", "?", "'", "("]) assert.ok(chars.has(c), c);
  assert.equal(charOf(0x0b), "A");
  assert.equal(charOf(0x25), "a");
  assert.equal(charOf(0x45), "");
  // The opening's black box is not the look.
  cram[3 * 16 + 10] = 0;
  assert.equal(lookFits(readGameStyle(LS_STYLE, { vram, cram, reg: new Uint8Array(24) })!, LS_PANEL_TEXT), false);
});

const romFile = findGames().find((g) => g.known.game.id === "landstalker")?.path;

function watched(state: string, frames: number): GameStyleView | undefined {
  const rom = cartridgeImage(new Uint8Array(readFileSync(romFile!)));
  const m = new Genesis(rom, { render: false, sound: true, cartridge: readCartridge(rom) });
  m.restore(decodeState(new Uint8Array(readFileSync(state))) as MachineState);
  let look: GameStyleView | undefined;
  const feed = {
    holding: false,
    push(kind: string, fields: Record<string, string>) {
      const got = gameStyleFromEvent({ frame: m.frame, kind, fields, data: new Uint8Array(0) });
      if (got && !look && lookFits(got, LS_PANEL_TEXT)) look = got;
    },
  };
  const watch = lsStyleWatch(m, feed as never);
  for (let i = 0; i < frames && !look; i++) {
    m.runFrame();
    watch.afterFrame();
  }
  return look;
}

test("the font is found through the letter routine's pointer in the game's ROM", { skip: !romFile ? "no Landstalker ROM" : false }, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(romFile!)));
  const at = fontAt(rom);
  assert.ok(at !== null);
  // Code 0 is the space: no bit set in its 15 rows.
  assert.ok(rom.subarray(at, at + GLYPH_BYTES).every((b) => b === 0));
  assert.equal(fontAt(new Uint8Array(0x30000)), null);
});

for (const [name, inPlay] of [
  ["landing", true],
  ["cave", true],
  ["town", false],
] as const) {
  const state = localPath(`states/landstalker/${name}.state`);
  test(`the watcher ${inPlay ? "reads" : "waits in the opening, not reading"} the look (${name})`, {
    skip: !romFile ? "no Landstalker ROM" : !existsSync(state) ? `no ${name}.state` : false,
    timeout: 60000,
  }, () => {
    const look = watched(state, 120);
    if (!inPlay) {
      assert.equal(look, undefined);
      return;
    }
    assert.ok(look, "expected a look in play");
    assert.equal(look.text, "#eeeeee");
    assert.ok(contrast(look.text, look.back) >= 4.5);
    assert.ok(look.accents?.includes("grey=#666666"));
  });
}
