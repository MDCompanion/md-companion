// Each skill, from a saved position. Skipped when the ROM or that position is absent.
// No full route: the opening run is too long for npm test
// (`npm run bot -- --game phantasy-star-4 --route opening` runs it).

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { loadRom } from "../tools/sweep.ts";
import { createPilot } from "../bot/session.ts";
import { hpMaxOf, hpOf, inBattle, inControl, leaderX, leaderY, mapOf, modeOf, partyOf, routineOf, tpOf } from "../bot/read.ts";
import { localPath } from "../../shared/localdata.ts";
import { drawWide } from "../../../wideview/render.ts";

const rom = loadRom();
const statePath = (name: string) => localPath(`runtime/dev/${name}.state`);
const noRom = rom ? false : "no ROM: local/config.json or the ROM it names is absent";
const noState = (name: string) => (noRom ? noRom : existsSync(statePath(name)) ? false : `no saved position ${name}`);
const sinkL = new Float32Array(4096);
const sinkR = new Float32Array(4096);

function boot(name: string): Genesis {
  const m = new Genesis(rom!, { render: drawWide, sound: true });
  m.restore(decodeState(new Uint8Array(readFileSync(statePath(name)))) as MachineState);
  return m;
}

function play(m: Genesis, pilot: ReturnType<typeof createPilot>, frames: number, stop: () => boolean): number {
  for (let f = 0; f < frames; f++) {
    if (pilot.done()) pilot.advance();
    const b = pilot.buttons();
    m.setButtons(0, b ? buttonMask(b) : 0);
    m.runFrame();
    m.sound?.drain(sinkL, sinkR);
    if (stop()) return f;
  }
  return frames;
}

test("walk: from the town position the leader moves within 40 frames", { skip: noState("town") }, () => {
  const m = boot("town");
  const pilot = createPilot(rom!, m.ram, 0);
  const x0 = leaderX(m.ram);
  const y0 = leaderY(m.ram);
  play(m, pilot, 40, () => leaderX(m.ram) !== x0 || leaderY(m.ram) !== y0);
  assert.ok(leaderX(m.ram) !== x0 || leaderY(m.ram) !== y0, `${leaderX(m.ram)},${leaderY(m.ram)}`);
});

test("text: from the conversation position a press changes the routine or the window", { skip: noState("conversation") }, () => {
  const m = boot("conversation");
  const pilot = createPilot(rom!, m.ram, 0);
  const before = routineOf(m.ram) * 1000 + m.ram[0xec9a];
  play(m, pilot, 200, () => routineOf(m.ram) * 1000 + m.ram[0xec9a] !== before || modeOf(m.ram) !== 12);
  const after = routineOf(m.ram) * 1000 + m.ram[0xec9a];
  assert.ok(after !== before || modeOf(m.ram) !== 12, `routine ${routineOf(m.ram)} mode ${modeOf(m.ram)}`);
});

test("talk: from the town position the first talk reaches routine 12 on map 20", { skip: noState("town") }, () => {
  const m = boot("town");
  const pilot = createPilot(rom!, m.ram, 0);
  const frames = play(m, pilot, 8000, () => mapOf(m.ram) === 20 && routineOf(m.ram) === 12);
  assert.ok(frames < 8000, `not reached in 8000, ${pilot.facts()}`);
  assert.equal(mapOf(m.ram), 20);
  assert.equal(routineOf(m.ram), 12);
});

test("field heal: a member under the threshold is restored", { skip: noState("after_battle_2") }, () => {
  // After the second battle every member is under the line; the pilot restores the one it picks.
  const m = boot("after_battle_2");
  const before = hpOf(m.ram);
  const here: [number, number] = [leaderX(m.ram) >> 4, leaderY(m.ram) >> 4];
  const pilot = createPilot(rom!, m.ram, 0, {
    healBelow: Math.max(...before) + 1,
    segments: [{ map: mapOf(m.ram), cells: [here] }],
  });
  const rose = () => hpOf(m.ram).some((hp, i) => hp > before[i]);
  const frames = play(m, pilot, 4000, rose);
  assert.ok(frames < 4000, `still ${hpOf(m.ram).join(",")} after 4000`);
  // The rise is visible the frame after the cast. The count is taken on the next read.
  pilot.buttons();
  assert.ok(pilot.heals >= 1, `heals ${pilot.heals} after ${frames} frames, ${pilot.facts()}`);
});

