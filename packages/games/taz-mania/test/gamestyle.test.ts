// Taz-Mania's Game theme reader (gamestyle.ts): made-up tiles first, then, with a local game file
// and a saved state (skipped without them), the look read from the console from power-on and
// again in a level, where the font's tiles stay.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { localPath } from "../../shared/localdata.ts";
import { contrast, gameStyleFromEvent, readGameStyle, styleGlyphs } from "../../shared/gamestyle.ts";
import type { GameStyleView } from "../../shared/gamestyle.ts";
import { lookFits } from "../../shared/panelstyle.ts";
import { FONT_TILE, LINE, TAZ_STYLE, tazStyleWatch } from "../gamestyle.ts";
import { text } from "../companion/panelstyle.ts";

const chars = (look: GameStyleView) => new Set(styleGlyphs(TAZ_STYLE, look).map((g) => String.fromCharCode(g.char)));
const accepted = (look: GameStyleView | null) => !!look && TAZ_STYLE.accept!(look);

test("white letters with a grey edge on black, at ASCII from the font's tile", () => {
  const vram = new Uint8Array(0x10000);
  const cram = new Uint16Array(64);
  // Every code a white bar with its grey edge across the top and a white stroke down.
  for (let code = 0x21; code <= 0x5a; code++) {
    const at = (FONT_TILE + code) * 32;
    vram.set([0xcc, 0xcc, 0xcc, 0xcd], at);
    for (let row = 1; row < 7; row++) vram[at + row * 4] = 0xcd;
  }
  cram[LINE * 16 + 12] = 0xeee;
  cram[LINE * 16 + 13] = 0xaaa;
  cram[LINE * 16 + 2] = 0x08e;
  const look = readGameStyle(TAZ_STYLE, { vram, cram, reg: new Uint8Array(32) })!;
  assert.ok(accepted(look));
  assert.equal(look.back, "#000000");
  assert.equal(lookFits(look, text), true);
  const got = chars(look);
  for (const c of ["A", "Z", "0", "9", "!", "?", ":", "-", ".", "%", "/"]) assert.ok(got.has(c), c);
  for (const c of ["&", "@", "a"]) assert.ok(!got.has(c), c);
  // A fade's grey is not the look; a letter in another colour is not the font.
  cram[LINE * 16 + 12] = 0x888;
  assert.equal(accepted(readGameStyle(TAZ_STYLE, { vram, cram, reg: new Uint8Array(32) })), false);
  cram[LINE * 16 + 12] = 0xeee;
  vram[(FONT_TILE + 0x41) * 32 + 8] = 0x90;
  assert.equal(readGameStyle(TAZ_STYLE, { vram, cram, reg: new Uint8Array(32) }), null);
});

const romFile = findGames().find((g) => g.known.game.id === "taz-mania")?.path;
const state = localPath("states/taz-mania/level-4.state");

test("the real game: the look from power-on with no buttons, and the same look in a level", {
  skip: !romFile ? "no Taz-Mania ROM found" : !existsSync(state) ? "no level-4 state" : false,
}, () => {
  const m = new Genesis(new Uint8Array(readFileSync(romFile!)), { render: false });
  let sent: GameStyleView | null = null;
  const feed = {
    holding: false,
    push(kind: string, fields: Record<string, string>) {
      sent = gameStyleFromEvent({ frame: m.frame, kind, fields, data: new Uint8Array(0) });
    },
  };
  const watch = tazStyleWatch(m, feed as never);
  for (let f = 0; f < 300 && !sent; f++) {
    m.runFrame();
    watch.afterFrame();
  }
  const look: GameStyleView = sent!;
  assert.ok(look, "a look on the logo");
  assert.equal(look.text, "#eeeeee");
  assert.ok(contrast(look.text, look.back) > 15);
  assert.equal(lookFits(look, text), true);
  const got = chars(look);
  for (const c of "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789") assert.ok(got.has(c), c);

  m.restore(decodeState(new Uint8Array(readFileSync(state))) as MachineState);
  watch.reset();
  sent = null;
  for (let f = 0; f < 90 && !sent; f++) {
    m.runFrame();
    watch.afterFrame();
  }
  assert.deepEqual(sent, look);
});
