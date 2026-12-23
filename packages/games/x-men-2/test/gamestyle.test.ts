// X-Men 2's Game theme reader (gamestyle.ts): made-up tiles first, then, with a local game file
// and a saved stage (skipped without them), the look a hidden console finds when play never shows
// the font, and the same look again at once after a loaded position.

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
import { WAIT_FRAMES, XMEN2_STYLE, xmenFontVdp } from "../gamestyle.ts";
import { observer } from "../map.ts";
import { game } from "../module.ts";
import { text } from "../companion/panelstyle.ts";

const chars = (look: GameStyleView) => new Set(styleGlyphs(XMEN2_STYLE, look).map((g) => String.fromCharCode(g.char)));
const USED = 0x3a - 4;

test("yellow capitals with a darker edge on black, in palette line 3", () => {
  const vram = new Uint8Array(0x10000);
  // Every code a stroke of colour 15 with its edge in 14 across one row, on see-through 0.
  for (let code = 1; code <= 0x3a; code++) vram.set([0xfe, 0, 0, 0], (0x6c0 + code) * 32 + 8);
  const cram = new Uint16Array(64);
  cram[48 + 14] = 0x0aa;
  cram[48 + 15] = 0x0cc;
  cram[48 + 9] = 0x0e0; // a pulsing colour of the same line, never part of the look
  const vdp = xmenFontVdp({ vram, cram, reg: new Uint8Array(24) })!;
  assert.equal(vdp.cram[48 + 9], 0);
  const look = readGameStyle(XMEN2_STYLE, vdp)!;
  assert.ok(look);
  assert.equal(look.back, "#000000");
  assert.ok(contrast(look.text, look.back) > 8);
  assert.match(look.accents!, /^gold=#/);
  assert.equal(lookFits(look, text), true);
  const got = chars(look);
  for (const c of ["A", "Z", "0", "9", "!", "?", ":", "-", ".", "/", "&"]) assert.ok(got.has(c), c);
  assert.equal(got.size, USED, "every code but the copyright halves, the bullet and the blank");
  // A letter in another colour is play's graphics, not the font.
  vram[(0x6c0 + 0x21) * 32 + 12] = 0x31;
  assert.equal(readGameStyle(XMEN2_STYLE, xmenFontVdp({ vram, cram, reg: new Uint8Array(24) })!), null);
  // No text colour: nothing to read.
  cram[48 + 15] = 0;
  assert.equal(xmenFontVdp({ vram, cram, reg: new Uint8Array(24) }), null);
});

const romFile = findGames().find((g) => g.known.game.id === "x-men-2")?.path;
const state = join(process.env.XMEN2_STATES ?? localPath("states/x-men-2"), "siberia-start.state");

test("the real game: a stage never shows the font, a hidden console finds it, a loaded position gets it at once", {
  skip: !romFile ? "no X-Men 2 ROM found" : !existsSync(state) ? "no siberia-start state" : false,
}, async () => {
  const m = new Genesis(cartridgeImage(new Uint8Array(readFileSync(romFile!))), { render: false });
  m.restore(decodeState(new Uint8Array(readFileSync(state))) as MachineState);
  const obs = observer();
  let sent: GameStyleView | null = null;
  let sentAt = 0;
  const feed = {
    holding: false,
    push(kind: string, fields: Record<string, string>, data?: Uint8Array) {
      const ev = { frame: m.frame, kind, fields, data: data ?? new Uint8Array(0) };
      if (gameStyleFromEvent(ev)) {
        sent = gameStyleFromEvent(ev);
        sentAt++;
      }
      obs.take(m.frame, m.ram, [ev]);
    },
  };
  const watch = game.watch!(m, feed as never);
  let played = 0;
  for (; played < 2600 && !sent; played++) {
    m.runFrame();
    watch.afterFrame();
  }
  const look = sent as GameStyleView | null;
  assert.ok(look, "a look from the hidden console");
  assert.ok(played > WAIT_FRAMES, `not in the first frames (${played})`);
  assert.equal(look.back, "#000000");
  assert.ok(contrast(look.text, look.back) > 8);
  assert.equal(chars(look).size, USED);
  assert.equal(lookFits(look, text), true);
  await Promise.resolve();
  assert.deepEqual(obs.views().gameStyle, look);
  // A loaded position: the look again within a second, with no second run.
  m.restore(decodeState(new Uint8Array(readFileSync(state))) as MachineState);
  watch.reset();
  sent = null;
  for (let f = 0; f < 90 && !sent; f++) {
    m.runFrame();
    watch.afterFrame();
  }
  assert.deepEqual(sent, look);
  assert.equal(sentAt, 2);
});
