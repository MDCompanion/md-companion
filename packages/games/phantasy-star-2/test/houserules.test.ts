// The Tweaks (houserules.ts). The first tests need nothing; the others need a ROM found by library.ts,
// and are skipped without it. tools/housecheck.ts runs the long walks.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { Genesis } from "../../../machine/src/genesis.ts";
import { masksPerFrame } from "../../../machine/src/script.ts";
import { patchFits, patchValid } from "../../../machine/src/patch.ts";
import { findGames } from "../../library.ts";
import {
  FAST_WALKING,
  HALF_RANDOM_BATTLES,
  NO_RANDOM_BATTLES,
  REWARDS_X15,
  REWARDS_X2,
  REWARDS_X3,
  THIRD_RANDOM_BATTLES,
  TWO_THIRDS_RANDOM_BATTLES,
  halfPatchFor,
  houseRules,
  rewardsX15For,
  rewardsX2For,
  rewardsX3For,
  thirdPatchFor,
  twoThirdsPatchFor,
  walkingPatchFor,
} from "../houserules.ts";
import type { RomPatch } from "../../../machine/src/patch.ts";
import { FACTS, game } from "../module.ts";

const ROOT = resolve(import.meta.dirname, "../../../..");
const ps2 = findGames().find((g) => g.known.game.id === "phantasy-star-2");
const ps4 = findGames().find((g) => g.known.game.id === "phantasy-star-4");
const noPs2 = ps2 ? false : "no Phantasy Star II ROM found";
const noPs4 = ps4 ? false : "no Phantasy Star IV ROM found";
const readRom = (path: string) => new Uint8Array(readFileSync(path));
const sinkL = new Float32Array(4096);
const sinkR = new Float32Array(4096);

test("the game module offers the encounter rule, the walking rule and the reward rule, and each patch's word-sum change is zero", () => {
  assert.equal(game.houseRules, houseRules);
  assert.deepEqual(
    houseRules.map((r) => [r.id, r.label, r.normal, r.changed]),
    [
      ["walking", "Walking speed", "Normal", "Fast"],
      ["encounters", "Random encounters", "Normal", "Off"],
      ["rewards", "Battle rewards", "Normal", "x2"],
    ],
  );
  assert.equal(houseRules.length, 3);
  assert.ok(patchValid(NO_RANDOM_BATTLES, FACTS.romSize));
  assert.ok(patchValid(FAST_WALKING, FACTS.romSize));
  const edit = NO_RANDOM_BATTLES.edits[0];
  assert.equal(edit.at % 2, 0);
  assert.equal(edit.expect.length % 2, 0);
  const changed = edit.expect.flatMap((b, i) => (b === edit.put[i] ? [] : [edit.at + i]));
  assert.deepEqual(changed, [0x117de, 0x117e2]);
  assert.equal(wordDelta(NO_RANDOM_BATTLES), 0);
  assert.equal(wordDelta(FAST_WALKING), 0);
  const covered = FAST_WALKING.edits.flatMap((one) => one.expect.map((_, i) => one.at + i));
  assert.equal(covered.includes(0xbf6d7), false);
});

