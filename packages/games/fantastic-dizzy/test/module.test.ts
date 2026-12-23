// Fantastic Dizzy: the Tweaks fit a ROM in the library (found by library.ts; skipped without it),
// and with buttons only Dizzy dies once in the opening house: the original takes a life, the lives
// Tweak does not; in the hidden subgame menu (by its public code) the jigsaw's hourglass and the
// sea's air run down in the original and stand still with their Tweaks. The Tweaks
// also keep the ROM's word sum (houserules.ts), which is not tested here.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { patchFits, patchValid, patchesOverlap, writePatch } from "../../../machine/src/patch.ts";
import { fantasticDizzy } from "../../catalogue/games.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { FROZEN_PUZZLE_CLOCK, HOUSE_RULES, INFINITE_AIR, INFINITE_LIVES } from "../houserules.ts";

const found = findGames().find((g) => g.known.game.id === "fantastic-dizzy");

test("the module is the catalogue line with three Tweaks", () => {
  assert.equal(game.id, fantasticDizzy.id);
  assert.equal(game.title, fantasticDizzy.title);
  assert.deepEqual(
    HOUSE_RULES.map((r) => r.id),
    ["lives", "air", "puzzle-clock"],
  );
  for (const r of HOUSE_RULES) assert.ok(patchValid(r.patch, 0x80000), r.id);
  for (const a of HOUSE_RULES) for (const b of HOUSE_RULES) if (a !== b) assert.equal(patchesOverlap(a.patch, b.patch), false);
});

test("each Tweak fits a ROM in the library", { skip: !found && "no ROM" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  for (const r of HOUSE_RULES) assert.ok(patchFits(rom, r.patch), r.id);
});

/**
 * Four Starts into the opening house; right, onto the small cabinet by the door and over it through
 * the torch flame (the star on the cabinet is taken on the way); then 44 times back left and through
 * the flame again. Each pass adds 1 or 2 to the damage word ($FF8138); at 64 Dizzy dies (the check at
 * $3F08), and the game takes the life once a button is pressed on the screen that follows.
 */
function toADeath(): [number, string][] {
  const list: [number, string][] = [
    [300, ""],
    [5, "Start"],
    [199, ""],
    [5, "Start"],
    [199, ""],
    [5, "Start"],
    [199, ""],
    [5, "Start"],
    [83, ""],
  ];
  list.push([40, "Right"], [5, "Right+C"], [60, "Right"], [5, "Right+C"], [30, "Right"], [5, "Right+C"], [60, "Right"]);
  for (let i = 0; i < 44; i++) list.push([25, "Left"], [5, "Left+C"], [40, ""], [5, "Right+C"], [60, "Right"]);
  list.push([100, ""], [5, "C"], [100, ""], [5, "C"], [300, ""]);
  return list;
}

function livesThroughADeath(rom: Uint8Array): { lives: number[]; damage: number } {
  const m = new Genesis(rom);
  const lives: number[] = [];
  let damage = 0;
  for (const [frames, button] of toADeath()) {
    const mask = button ? button.split("+").reduce((k, b) => k | buttonMask(b), 0) : 0;
    for (let i = 0; i < frames; i++) {
      m.setButtons(0, mask);
      m.runFrame();
      const l = (m.ram[0x8148] << 8) | m.ram[0x8149];
      if (lives[lives.length - 1] !== l) lives.push(l);
      damage = Math.max(damage, (m.ram[0x8138] << 8) | m.ram[0x8139]);
    }
  }
  return { lives, damage };
}

test("a death in the opening house: the original takes a life, the lives Tweak does not", { skip: !found && "no ROM" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const off = livesThroughADeath(rom);
  assert.equal(off.damage, 64, "the damage bar filled");
  assert.deepEqual(off.lives.slice(-2), [2, 1], "a life lost");
  const patched = rom.slice();
  writePatch(patched, INFINITE_LIVES, true);
  const on = livesThroughADeath(patched);
  assert.equal(on.damage, 64, "the damage bar filled with the Tweak too");
  assert.equal(on.lives[on.lives.length - 1], 2, "no life lost");
});

/**
 * The hidden subgame menu: two Starts to the title, the public code
 * (from almarsguides.com's Fantastic Dizzy page)
 * Right, Up, B, A, Down, Up, B, Down, Up, B there, then Down `downs` times and Start.
 * 0 is Puzzle Hole (a timed jigsaw), 2 is Bubble (the walk off the pirate's plank into the sea).
 */
function toSubgame(downs: number): [number, string][] {
  const list: [number, string][] = [
    [300, ""],
    [5, "Start"],
    [199, ""],
    [5, "Start"],
    [150, ""],
  ];
  for (const b of ["Right", "Up", "B", "A", "Down", "Up", "B", "Down", "Up", "B"]) list.push([4, b], [8, ""]);
  list.push([150, ""]);
  for (let i = 0; i < downs; i++) list.push([8, "Down"], [20, ""]);
  list.push([8, "Start"]);
  return list;
}

/** Runs the list, then `frames` more with nothing held, sampling a RAM word at the given frames after. */
function wordAfter(rom: Uint8Array, list: [number, string][], at: number, samples: number[]): number[] {
  const m = new Genesis(rom);
  for (const [frames, button] of list) {
    const mask = button ? button.split("+").reduce((k, b) => k | buttonMask(b), 0) : 0;
    for (let i = 0; i < frames; i++) {
      m.setButtons(0, mask);
      m.runFrame();
    }
  }
  const out: number[] = [];
  for (let f = 1; f <= Math.max(...samples); f++) {
    m.setButtons(0, 0);
    m.runFrame();
    if (samples.includes(f)) out.push((m.ram[at] << 8) | m.ram[at + 1]);
  }
  return out;
}

test("the puzzle clock: the jigsaw's hourglass runs down in the original and stands still with the Tweak", {
  skip: !found && "no ROM",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  // $FF910A is the hourglass (a step each time the clock word $FF9108 passes 180).
  const off = wordAfter(rom, toSubgame(0), 0x910a, [700, 1500]);
  assert.ok(off[1] > off[0], `the sand ran: ${off}`);
  const patched = rom.slice();
  writePatch(patched, FROZEN_PUZZLE_CLOCK, true);
  const on = wordAfter(patched, toSubgame(0), 0x910a, [700, 1500]);
  assert.deepEqual(on, [0, 0], "the sand stood still");
});

test("air under water: the air runs down in the sea in the original and stays full with the Tweak", { skip: !found && "no ROM" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  // $FF9126 is the air: it fills to 8192 on the plank and runs down a step a frame in the water.
  const off = wordAfter(rom, toSubgame(2), 0x9126, [1800, 2400]);
  assert.ok(off[0] < 8192 && off[1] < off[0], `the air ran down: ${off}`);
  const patched = rom.slice();
  writePatch(patched, INFINITE_AIR, true);
  const on = wordAfter(patched, toSubgame(2), 0x9126, [1800, 2400]);
  assert.deepEqual(on, [8192, 8192], "the air stayed full");
});

test("all six practice starts lack a scrolling room", { skip: !found }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  for (let row = 0; row < 6; row++) {
    const inputs = toSubgame(row);
    assert.deepEqual(wordAfter(rom, inputs, 0x90ae, [120]), [row], "menu selection");
    assert.deepEqual(wordAfter(rom, inputs, 0x8048, [120, 300, 500]), [0, 0, 0], "practice " + row);
  }
});
