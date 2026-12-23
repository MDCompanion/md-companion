// Rolo to the Rescue's Game theme reader (gamestyle.ts): a made-up ROM first, then, with a local
// game file and a saved state (skipped without them), the look read from the ROM's own letters and
// colours, the same letters and colours the opening text screen loads, and the look sent in a
// level.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { contrast, gameStyleFromEvent, styleGlyphs } from "../../shared/gamestyle.ts";
import type { GameStyleView } from "../../shared/gamestyle.ts";
import { lookFits } from "../../shared/panelstyle.ts";
import { FONT_AT, LINES_AT, ROLO_STYLE, readRoloStyle, roloStyleWatch } from "../gamestyle.ts";
import { text } from "../companion/panelstyle.ts";

const chars = (look: GameStyleView) => new Set(styleGlyphs(ROLO_STYLE, look).map((g) => String.fromCharCode(g.char)));

test("white letters with a grey shadow on black, from where the ROM keeps them", () => {
  const rom = new Uint8Array(0x50000);
  // Every code a bar across its top row in white (4) and grey (6) on black (7), then black rows.
  for (let code = 0x21; code <= 0x5a; code++) {
    const at = FONT_AT + code * 32;
    rom.set([0x44, 0x44, 0x46, 0x77], at);
    for (let row = 1; row < 8; row++) rom.fill(0x77, at + row * 4, at + row * 4 + 4);
  }
  // Four lines, each black (7) behind its letter colour (4) and shadow (6): white, red, green, blue.
  [0x0eee, 0x0008, 0x0080, 0x0844].forEach((w, l) => {
    const at = LINES_AT + l * 32;
    rom.set([w >> 8, w & 0xff], at + 8);
    rom.set([0x04, 0x44], at + 12);
  });
  const look = readRoloStyle(rom)!;
  assert.ok(look);
  assert.equal(look.back, "#000000");
  assert.ok(contrast(look.text, look.back) > 12);
  assert.match(look.accents ?? "", /^grey=#[0-9a-f]{6},red=#880000,green=#008800,blue=#444488$/);
  assert.equal(lookFits(look, text), true);
  const got = chars(look);
  for (const c of ["A", "Z", "0", "9", "!", "?", ":", "-", ".", ","]) assert.ok(got.has(c), c);
  for (const c of ["@", "[", "a"]) assert.ok(!got.has(c), c);
  // A letter drawn in a colour outside white, grey and black is not this font; no black, no look.
  rom[FONT_AT + 0x41 * 32 + 8] = 0x17;
  assert.equal(readRoloStyle(rom), null);
  rom[FONT_AT + 0x41 * 32 + 8] = 0x77;
  rom[LINES_AT + 2 * 32 + 15] = 0x22;
  assert.equal(readRoloStyle(rom), null);
});

const romFile = findGames().find((g) => g.known.game.id === "rolo-to-the-rescue")?.path;
const state = localPath("states/rolo-to-the-rescue/level1-start.state");

test("the real ROM: the letters and colours of the opening text screen, and the look sent in a level", {
  skip: !romFile ? "no Rolo to the Rescue ROM found" : !existsSync(state) ? "no level1-start state" : false,
  timeout: 60000,
}, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(romFile!)));
  const look = readRoloStyle(rom)!;
  assert.ok(look, "a look from the ROM");
  assert.equal(look.back, "#000000");
  assert.ok(contrast(look.text, look.back) > 12);
  assert.equal(chars(look).size, 0x5a - 0x20 - 1);

  // Start twice from power-on reaches the opening text screen: its letters are the ROM's, its
  // four lines the ROM's with each colour's low bit dropped (the console keeps three bits a colour).
  const m = new Genesis(rom, { render: false });
  for (let f = 0; f <= 600; f++) {
    m.setButtons(0, (f >= 300 && f < 304) || (f >= 450 && f < 454) ? buttonMask("Start") : 0);
    m.runFrame();
  }
  assert.deepEqual(m.vdp.vram.subarray((0x794 + 0x21) * 32, (0x794 + 0x5b) * 32), rom.subarray(FONT_AT + 0x21 * 32, FONT_AT + 0x5b * 32));
  for (let i = 0; i < 64; i++)
    assert.equal(m.vdp.cram[i], ((rom[LINES_AT + 2 * i]! << 8) | rom[LINES_AT + 2 * i + 1]!) & 0xeee, `colour ${i}`);

  // In a level (whose tiles no longer hold the letters) the watcher still sends the look.
  m.restore(decodeState(new Uint8Array(readFileSync(state))) as MachineState);
  let sent: GameStyleView | null = null;
  const feed = {
    holding: false,
    push(kind: string, fields: Record<string, string>) {
      sent = gameStyleFromEvent({ frame: m.frame, kind, fields, data: new Uint8Array(0) });
    },
  };
  const watch = roloStyleWatch(m, feed as never);
  for (let f = 0; f < 90 && !sent; f++) {
    m.runFrame();
    watch.afterFrame();
  }
  assert.deepEqual(sent, look);
});
