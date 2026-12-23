// ToeJam & Earl's Game theme reader (gamestyle.ts) and the Status panel's goal line: made-up tiles
// first, then, with a local game file (skipped without one), the look the watcher sends once a level
// is in play and nothing on the title screen.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Genesis } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { contrast, gameStyleFromEvent, readGameStyle, styleGlyphs } from "../../shared/gamestyle.ts";
import type { GameStyleView } from "../../shared/gamestyle.ts";
import { lookFits } from "../../shared/panelstyle.ts";
import { text } from "../companion/panelstyle.ts";
import { TOEJAM_STYLE } from "../gamestyle.ts";
import { game } from "../module.ts";
import { goalLine } from "../pagepanels.ts";
import { observer } from "../panels.ts";
import type { StatusView } from "../status.ts";

const chars = (look: GameStyleView) => new Set(styleGlyphs(TOEJAM_STYLE, look).map((g) => String.fromCharCode(g.char)));

test("yellow letters on the status bar's navy, a blend colour allowed, the purple border's nine tiles", () => {
  const vram = new Uint8Array(0x10000);
  const fill = (tile: number, byte: number) => vram.fill(byte, tile * 32, tile * 32 + 32);
  // Every code: colour 15, with a bar of colour 9 across its top row and a blend pixel (colour 7) under it.
  for (let code = 0; code <= TOEJAM_STYLE.lastCode; code++) {
    const at = (TOEJAM_STYLE.fontTile + code) * 32;
    fill(TOEJAM_STYLE.fontTile + code, 0xff);
    if (code > 0) {
      vram.fill(0x99, at, at + 4);
      vram[at + 4] = 0x7f;
    }
  }
  // The border: purple (13) on the edges, the navy fill in the middle.
  for (const t of TOEJAM_STYLE.frameTiles!) fill(t, 0xdd);
  fill(0x580, 0xff);
  const cram = new Uint16Array(64);
  cram[9] = 0x00ee;
  cram[15] = 0x0200;
  cram[13] = 0x0606;
  cram[5] = 0x008e;
  const look = readGameStyle(TOEJAM_STYLE, { vram, cram, reg: new Uint8Array(24) })!;
  assert.ok(look);
  assert.equal(look.text, "#eeee00");
  assert.ok(contrast(look.text, look.back) >= 7);
  assert.match(look.accents ?? "", /purple=#660066/);
  assert.match(look.accents ?? "", /orange=#ee8800/);
  assert.equal(lookFits(look, text), true);
  const got = chars(look);
  for (const c of ["a", "z", "0", "9", "?", "!", ".", ",", "'", "-"]) assert.ok(got.has(c), c);
  assert.equal(got.size, 26 + 10 + 6, "letters, digits and six marks; the other question marks left out");
});

test("the goal line: a piece here, the next one up, or a whole ship", () => {
  const status = (found: number, pieceLevels: number[], levels: number[]): StatusView => ({
    shipFound: found,
    shipTotal: 10,
    pieceLevels,
    players: levels.map((level, i) => ({
      player: (i + 1) as 1 | 2,
      level,
      lives: 3,
      health: 23,
      maxHealth: 23,
      rank: 1,
      rankName: "Wiener",
      points: 1,
      nextRankPoints: 40,
      bucks: 3,
      activePresent: null,
      pieceOnLevel: pieceLevels.includes(level),
    })),
  });
  assert.equal(goalLine(status(7, [4, 9, 12], [5])), "3 to find. Next one up: Level 9.");
  assert.equal(goalLine(status(7, [4, 9, 12], [9])), "A piece is on Level 9.");
  assert.equal(goalLine(status(8, [4, 9], [4, 9])), "A piece is on both your levels.");
  assert.equal(goalLine(status(9, [3], [20])), "1 to find. Next one up: Level 3.");
  assert.equal(goalLine(status(10, [], [20])), "Every piece found: the ship is whole.");
});

const romFile = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported")?.path;

test("the real game: nothing on the title screen, the look once a level is in play, carried to the panels", {
  skip: !romFile ? "no ToeJam & Earl (US REV00) ROM" : false,
}, async () => {
  const m = new Genesis(cartridgeImage(new Uint8Array(readFileSync(romFile!))), { render: false });
  const obs = await observer({ get: async () => null, set: async () => {}, keys: async () => [] });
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
  const run = (n: number) => {
    for (let f = 0; f < n; f++) {
      m.runFrame();
      watch.afterFrame();
    }
  };
  const press = (button: number, hold: number, wait: number) => {
    m.setButtons(0, button);
    run(hold);
    m.setButtons(0, 0);
    run(wait);
  };
  run(600);
  assert.equal(sent, null, "the title screen sends no look");
  // One player, onto the first island.
  press(1 << 7, 5, 60);
  press(1 << 7, 5, 60);
  press(1 << 1, 5, 20);
  press(1 << 7, 5, 60);
  press(1 << 7, 5, 300);
  const look = sent as GameStyleView | null;
  assert.ok(look, "a look arrives on Level 1");
  assert.equal(look.text, "#eeee00");
  assert.ok(contrast(look.text, look.back) >= 7);
  assert.match(look.accents ?? "", /purple=#[0-9a-f]{6},orange=#[0-9a-f]{6}/);
  assert.equal(chars(look).size, 42);
  obs.take(m.frame, m.ram, []);
  assert.deepEqual(obs.views().gameStyle, look, "the panels' views carry the look");
  assert.equal(obs.views().status?.pieceLevels.length, 10, "every piece is still to find at the start");
});
