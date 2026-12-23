// The Tweaks (houserules.ts). The first test needs nothing. The others need a ROM found by
// library.ts, and are skipped without it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis } from "../../../machine/src/genesis.ts";
import { patchFits, patchValid } from "../../../machine/src/patch.ts";
import { findGames } from "../../library.ts";
import {
  FAST_WALKING,
  NO_RANDOM_BATTLES,
  REWARDS_X15,
  REWARDS_X2,
  REWARDS_X3,
  THIRD_RANDOM_BATTLES,
  TWO_THIRDS_RANDOM_BATTLES,
  houseRules,
  ENC_JP,
  HALF_JP,
  HALF_RANDOM_BATTLES,
  WALK_JP,
} from "../houserules.ts";
import { FACTS, game } from "../module.ts";

const ps3 = findGames().find((g) => g.known.game.id === "phantasy-star-3");
const ps2 = findGames().find((g) => g.known.game.id === "phantasy-star-2");
const ps4 = findGames().find((g) => g.known.game.id === "phantasy-star-4");
const noPs3 = ps3 ? false : "no Phantasy Star III ROM found";
const readRom = (path: string) => new Uint8Array(readFileSync(path));

/** The sum the game's startup makes: words from $200 through the header's end address. */
function headerSum(rom: Uint8Array): number {
  const end = ((rom[0x1a4] << 24) | (rom[0x1a5] << 16) | (rom[0x1a6] << 8) | rom[0x1a7]) & 0xffffff;
  let sum = 0;
  for (let a = 0x200; a <= end; a += 2) sum = (sum + ((rom[a] << 8) | rom[a + 1])) & 0xffff;
  return sum;
}

function wordDelta(patch: typeof NO_RANDOM_BATTLES): number {
  let delta = 0;
  for (const one of patch.edits) {
    for (let i = 0; i < one.expect.length; i += 2) {
      const was = (one.expect[i] << 8) | one.expect[i + 1];
      const now = (one.put[i] << 8) | one.put[i + 1];
      delta = (delta + (now - was)) & 0xffff;
    }
  }
  return delta;
}

test("the game module offers the three rules, and each patch's word-sum change is zero", () => {
  assert.equal(game.houseRules, houseRules);
  assert.deepEqual(
    houseRules.map((r) => [r.id, r.label, r.normal, r.changed]),
    [
      ["walking", "Walking speed", "Normal", "Fast"],
      ["encounters", "Random encounters", "Normal", "Off"],
      ["rewards", "Battle rewards", "Normal", "x2"],
    ],
  );
  for (const patch of [
    NO_RANDOM_BATTLES,
    FAST_WALKING,
    HALF_RANDOM_BATTLES,
    ENC_JP,
    WALK_JP,
    HALF_JP,
    TWO_THIRDS_RANDOM_BATTLES,
    THIRD_RANDOM_BATTLES,
    REWARDS_X2,
    REWARDS_X15,
    REWARDS_X3,
  ]) {
    assert.ok(patchValid(patch, FACTS.romSize), patch.id);
    assert.equal(wordDelta(patch), 0, patch.id);
  }
  assert.equal(FAST_WALKING.edits.at(-1)?.at, 0x68e32);
});

test("the walking patch fits this ROM, keeps the header and the word sum, and comes off byte for byte", { skip: noPs3 }, () => {
  const rom = readRom(ps3!.path);
  const header = (rom[0x18e] << 8) | rom[0x18f];
  assert.equal(headerSum(rom), header);
  assert.equal(header, 0x3a33);
  const m = new Genesis(rom);
  assert.equal(m.applyPatch(FAST_WALKING), "done");
  assert.equal(headerSum(m.rom), header);
  assert.equal((m.rom[0x18e] << 8) | m.rom[0x18f], header);
  assert.equal(m.rom[0x3092], 0x4e);
  assert.equal(m.removePatch(FAST_WALKING.id), "done");
  assert.deepEqual(m.rom, rom);
});

test("the walking patch is refused on another game's ROM and changes no byte", { skip: noPs3 }, () => {
  for (const other of [ps2, ps4]) {
    assert.ok(other, "the other game's ROM was not found");
    const rom = readRom(other!.path);
    const before = rom.slice();
    const m = new Genesis(rom);
    assert.equal(patchFits(rom, FAST_WALKING), false);
    assert.equal(m.applyPatch(FAST_WALKING), "mismatch");
    assert.equal(m.hasPatch(FAST_WALKING.id), false);
    assert.deepEqual(m.rom, before);
    assert.deepEqual(rom, before);
  }
});
