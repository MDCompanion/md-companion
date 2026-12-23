// Gods: the Tweaks fit a ROM in the library (found by library.ts; skipped without it), and with
// buttons only the hero dies once in the first level: the original takes a life, the lives Tweak
// does not. The game does not check its ROM, so no sum is kept.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { patchFits, patchValid, patchesOverlap, writePatch } from "../../../machine/src/patch.ts";
import { gods } from "../../catalogue/games.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { HOUSE_RULES, INFINITE_LIVES } from "../houserules.ts";

const found = findGames().find((g) => g.known.game.id === "gods");

test("the module is the catalogue line with two Tweaks", () => {
  assert.equal(game.id, gods.id);
  assert.equal(game.title, gods.title);
  assert.deepEqual(
    HOUSE_RULES.map((r) => r.id),
    ["energy", "lives"],
  );
  for (const r of HOUSE_RULES) assert.ok(patchValid(r.patch, 0x100000), r.id);
  assert.equal(patchesOverlap(HOUSE_RULES[0].patch, HOUSE_RULES[1].patch), false);
});

test("each Tweak fits a ROM in the library", { skip: !found && "no ROM" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  for (const r of HOUSE_RULES) assert.ok(patchFits(rom, r.patch), r.id);
});

/**
 * Start twice, then right to the wall, back to the ladder, up it, and right along the top into the
 * enemies there: their hits take the energy bar below zero at about frame 1,476. Lives at $FFF1CC.
 */
const TO_A_DEATH: [number, string][] = [
  [300, ""],
  [5, "Start"],
  [195, ""],
  [5, "Start"],
  [295, ""],
  [250, "Right"],
  [40, "Left"],
  [140, "Up"],
  [400, "Right"],
  [400, "Left"],
  [400, "Right"],
];

function livesAfterDeath(rom: Uint8Array): { lives: number[]; died: boolean } {
  const m = new Genesis(rom);
  const lives: number[] = [];
  let died = false;
  for (const [frames, button] of TO_A_DEATH) {
    for (let i = 0; i < frames; i++) {
      m.setButtons(0, button ? buttonMask(button) : 0);
      m.runFrame();
      const l = (m.ram[0xf1cc] << 8) | m.ram[0xf1cd];
      if (lives[lives.length - 1] !== l) lives.push(l);
      if (m.frame > 800 && (((m.ram[0xef3c] << 8) | m.ram[0xef3d]) << 16) >> 16 < 0) died = true; // the bar below zero: a death
    }
  }
  return { lives, died };
}

test("a death in the first level: the original takes a life, the lives Tweak does not", { skip: !found && "no ROM" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const off = livesAfterDeath(rom);
  assert.equal(off.died, true, "the hero died");
  assert.deepEqual(off.lives.slice(-2), [2, 1], "a life lost");
  const patched = rom.slice();
  writePatch(patched, INFINITE_LIVES, true);
  const on = livesAfterDeath(patched);
  assert.equal(on.died, true, "the hero died with the Tweak too");
  assert.equal(on.lives[on.lives.length - 1], 2, "no life lost");
});