/** What a patch changes in the ROM's word sum (0: the startup check still passes). */
function wordDelta(patch: RomPatch): number {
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

test("each Tweak's second home (a ROM whose usual free space is taken) is valid, keeps the word sum and goes on", { skip: noPs2 }, () => {
  const rom = readRom(ps2!.path);
  const pairs: [RomPatch, (rom: Uint8Array) => RomPatch | null][] = [
    [FAST_WALKING, walkingPatchFor],
    [HALF_RANDOM_BATTLES, halfPatchFor],
    [TWO_THIRDS_RANDOM_BATTLES, twoThirdsPatchFor],
    [THIRD_RANDOM_BATTLES, thirdPatchFor],
    [REWARDS_X2, rewardsX2For],
    [REWARDS_X15, rewardsX15For],
    [REWARDS_X3, rewardsX3For],
  ];
  for (const [usual, patchFor] of pairs) {
    const taken = rom.slice();
    for (const e of usual.edits) if (e.expect.every((b) => b === 0xff)) taken.fill(0, e.at, e.at + e.expect.length);
    const other = patchFor(taken);
    assert.ok(other && other !== usual, usual.id);
    assert.ok(patchValid(other, FACTS.romSize), usual.id);
    assert.equal(wordDelta(other), 0, usual.id);
    assert.equal(new Genesis(taken).applyPatch(other), "done", usual.id);
  }
});

/** The sum the game's startup makes: words from $200 through the header's end address. */
function headerSum(rom: Uint8Array): number {
  const end = ((rom[0x1a4] << 24) | (rom[0x1a5] << 16) | (rom[0x1a6] << 8) | rom[0x1a7]) & 0xffffff;
  let sum = 0;
  for (let a = 0x200; a <= end; a += 2) sum = (sum + ((rom[a] << 8) | rom[a + 1])) & 0xffff;
  return sum;
}

test("both patches fit the US revision 02 ROM, keep its word sum, and come off byte for byte", { skip: noPs2 }, () => {
  const rom = readRom(ps2!.path);
  const header = (rom[0x18e] << 8) | rom[0x18f];
  assert.equal(headerSum(rom), header);
  assert.equal(rom[0xbf6d7], 0xff);
  for (const patch of [NO_RANDOM_BATTLES, FAST_WALKING]) assert.ok(patchFits(rom, patch));
  const m = new Genesis(rom);
  assert.equal(m.applyPatch(NO_RANDOM_BATTLES), "done");
  assert.equal(m.applyPatch(FAST_WALKING), "done");
  const patched = m.rom;
  assert.equal(headerSum(patched), header);
  assert.equal(patched[0x117de], 0x60);
  assert.equal(patched[0x117e2], 0x04);
  assert.equal(patched[0x38fc], 0x4e);
  assert.equal(patched[0xbf6d7], 0xff);
  assert.equal(patched[0xbf6d8], 0x4a);
  assert.equal(m.removePatch(FAST_WALKING.id), "done");
  assert.equal(m.removePatch(NO_RANDOM_BATTLES.id), "done");
  assert.deepEqual(m.rom, rom);
});

test("neither patch is applied to another game's ROM", { skip: noPs4 }, () => {
  const rom = readRom(ps4!.path);
  const at = rom[0x117de];
  const step = rom[0x38fc];
  const m = new Genesis(rom);
  for (const patch of [NO_RANDOM_BATTLES, FAST_WALKING]) {
    assert.equal(patchFits(rom, patch), false);
    assert.equal(m.applyPatch(patch), "mismatch");
    assert.equal(m.hasPatch(patch.id), false);
  }
  assert.equal(m.rom[0x117de], at);
  assert.equal(m.rom[0x38fc], step);
  assert.equal(rom[0x117de], at);
  assert.equal(rom[0x38fc], step);
});

test("random encounters off: the field script meets its battle on the same frame with the rule off, and none with it on", {
  skip: noPs2,
}, () => {
  const rom = readRom(ps2!.path);
  const masks = masksPerFrame(JSON.parse(readFileSync(resolve(ROOT, "packages/games/phantasy-star-2/scripts/field.script.json"), "utf8")));
  const plain = new Genesis(rom, { sound: true, battery: true });
  const patched = new Genesis(rom, { sound: true, battery: true });
  assert.equal(patched.applyPatch(NO_RANDOM_BATTLES), "done");
  let differ = -1;
  let battle = -1;
  let patchedBattle = -1;
  while (plain.frame < masks.length) {
    const mask = masks[plain.frame] ?? 0;
    plain.setButtons(0, mask);
    patched.setButtons(0, mask);
    plain.runFrame();
    patched.runFrame();
    plain.sound!.drain(sinkL, sinkR);
    patched.sound!.drain(sinkL, sinkR);
    if (battle < 0 && plain.ram[0xf600] === 0x14) battle = plain.frame;
    if (patchedBattle < 0 && patched.ram[0xf600] === 0x14) patchedBattle = patched.frame;
    if (differ < 0 && createHash("sha1").update(plain.ram).digest("hex") !== createHash("sha1").update(patched.ram).digest("hex"))
      differ = plain.frame;
  }
  assert.equal(battle, 8211);
  assert.equal(patchedBattle, -1);
  assert.equal(differ, battle);
});
