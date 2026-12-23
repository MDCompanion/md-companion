// Aladdin's Game theme reader (gamestyle.ts): a made-up ROM first, then, with a local game file
// and a saved state (skipped without them), the look read from the ROM's own letters and colours,
// the same letters the game copies to video memory at power-on, and the look sent in a level.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { localPath } from "../../shared/localdata.ts";
import { contrast, gameStyleFromEvent, styleGlyphs } from "../../shared/gamestyle.ts";
import type { GameStyleView } from "../../shared/gamestyle.ts";
import { lookFits } from "../../shared/panelstyle.ts";
import { ALADDIN_STYLE, FONT_AT, LINE_AT, aladdinStyleWatch, readAladdinStyle } from "../gamestyle.ts";
import { text } from "../companion/panelstyle.ts";

const chars = (look: GameStyleView) => new Set(styleGlyphs(ALADDIN_STYLE, look).map((g) => String.fromCharCode(g.char)));

test("letters in the four golds on black, from where the ROM keeps them", () => {
  const rom = new Uint8Array(0x140000);
  // Every code a bar across its top row in colours 1 to 4 and a stroke down in colour 4.
  for (let code = 1; code <= 0x3a; code++) {
    const at = FONT_AT + code * 32;
    rom.set([0x12, 0x34, 0x44, 0x44], at);
    for (let row = 1; row < 7; row++) rom[at + row * 4] = 0x40;
  }
  [0, 0x026a, 0x048c, 0x06ae, 0x08ee].forEach((w, i) => {
    rom[LINE_AT + 2 * i] = w >> 8;
    rom[LINE_AT + 2 * i + 1] = w & 0xff;
  });
  const look = readAladdinStyle(rom)!;
  assert.ok(look);
  assert.equal(look.back, "#000000");
  assert.ok(contrast(look.text, look.back) > 12);
  assert.match(look.accents ?? "", /^sand=#[0-9a-f]{6},bronze=#[0-9a-f]{6}$/);
  assert.equal(lookFits(look, text), true);
  const got = chars(look);
  for (const c of ["A", "Z", "0", "9", "!", "?", ":", "-", "."]) assert.ok(got.has(c), c);
  for (const c of ["#", "<", ">", "@"]) assert.ok(!got.has(c), c);
  // A letter drawn in a colour outside the ramp is not this font; no gold line, no look.
  rom[FONT_AT + 0x21 * 32 + 8] = 0x90;
  assert.equal(readAladdinStyle(rom), null);
  rom[FONT_AT + 0x21 * 32 + 8] = 0x40;
  rom[LINE_AT + 9] = 0;
  assert.equal(readAladdinStyle(rom), null);
});

const romFile = findGames().find((g) => g.known.game.id === "aladdin")?.path;
const state = localPath("states/aladdin/market_waiting.state");

test("the real ROM: the letters the game copies at power-on, and the look sent in a level", {
  skip: !romFile ? "no Aladdin ROM found" : !existsSync(state) ? "no market_waiting state" : false,
}, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(romFile!)));
  const look = readAladdinStyle(rom)!;
  assert.ok(look, "a look from the ROM");
  assert.equal(look.back, "#000000");
  assert.ok(contrast(look.text, look.back) > 12);
  assert.equal(chars(look).size, 0x3a - 4);

  // The game's own copy in video memory matches the ROM, and its opening shows the same gold line.
  const m = new Genesis(rom, { render: false });
  for (let f = 0; f < 100; f++) m.runFrame();
  assert.deepEqual(m.vdp.vram.subarray(0x7c0 * 32, 0x7fb * 32), rom.subarray(FONT_AT, FONT_AT + 0x3b * 32));
  for (let i = 0; i < 16; i++) assert.equal(m.vdp.cram[32 + i], (rom[LINE_AT + 2 * i]! << 8) | rom[LINE_AT + 2 * i + 1]!, `colour ${i}`);

  // In a level (whose tiles no longer hold the letters) the watcher still sends the look.
  m.restore(decodeState(new Uint8Array(readFileSync(state))) as MachineState);
  let sent: GameStyleView | null = null;
  const feed = {
    holding: false,
    push(kind: string, fields: Record<string, string>) {
      sent = gameStyleFromEvent({ frame: m.frame, kind, fields, data: new Uint8Array(0) });
    },
  };
  const watch = aladdinStyleWatch(m, feed as never);
  for (let f = 0; f < 90 && !sent; f++) {
    m.runFrame();
    watch.afterFrame();
  }
  assert.deepEqual(sent, look);
});
