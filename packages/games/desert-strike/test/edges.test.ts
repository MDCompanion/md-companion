// The Strike games' wide view at the level's edges and over a reloaded tile set (wideview.ts,
// level.ts). With the ROMs in the library (found by library.ts, skipped without them), in flight reached
// by buttons from power-on and then flown by the pad to the edges: the view stays on, the level as
// read agrees with the game's plane, and past the edge the terrain is mirrored.
//
// The fault this guards: Desert Strike loads the sea's tile set on demand. After a flight inland it
// comes back at another place in video memory, and a level read with one base then disagreed with
// every sea cell, so the view dropped to the console's picture over the sea in the north-west.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { DESERT_LEVEL, wideView as desertView } from "../module.ts";
import { JUNGLE_LEVEL, wideView as jungleView } from "../../jungle-strike/module.ts";
import { agreement, LevelCache, readLevel, setBase, worldOrigin } from "../level.ts";
import type { StrikeFacts } from "../level.ts";
import { readHelicopter } from "../panels.ts";
import { mirrored } from "../wideview.ts";
import type { StrikeWideView } from "../wideview.ts";
import { drawWide } from "../../../wideview/render.ts";

type Pad = Parameters<typeof buttonMask>[0];

test("a cell past the level's edge is the mirrored cell, flipped", () => {
  assert.deepEqual(mirrored(0, 768), [0, false]);
  assert.deepEqual(mirrored(767, 768), [767, false]);
  assert.deepEqual(mirrored(-1, 768), [0, true]);
  assert.deepEqual(mirrored(-20, 768), [19, true]);
  assert.deepEqual(mirrored(768, 768), [767, true]);
  assert.deepEqual(mirrored(790, 768), [745, true]);
});

test("a level whose facts give its bases at a campaign's start reads without work RAM; one that does not reads as none", () => {
  const rom = new Uint8Array(0x200000);
  assert.equal(readLevel(rom, JUNGLE_LEVEL, 0), null);
  assert.equal(new LevelCache(rom, JUNGLE_LEVEL).get(0), null);
  // Desert Strike's facts are complete, but an empty ROM has no level to read.
  assert.equal(new LevelCache(rom, DESERT_LEVEL).get(0), null);
  assert.ok(DESERT_LEVEL.sets && DESERT_LEVEL.byteAdd !== null && DESERT_LEVEL.wordBase > 0);
});

/** To the game's first flight by buttons, then flown: each leg a facing (sixteenths of a turn, 0 east, 4 south) held for some frames. */
function fly(
  id: string,
  facts: StrikeFacts,
  start: [number, string][],
  view: (m: Genesis) => StrikeWideView,
  legs: [number, number][],
  each?: (m: Genesis, rules: StrikeWideView) => void,
) {
  const found = findGames().find((g) => g.known.game.id === id)!;
  const m = new Genesis(new Uint8Array(readFileSync(found.path)), { render: drawWide });
  const rules = view(m);
  rules.viewWidth = 640;
  rules.viewHeight = 360;
  for (const [frames, button] of start)
    for (let i = 0; i < frames; i++) {
      m.setButtons(0, button ? buttonMask(button as Pad) : 0);
      m.runFrame();
    }
  const levels = new LevelCache(m.rom, facts);
  const seen = { frames: 0, on: 0, agreed: 0, minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const [facing, frames] of legs)
    for (let i = 0; i < frames; i++) {
      const h = readHelicopter(m.ram, facts);
      const turn = (facing - (h ? Math.round(h.facing * 16) % 16 : 0) + 16) % 16;
      rules.beforeFrame();
      m.setButtons(0, buttonMask(turn === 0 ? "Up" : turn <= 8 ? "Right" : "Left"));
      m.runFrame();
      // The picture grows a second after flight is first seen; counted from then.
      if (!rules.ready() && seen.on === 0) continue;
      const level = levels.now(m.ram);
      assert.ok(level, `the level on frame ${m.frame}`);
      const a = agreement(m, facts, level);
      const o = worldOrigin(m, facts);
      seen.frames++;
      if (rules.ready()) seen.on++;
      if (a.agree >= a.of * 0.95) seen.agreed++;
      seen.minX = Math.min(seen.minX, o.x);
      seen.minY = Math.min(seen.minY, o.y);
      seen.maxX = Math.max(seen.maxX, o.x + 320);
      seen.maxY = Math.max(seen.maxY, o.y + 224);
      each?.(m, rules);
    }
  return { m, rules, seen, level: levels.now(m.ram)! };
}

