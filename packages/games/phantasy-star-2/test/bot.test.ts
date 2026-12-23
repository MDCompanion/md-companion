// The route bot's steps, each from the nearest saved position. Skipped when the ROM or that
// position is absent. No full route: from power-on to Shure is about 280,000 frames, too long for
// npm test: `npm run bot -- --game phantasy-star-2 --route first-dungeon` runs it. Buttons only.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { localPath } from "../../shared/localdata.ts";
import { createPilot } from "../bot/session.ts";
import { SEGMENTS, type Segment } from "../bot/goals.ts";
import { hpMaxOf, hpOf, inControl, leaderX, leaderY, mapOf } from "../bot/read.ts";
import { panelViews } from "../panels.ts";

const found = findGames().find((g) => g.known.game.id === "phantasy-star-2");
const rom = found ? new Uint8Array(readFileSync(found.path)) : null;
const statePath = (name: string) => localPath(`states/phantasy-star-2/${name}.state`);
const skipFor = (name: string) =>
  !rom ? "no Phantasy Star II ROM found" : existsSync(statePath(name)) ? false : `needs states/phantasy-star-2/${name}.state`;
const step = (n: number) => SEGMENTS.find((s) => s.step === n)!;

function boot(name?: string): Genesis {
  const m = new Genesis(rom!);
  if (name) m.restore(decodeState(new Uint8Array(readFileSync(statePath(name)))) as MachineState);
  return m;
}

/** Runs the pilot until its segments are done; the frames used, or -1 when it stopped short. */
function follow(m: Genesis, segments: Segment[], frames: number, restShare = 0): number {
  const pilot = createPilot(rom!, m.ram, 0, { segments, restShare });
  for (let f = 0; f < frames; f++) {
    if (pilot.done()) {
      pilot.advance();
      if (pilot.done()) return f;
    }
    const b = pilot.buttons();
    m.setButtons(0, b ? buttonMask(b) : 0);
    m.runFrame();
    assert.equal(pilot.problem, "", pilot.facts());
    assert.equal(pilot.wiped(), false, pilot.facts());
  }
  return -1;
}

const cell = (m: Genesis) => `${leaderX(m.ram) >> 4},${leaderY(m.ram) >> 4}`;

test("step 1: the opening script from power-on reaches the field outside Paseo", { skip: !rom && "no Phantasy Star II ROM found" }, () => {
  const m = boot();
  assert.ok(follow(m, [step(1)], 8000) >= 0);
  assert.equal(mapOf(m.ram), 0);
  assert.equal(cell(m), "73,58");
});

test("step 2's healing: after the first battle the hurt party is healed at Paseo's hospital and back on the field", {
  skip: skipFor("ps2_battle"),
}, () => {
  const m = boot("ps2_battle");
  const grind: Segment = { ...step(2), untilLevel: undefined, untilBattles: 1 };
  assert.ok(follow(m, [grind], 30000, 1) >= 0);
  assert.equal(mapOf(m.ram), 0);
  assert.equal(hpOf(m.ram, 0), hpMaxOf(m.ram, 0));
  assert.equal(hpOf(m.ram, 1), hpMaxOf(m.ram, 1));
});

test("steps 3 and 4: from the field outside Paseo through the tube to the north side", { skip: skipFor("ps2_field") }, () => {
  const m = boot("ps2_field");
  assert.ok(follow(m, [step(3), step(4)], 20000) >= 0);
  for (let i = 0; i < 300 && !inControl(m.ram); i++) m.runFrame();
  assert.equal(mapOf(m.ram), 0);
  assert.equal(cell(m), "73,45");
});

test("the Map panel on Shure's ground floor draws the rooms seen, and walking adds more", { skip: skipFor("ps2_shure") }, () => {
  const m = boot("ps2_shure");
  const views = panelViews(null, rom);
  const seen = () => [...views(m.ram, m.frame).area.cells].filter((c) => c !== "0").length;
  const first = views(m.ram, m.frame);
  assert.equal(first.area.on, true);
  assert.equal(first.area.map, 0x17);
  assert.equal(first.areaTitle, "Map 23");
  assert.deepEqual([first.area.party?.x, first.area.party?.y], [24, 18]);
  const before = seen();
  assert.ok(before >= 40, `${before} blocks seen`);
  const pilot = createPilot(rom!, m.ram, 0, { segments: [{ step: 7, map: 0x17, cells: [[49, 31]] }] });
  for (let f = 0; f < 4000 && !pilot.done(); f++) {
    const b = pilot.buttons();
    m.setButtons(0, b ? buttonMask(b) : 0);
    m.runFrame();
    views(m.ram, m.frame);
  }
  assert.ok(pilot.done(), pilot.facts());
  assert.ok(seen() > before, `${seen()} after, ${before} before`);
});