test("a door that loads another map stops on that step", { skip: noState("field") }, () => {
  const m = boot("field");
  // Column 44, entered from the west on this row, loads map 16. The segment names map 29.
  const pilot = createPilot(rom!, m.ram, 0, {
    healBelow: 0,
    segments: [
      {
        map: 0,
        to: 29,
        step: 14,
        cells: [
          [46, 142],
          [33, 142],
          [44, 142],
        ],
      },
    ],
  });
  const frames = play(m, pilot, 8000, () => pilot.stuckNow!());
  assert.ok(frames < 8000, pilot.facts());
  assert.equal(pilot.done(), false);
  assert.equal(mapOf(m.ram), 16);
  assert.match(pilot.facts(), /step 14/);
});

test("a person in the way: the walk waits and then leaves that line", { skip: noState("town") }, () => {
  const m = boot("town");
  // The standing figure is on cell 44,15. The goal is past that cell, on the same row.
  const pilot = createPilot(rom!, m.ram, 0, {
    healBelow: 0,
    segments: [
      {
        map: 19,
        cells: [
          [48, 15],
          [40, 15],
        ],
      },
    ],
  });
  let waited = 0;
  let leftTheRow = false;
  for (let f = 0; f < 2500; f++) {
    const b = pilot.buttons();
    m.setButtons(0, b ? buttonMask(b) : 0);
    m.runFrame();
    m.sound?.drain(sinkL, sinkR);
    const cell = `${leaderX(m.ram) >> 4},${leaderY(m.ram) >> 4}`;
    if (cell === "45,15" || cell === "44,16" || cell === "44,14") leftTheRow = true;
    if (b === "" && leaderX(m.ram) >> 4 === 45 && leaderY(m.ram) >> 4 === 15) waited++;
    if (pilot.blocks > 0 || leftTheRow || leaderX(m.ram) >> 4 <= 40) break;
  }
  assert.ok(pilot.blocks > 0 || leftTheRow || waited > 8, `${pilot.facts()} waited ${waited}`);
});

test("battle: from the battle-menu position, control returns", { skip: noState("battle_menu") }, () => {
  const m = boot("battle_menu");
  const pilot = createPilot(rom!, m.ram, 0);
  assert.ok(inBattle(m.ram));
  const frames = play(m, pilot, 4000, () => inControl(m.ram));
  assert.ok(frames < 4000, `still ${pilot.facts()} after 4000`);
  assert.ok(inControl(m.ram));
});

test("party: hit points are read through the party list, in party order", { skip: noState("battle_menu") }, () => {
  const m = boot("battle_menu");
  // Three members from step 6 on; the records of members who have not joined are not read.
  assert.equal(partyOf(m.ram).length, 3);
  assert.equal(hpOf(m.ram).length, 3);
  assert.ok(hpMaxOf(m.ram).every((h) => h > 0));
});

test("battle heal: the restore is chosen by buttons and a member's hit points rise", { skip: noState("field_battle_menu") }, () => {
  const m = boot("field_battle_menu");
  const pilot = createPilot(rom!, m.ram, 0, { healBelow: 30, segments: [{ map: mapOf(m.ram), cells: [[1, 1]] }] });
  const tp0 = tpOf(m.ram).reduce((a, b) => a + b, 0);
  let rose = false;
  let before = hpOf(m.ram);
  for (let f = 0; f < 8000 && !inControl(m.ram); f++) {
    const b = pilot.buttons();
    m.setButtons(0, b ? buttonMask(b) : 0);
    m.runFrame();
    m.sound?.drain(sinkL, sinkR);
    const now = hpOf(m.ram);
    if (now.some((h, i) => h > before[i])) rose = true;
    before = now;
  }
  pilot.buttons();
  assert.ok(rose, pilot.facts());
  assert.ok(pilot.heals >= 1, `heals ${pilot.heals}`);
  assert.ok(tpOf(m.ram).reduce((a, b) => a + b, 0) < tp0);
});

test("a battle line walks again from its first cell when no battle came", { skip: noState("field") }, () => {
  const m = boot("field");
  const pilot = createPilot(rom!, m.ram, 0, {
    healBelow: 0,
    segments: [
      {
        map: 0,
        untilBattle: true,
        cells: [
          [46, 142],
          [45, 142],
        ],
      },
    ],
  });
  let reachedEnd = false;
  let walkedBack = false;
  for (let f = 0; f < 3000 && !walkedBack && !inBattle(m.ram); f++) {
    assert.equal(pilot.stuckNow!(), false, pilot.facts());
    const b = pilot.buttons();
    m.setButtons(0, b ? buttonMask(b) : 0);
    m.runFrame();
    m.sound?.drain(sinkL, sinkR);
    const cell = `${leaderX(m.ram) >> 4},${leaderY(m.ram) >> 4}`;
    if (cell === "45,142") reachedEnd = true;
    if (reachedEnd && cell === "46,142") walkedBack = true;
  }
  assert.ok(walkedBack || inBattle(m.ram), pilot.facts());
});
