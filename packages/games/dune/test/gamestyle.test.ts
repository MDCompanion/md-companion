// Dune's Game theme reader (gamestyle.ts): a made-up ROM first, then, with a local game file
// (skipped without it), the Start menu's letters and colours matching the ROM's font and palette
// line, and with the saved mission the look the watcher sends reaching the panels.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { contrast, gameStyleFromEvent, styleGlyphs } from "../../shared/gamestyle.ts";
import type { GameStyleView } from "../../shared/gamestyle.ts";
import { lookFits } from "../../shared/panelstyle.ts";
import { DUNE_STYLE, FONT_AT, LINE_AT, duneStyleWatch, readDuneStyle } from "../gamestyle.ts";
import { DunePanelObserver } from "../artmap.ts";
import { text } from "../companion/panelstyle.ts";

const chars = (look: GameStyleView) => new Set(styleGlyphs(DUNE_STYLE, look).map((g) => String.fromCharCode(g.char)));

test("white capitals with a shadow, on the backdrop's deep brown, from the ROM's font and palette line", () => {
  const rom = new Uint8Array(0x100000);
  // Every code a bar of colour 8 across one row with its shadow in colour 15 under it, on see-through 0.
  for (let code = 0x21; code <= 0x5a; code++) {
    const at = FONT_AT + code * 32;
    rom.fill(0x88, at + 4, at + 8);
    rom.fill(0xff, at + 8, at + 12);
  }
  const words = [0, 0x4ac, 0x28a, 0x068, 0x046, 0x024, 0x022, 0, 0xeee, 0, 0x866, 0x0ee, 0x066, 0xec4, 0xe44, 0xe0e];
  for (const [i, w] of words.entries()) {
    rom[LINE_AT + 2 * i] = w >> 8;
    rom[LINE_AT + 2 * i + 1] = w & 0xff;
  }
  const look = readDuneStyle(rom)!;
  assert.ok(look);
  assert.equal(look.back, "#442200");
  assert.equal(look.text, "#eeeeee");
  assert.equal(look.accents, "sand=#ccaa44,sky=#44ccee,yellow=#eeee00");
  assert.equal(lookFits(look, text), true);
  const got = chars(look);
  for (const c of ["A", "Z", "0", "9", "!", ":", "-", ".", "/"]) assert.ok(got.has(c), c);
  for (const c of ["#", "?", "@", "a"]) assert.equal(got.has(c), false, c);
  // A letter with a third colour is not the font; a line without the white and brown is another build's.
  rom[FONT_AT + 0x41 * 32 + 16] = 0x38;
  assert.equal(readDuneStyle(rom), null);
  rom[FONT_AT + 0x41 * 32 + 16] = 0;
  rom[LINE_AT + 11] = 0x22;
  assert.equal(readDuneStyle(rom), null);
  assert.equal(readDuneStyle(new Uint8Array(0x1000)), null);
});

const romFile = findGames().find((g) => g.known.game.id === "dune")?.path;
const state = join(process.env.DUNE_STATES ?? localPath("states/dune"), "mission1-start.state");

/** The colour-8 pixels of a tile, as 64 bits in a string. */
function face(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < 64; i++) s += (i & 1 ? bytes[i >> 1]! & 15 : bytes[i >> 1]! >> 4) === 8 ? "1" : "0";
  return s;
}

test("the real game: the Start menu's letters and colours are the ROM's; the look reaches the panels", {
  skip: !romFile ? "no Dune ROM found" : !existsSync(state) ? "no saved state" : false,
}, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(romFile!)));
  const look = readDuneStyle(rom);
  assert.ok(look, "a look from the ROM");
  assert.ok(contrast(look.text, look.back) > 10);
  assert.equal(chars(look).size, 0x5a - 0x20 - 10);
  const m = new Genesis(rom, { render: false });
  m.restore(decodeState(new Uint8Array(readFileSync(state))) as MachineState);
  // The watcher sends the look within a second of a loaded mission, and the panels' views carry it.
  const obs = new DunePanelObserver();
  let sent: GameStyleView | null = null;
  const feed = {
    holding: false,
    push(kind: string, fields: Record<string, string>, data?: Uint8Array) {
      const ev = { frame: m.frame, kind, fields, data: data ?? new Uint8Array(0) };
      sent = gameStyleFromEvent(ev) ?? sent;
      obs.take(m.frame, null, [ev]);
    },
  };
  const watch = duneStyleWatch(m, feed as never);
  for (let f = 0; f < 60 && !sent; f++) {
    m.runFrame();
    watch.afterFrame();
  }
  assert.deepEqual(sent, look);
  assert.deepEqual(obs.views().gameStyle, look);
  // Start opens the menu: its heading's letters are the ROM's, recoloured only in their shadow,
  // and palette line 0 is the ROM's line.
  for (let i = 0; i < 64; i++) {
    m.setButtons(0, i < 4 ? buttonMask("Start") : 0);
    m.runFrame();
  }
  const v = m.vdp.vram;
  const win = (m.vdp.reg[3]! & 0x3e) << 10;
  [..."OPTIONS"].forEach((c, i) => {
    const at = win + (2 * 64 + 16 + i) * 2;
    const tile = ((v[at]! << 8) | v[at + 1]!) & 0x7ff;
    const code = c.charCodeAt(0);
    assert.equal(face(v.subarray(tile * 32, tile * 32 + 32)), face(rom.subarray(FONT_AT + code * 32, FONT_AT + code * 32 + 32)), c);
  });
  for (let i = 1; i < 16; i++) assert.equal(m.vdp.cram[i], (rom[LINE_AT + 2 * i]! << 8) | rom[LINE_AT + 2 * i + 1]!, `colour ${i}`);
});
