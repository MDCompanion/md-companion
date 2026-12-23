// Gauntlet IV's Game theme reader (gamestyle.ts): made-up tiles first, then, with a local game file
// and a saved maze (skipped without them), the look the watcher sends in play and nothing before a
// maze.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { localPath } from "../../shared/localdata.ts";
import { contrast, gameStyleFromEvent, readGameStyle, styleGlyphs } from "../../shared/gamestyle.ts";
import type { GameStyleView } from "../../shared/gamestyle.ts";
import { lookFits } from "../../shared/panelstyle.ts";
import { GAUNTLET_STYLE } from "../gamestyle.ts";
import { G4PanelObserver } from "../artmap.ts";
import { game } from "../module.ts";
import { text } from "../companion/panelstyle.ts";

const chars = (look: GameStyleView) => new Set(styleGlyphs(GAUNTLET_STYLE, look).map((g) => String.fromCharCode(g.char)));

test("white capitals on the space tile's black, in the words' palette line", () => {
  const vram = new Uint8Array(0x10000);
  // The space: all colour 1. Every code a bar of colour 2 across its top row on colour 1.
  vram.fill(0x11, 0x601 * 32, 0x601 * 32 + 32);
  for (let code = 1; code <= 0x3a; code++) {
    const at = (0x601 + code) * 32;
    vram.fill(0x11, at, at + 32);
    vram.fill(0x22, at, at + 4);
  }
  const cram = new Uint16Array(64);
  cram[33] = 0;
  cram[34] = 0x0eee;
  cram[46] = 0x0888;
  const look = readGameStyle(GAUNTLET_STYLE, { vram, cram, reg: new Uint8Array(24) })!;
  assert.ok(look);
  assert.equal(look.back, "#000000");
  assert.equal(look.text, "#eeeeee");
  assert.equal(look.accents, "grey=#888888");
  assert.equal(lookFits(look, text), true);
  const got = chars(look);
  for (const c of ["A", "Z", "0", "9", "!", "?", ":", "-", ".", "/"]) assert.ok(got.has(c), c);
  assert.equal(got.size, 0x3a - 1, "every code but the multiply sign");
  // A letter with a third colour is not the font.
  vram[(0x601 + 0x22) * 32 + 8] = 0x31;
  assert.equal(readGameStyle(GAUNTLET_STYLE, { vram, cram, reg: new Uint8Array(24) }), null);
});

const romFile = findGames().find((g) => g.known.game.id === "gauntlet-4")?.path;
const state = join(process.env.GAUNTLET4_STATES ?? localPath("states/gauntlet-4"), "maze-level1.state");

test("the real game: nothing before a maze, then the look in play reaches the panels", {
  skip: !romFile ? "no Gauntlet IV ROM found" : !existsSync(state) ? "no maze-level1 state" : false,
}, async () => {
  const m = new Genesis(new Uint8Array(readFileSync(romFile!)), { render: false });
  const obs = new G4PanelObserver();
  let sent: GameStyleView | null = null;
  const feed = {
    holding: false,
    push(kind: string, fields: Record<string, string>, data?: Uint8Array) {
      const ev = { frame: m.frame, kind, fields, data: data ?? new Uint8Array(0) };
      sent = gameStyleFromEvent(ev) ?? sent;
      obs.take(m.frame, m.ram, [ev]);
    },
  };
  const watch = game.watch!(m, feed as never);
  // The title and its menus keep other tiles where the font lives: no look is sent there.
  for (let f = 0; f < 600; f++) {
    m.runFrame();
    watch.afterFrame();
  }
  assert.equal(sent, null);
  m.restore(decodeState(new Uint8Array(readFileSync(state))) as MachineState);
  watch.reset();
  for (let f = 0; f < 120 && !sent; f++) {
    m.runFrame();
    watch.afterFrame();
  }
  const look = sent as GameStyleView | null;
  assert.ok(look, "a look in the maze");
  assert.equal(look.back, "#000000");
  assert.ok(contrast(look.text, look.back) > 12);
  assert.equal(chars(look).size, 0x3a - 1);
  assert.equal(lookFits(look, text), true);
  await Promise.resolve();
  assert.deepEqual(obs.views().gameStyle, look);
});
