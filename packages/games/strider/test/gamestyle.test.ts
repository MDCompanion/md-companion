// Strider's Game theme reader (gamestyle.ts): made-up tiles first, then, with a local game file
// and a saved stage (skipped without them), the look read from the status bar in play and passed
// to the panels.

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
import { BAR_BACK, BAR_CHARS, BAR_FONT, DRAWN, STRIDER_STYLE, striderFontVdp } from "../gamestyle.ts";
import { observer } from "../panels.ts";
import { game } from "../module.ts";
import { text } from "../companion/panelstyle.ts";

const ALL = "-0123456789:ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const chars = (look: GameStyleView) =>
  styleGlyphs(STRIDER_STYLE, look)
    .map((g) => String.fromCharCode(g.char))
    .join("");

/** Every letter within the seven rows the panels' font gives a capital: nothing clips in a title or a tab. */
function fitsSevenRows(look: GameStyleView) {
  for (const g of styleGlyphs(STRIDER_STYLE, look)) {
    assert.ok(Array.from(g.rows).some(Boolean), String.fromCharCode(g.char) + " is drawn");
    assert.ok(!Array.from(g.rows).slice(7).some(Boolean), String.fromCharCode(g.char) + " fits seven rows");
  }
}

function madeUpBar() {
  const vram = new Uint8Array(0x10000);
  // Each of the bar's characters a stroke of colour 12 with its shadow (10) under it, on 15.
  for (let i = 0; i < BAR_CHARS.length; i++) {
    const tile = vram.subarray((BAR_FONT + i) * 32, (BAR_FONT + i + 1) * 32);
    tile.fill(0xff);
    if (BAR_CHARS[i] !== "\0") tile.set([0xcc, 0xcf, 0xaa, 0xaf], 8);
    else tile.set([0x12, 0x34], 8); // the hero's picture and the health bar: never letters
  }
  vram.fill(0xff, BAR_BACK * 32, BAR_BACK * 32 + 32);
  const cram = new Uint16Array(64);
  cram[10] = 0x026;
  cram[12] = 0x28e;
  cram[15] = 0x222;
  cram[3] = 0x0e0; // another colour of the line, never part of the look
  return { vram, cram, reg: new Uint8Array(24) };
}

test("orange capitals with a dark shadow on dark grey in palette line 0, a whole alphabet", () => {
  const bar = madeUpBar();
  const vdp = striderFontVdp(bar)!;
  assert.equal(vdp.cram[3], 0);
  const look = readGameStyle(STRIDER_STYLE, vdp)!;
  assert.ok(look);
  assert.equal(look.back, "#222222");
  assert.equal(look.text, "#ee8822");
  assert.ok(contrast(look.text, look.back) >= 4.5);
  assert.equal(look.accents, "shadow=#662200");
  assert.equal(lookFits(look, text), true);
  assert.equal(chars(look), ALL);
  fitsSevenRows(look);
  // The drawn letters are the ten the game lacks.
  assert.deepEqual(Object.keys(DRAWN).sort().join(""), "GJKLQVWXYZ");
  for (const rows of Object.values(DRAWN)) assert.ok(rows.length === 7 && rows.every((r) => r.length === 7));
  // A letter in another colour is not the bar's font.
  bar.vram[(BAR_FONT + 0x0c) * 32 + 12] = 0x31;
  assert.equal(readGameStyle(STRIDER_STYLE, striderFontVdp(bar)!), null);
  // No text colour (a fade to black): nothing to read.
  bar.cram[12] = 0;
  assert.equal(striderFontVdp(bar), null);
});

const romFile = findGames().find((g) => g.known.game.id === "strider")?.path;
const state = join(process.env.STRIDER_STATES ?? localPath("states/strider"), "play.state");

test("the real game: the look from the status bar a second into a loaded stage, and on the panels", {
  skip: !romFile ? "no Strider ROM found" : !existsSync(state) ? "no play state" : false,
}, async () => {
  const m = new Genesis(cartridgeImage(new Uint8Array(readFileSync(romFile!))), { render: false });
  m.restore(decodeState(new Uint8Array(readFileSync(state))) as MachineState);
  const stored = new Map<string, Uint8Array>();
  const obs = observer({
    keys: async () => [...stored.keys()],
    get: async (k) => stored.get(k) ?? null,
    set: async (k, v) => void stored.set(k, v),
  });
  let sent: GameStyleView | null = null;
  let sends = 0;
  const feed = {
    holding: false,
    push(kind: string, fields: Record<string, string>, data?: Uint8Array) {
      const ev = { frame: m.frame, kind, fields, data: data ?? new Uint8Array(0) };
      if (gameStyleFromEvent(ev)) {
        sent = gameStyleFromEvent(ev);
        sends++;
      }
      obs.take(m.frame, m.ram, [ev]);
    },
  };
  const watch = game.watch!(m, feed as never);
  let played = 0;
  for (; played < 120 && !sent; played++) {
    m.runFrame();
    watch.afterFrame();
  }
  const look = sent as GameStyleView | null;
  assert.ok(look, "a look within two seconds");
  assert.equal(look.back, "#222222");
  assert.equal(look.text, "#ee8822");
  assert.equal(chars(look), ALL);
  fitsSevenRows(look);
  assert.equal(lookFits(look, text), true);
  assert.deepEqual(obs.views().gameStyle, look);
  // The game's own letters, as the bar holds them: T is a bar over a one-pixel stem.
  const t = styleGlyphs(STRIDER_STYLE, look).find((g) => g.char === 0x54)!;
  assert.deepEqual(Array.from(t.rows).slice(0, 2), [0xfe, 0x10]);
  // Playing on sends nothing new: the look holds still.
  for (let f = 0; f < 300; f++) {
    m.runFrame();
    watch.afterFrame();
  }
  assert.equal(sends, 1);
});