const DESERT_START: [number, string][] = [
  [400, ""],
  [10, "Start"],
  [290, ""],
  [10, "Start"],
  [290, ""],
  [10, "Start"],
  [600, ""],
  [20, "Up"],
  [880, ""],
  [24, "Right"],
  [176, ""],
  [300, "Up"],
];
const JUNGLE_START: [number, string][] = [
  [1500, ""],
  [10, "Start"],
  [600, ""],
  [10, "Start"],
  [600, ""],
  [10, "Start"],
  [600, ""],
  [10, "Start"],
  [1200, ""],
  [100, "Up"],
];
const has = (id: string) => (findGames().some((g) => g.known.game.id === id) ? false : `no ${id} ROM found`);

test("desert-strike: inland and back over the north-west sea to the west and north edges, the sea's tiles reloaded elsewhere, the view stays on", {
  skip: has("desert-strike"),
}, () => {
  const sea = 0x43462; // a sea piece of campaign 1
  const base = (m: Genesis) => setBase(m.ram, m.rom, DESERT_LEVEL.sets!.list, DESERT_LEVEL.sets!.fixed, sea);
  const bases = new Set<number>();
  const { m, rules, seen, level } = fly(
    "desert-strike",
    DESERT_LEVEL,
    DESERT_START,
    desertView,
    [
      [12, 420],
      [8, 560],
      [12, 300],
      [0, 560],
      [12, 300],
      [8, 780],
      [12, 300],
      [0, 400],
    ],
    (machine) => bases.add(base(machine)),
  );
  assert.ok(seen.frames > 3500, `${seen.frames} frames in flight`);
  assert.ok(seen.on >= seen.frames * 0.99, `the view was on for ${seen.on} of ${seen.frames} frames`);
  assert.ok(seen.agreed >= seen.frames * 0.99, `the level agreed with the plane on ${seen.agreed} of ${seen.frames} frames`);
  assert.equal(seen.minX, 0, "the west edge was reached, and the camera stops there");
  assert.equal(seen.minY, 0, "the north edge was reached");
  // The cause: the sea's set left video memory inland and came back at another place.
  assert.equal(DESERT_LEVEL.wordBase, 0x333);
  assert.ok(bases.has(0x333) && bases.size > 1, `the sea's set was at ${[...bases].map((b) => b.toString(16)).join(", ")}`);
  // Past the edge the terrain is the level mirrored; the structures stop.
  const layer = DESERT_LEVEL.layer;
  assert.equal(level.width, 768);
  assert.equal(rules.tile(layer, 5, 9), level.cells[9 * 768 + 5]);
  assert.equal(rules.tile(layer, -6, 9), level.cells[9 * 768 + 5] ^ 0x0800);
  assert.equal(rules.tile(layer, 5, -10), level.cells[9 * 768 + 5] ^ 0x1000);
  assert.equal(rules.tile(1 - layer, -6, 9), DESERT_LEVEL.byteZero);
  assert.ok(m.frame > 0);
});

test("desert-strike: to the south edge and along it, the view stays on", { skip: has("desert-strike") }, () => {
  const { seen, level } = fly("desert-strike", DESERT_LEVEL, DESERT_START, desertView, [
    [4, 1050],
    [0, 300],
  ]);
  assert.ok(seen.on >= seen.frames * 0.99, `the view was on for ${seen.on} of ${seen.frames} frames`);
  assert.ok(seen.agreed >= seen.frames * 0.99, `the level agreed with the plane on ${seen.agreed} of ${seen.frames} frames`);
  assert.equal(seen.maxY, level.height * 8, "the south edge was reached, and the camera stops there");
});

test("jungle-strike: to the west edge and up it to the north edge, the view stays on", { skip: has("jungle-strike") }, () => {
  const { seen } = fly("jungle-strike", JUNGLE_LEVEL, JUNGLE_START, jungleView, [
    [8, 1000],
    [12, 1900],
  ]);
  assert.ok(seen.on >= seen.frames * 0.99, `the view was on for ${seen.on} of ${seen.frames} frames`);
  assert.ok(seen.agreed >= seen.frames * 0.99, `the level agreed with the plane on ${seen.agreed} of ${seen.frames} frames`);
  assert.equal(seen.minX, 0, "the west edge was reached");
  assert.equal(seen.minY, 0, "the north edge was reached");
});
