// BattleTech's Game theme reader (gamestyle.ts): a made-up ROM first, then, with a local game file
// (skipped without it), the font and colours the password page shows matching the ROM byte for byte,
// and with a saved mission the look the watcher sends reaching the panels.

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
import { BATTLETECH_STYLE, FONT_AT, LINE_AT, battletechStyleWatch, readBattletechStyle } from "../gamestyle.ts";
import { reachMission } from "../bot/reach.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import { text } from "../companion/panelstyle.ts";

const chars = (look: GameStyleView) => new Set(styleGlyphs(BATTLETECH_STYLE, look).map((g) => String.fromCharCode(g.char)));

test("green capitals with a black outline, from the ROM's font and palette line", () => {
  const rom = new Uint8Array(0x100000);
  // Every code a bar of colour 8 across one row, outlined in colour 1, on see-through 0.
  for (let code = 1; code <= 0x3d; code++) {
    const at = FONT_AT + code * 32;
    rom.fill(0x11, at + 4, at + 8);
    rom.fill(0x88, at + 8, at + 12);
  }
  const words = [0x020, 0, 0x4a4, 0xeee, 0x4c4, 0x4a4, 0x040, 0x060, 0x4e4];
  for (const [i, w] of words.entries()) {
    rom[LINE_AT + 2 * i] = w >> 8;
    rom[LINE_AT + 2 * i + 1] = w & 0xff;
  }
  const look = readBattletechStyle(rom)!;
  assert.ok(look);
  assert.equal(look.back, "#000000");
  assert.equal(look.text, "#44ee44");
  assert.equal(look.accents, "white=#eeeeee");
  assert.equal(lookFits(look, text), true);
  const got = chars(look);
  for (const c of ["A", "Z", "0", "9", "!", "?", ":", "-", ".", "/"]) assert.ok(got.has(c), c);
  assert.equal(got.has("@"), false);
  assert.equal(got.size, 0x3d - 1, "every code but the at sign");
  // A letter with a third colour is not the font; a line without the black outline is another build's.
  rom[FONT_AT + 0x21 * 32 + 16] = 0x31;
  assert.equal(readBattletechStyle(rom), null);
  rom[FONT_AT + 0x21 * 32 + 16] = 0;
  rom[LINE_AT + 3] = 0x22;
  assert.equal(readBattletechStyle(rom), null);
  assert.equal(readBattletechStyle(new Uint8Array(0x1000)), null);
});

const romFile = findGames().find((g) => g.known.game.id === "battletech")?.path;
const state = join(process.env.BATTLETECH_STATES ?? localPath("states/battletech"), "mission5_far.state");

test("the real game: the password page holds the ROM's font and line; a saved mission's look reaches the panels", {
  skip: !romFile ? "no BattleTech ROM found" : false,
}, async () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(romFile!)));
  const m = new Genesis(rom, { render: false });
  // Power-on to the password page (the presses up to Options > Password and its wait).
  for (const [n, b] of reachMission(1).slice(0, 16))
    for (let i = 0; i < n; i++) {
      m.setButtons(0, b ? buttonMask(b) : 0);
      m.runFrame();
    }
  assert.deepEqual(m.vdp.vram.subarray(0x7a0 * 32, 0x7e0 * 32), rom.subarray(FONT_AT, FONT_AT + 0x40 * 32));
  for (let i = 0; i < 16; i++) assert.equal(m.vdp.cram[48 + i], (rom[LINE_AT + 2 * i]! << 8) | rom[LINE_AT + 2 * i + 1]!, `colour ${i}`);
  const look = readBattletechStyle(rom);
  assert.ok(look, "a look from the ROM");
  assert.equal(look.text, "#44ee44");
  assert.ok(contrast(look.text, look.back) > 10);
  assert.equal(chars(look).size, 0x3d - 1);
  if (!existsSync(state)) return;
  // A saved mission: the watcher sends the same look within a second, and the panels' views carry it.
  m.restore(decodeState(new Uint8Array(readFileSync(state))) as MachineState);
  const obs = await pagePanels.observe!({} as never);
  let sent: GameStyleView | null = null;
  const feed = {
    holding: false,
    push(kind: string, fields: Record<string, string>, data?: Uint8Array) {
      const ev = { frame: m.frame, kind, fields, data: data ?? new Uint8Array(0) };
      sent = gameStyleFromEvent(ev) ?? sent;
      obs.take(m.frame, m.ram, [ev]);
    },
  };
  const watch = battletechStyleWatch(m, feed as never);
  for (let f = 0; f < 60 && !sent; f++) {
    m.runFrame();
    watch.afterFrame();
  }
  assert.deepEqual(sent, look);
  const views = obs.views();
  assert.deepEqual(views.gameStyle, look);
  assert.equal(views.mech.on, true);
});
