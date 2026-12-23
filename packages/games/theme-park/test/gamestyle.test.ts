// Theme Park's Game theme reader (gamestyle.ts): made-up tiles first, then, with a local game file
// and a saved park (skipped without them), the ROM's letters against the console's own copy and
// the look reaching the panels' views within a second of a loaded position.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { contrast, gameStyleFromEvent, readGameStyle, styleGlyphs } from "../../shared/gamestyle.ts";
import type { GameStyleView } from "../../shared/gamestyle.ts";
import { lookFits } from "../../shared/panelstyle.ts";
import { FONT_AT, FONT_TILE, LINE_AT, readTpStyle, TP_STYLE, tpVdp } from "../gamestyle.ts";
import { openPark } from "../map.ts";
import { game } from "../module.ts";
import { text } from "../companion/panelstyle.ts";

const chars = (look: GameStyleView) =>
  styleGlyphs(TP_STYLE, look)
    .map((g) => String.fromCharCode(g.char))
    .join("");
const ALL = "!\"#$%'()*+,-./0123456789:;<=>?ABCDEFGHIJKLMNOPQRSTUVWXYZ";

test("white capitals with a black shadow, no frame, from a made-up ROM", () => {
  const rom = new Uint8Array(0x200000);
  // Every code a stroke of colour 6 with its shadow in colour 1 under it, on see-through 0.
  for (let code = 1; code <= 0x5a; code++) rom.set([0x06, 0x66, 0x60, 0, 0x01, 0x11, 0x10, 0], FONT_AT + code * 32 + 8);
  const line = [0xe0e, 0, 0x6e0, 0x2a0, 0x060, 0x040, 0xeee, 0xccc];
  for (const [i, w] of line.entries()) rom.set([w >> 8, w & 255], LINE_AT + i * 2);
  const look = readTpStyle(rom)!;
  assert.ok(look);
  assert.equal(look.back, "#000000");
  assert.ok(contrast(look.text, look.back) > 15);
  assert.equal(lookFits(look, text), true);
  assert.equal(chars(look), ALL);
  // A letter drawn in another colour is not the font.
  rom[FONT_AT + 0x41 * 32 + 20] = 0x33;
  assert.equal(readTpStyle(rom), null);
  // Another build's colours: nothing to read.
  rom[FONT_AT + 0x41 * 32 + 20] = 0;
  rom.set([0x0c, 0xcc], LINE_AT + 12);
  assert.equal(tpVdp(rom), null);
});

const romFile = findGames().find((g) => g.known.game.id === "theme-park")?.path;
const states = process.env.THEME_PARK_STATES ?? localPath("states/theme-park");

test("the real game: the ROM's letters and colours are the console's, and a loaded park gets the look within a second", {
  skip: !romFile ? "no Theme Park ROM found" : !existsSync(join(states, "bank.state")) ? "no bank state" : false,
}, () => {
  const m = new Genesis(cartridgeImage(new Uint8Array(readFileSync(romFile!))), { render: false });
  const look = readTpStyle(m.rom);
  assert.ok(look, "a look from the ROM");
  assert.equal(chars(look), ALL);
  assert.equal(look.text, "#eeeeee");
  const logic = openPark();
  for (const name of ["bank", "entrance", "guests"]) {
    const file = join(states, `${name}.state`);
    if (!existsSync(file)) continue;
    m.restore(decodeState(new Uint8Array(readFileSync(file))) as MachineState);
    m.runFrame();
    // The font stays in video memory through play, byte for byte the ROM's, and line 1 holds its colours.
    for (let code = 0x21; code <= 0x5a; code++) {
      const at = (FONT_TILE + code) * 32;
      assert.deepEqual(
        m.vdp.vram.subarray(at, at + 32),
        m.rom.subarray(FONT_AT + code * 32, FONT_AT + code * 32 + 32),
        `${name} code ${code}`,
      );
    }
    assert.equal(m.vdp.cram[16 + 6], 0xeee, name);
    assert.equal(m.vdp.cram[16 + 1], 0, name);
    let sent: GameStyleView | null = null;
    const feed = {
      holding: false,
      push(kind: string, fields: Record<string, string>, data?: Uint8Array) {
        const ev = { frame: m.frame, kind, fields, data: data ?? new Uint8Array(0) };
        sent = gameStyleFromEvent(ev) ?? sent;
        logic.event!(ev);
      },
    };
    const watch = game.watch!(m, feed as never);
    for (let f = 0; f < 90 && !sent; f++) {
      m.runFrame();
      watch.afterFrame();
    }
    assert.deepEqual(sent, look, name);
    assert.deepEqual(logic.observe(m.ram, m.frame).gameStyle, look);
  }
  assert.deepEqual(readGameStyle(TP_STYLE, tpVdp(m.rom)!), look);
});
