// Bart vs. the Space Mutants: the Tweaks fit the player's ROM (found by library.ts; skipped without
// it) and leave the ROM's start-up word sum as it was.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { patchFits, patchValid, patchesOverlap, writePatch } from "../../../machine/src/patch.ts";
import type { RomPatch } from "../../../machine/src/patch.ts";
import { bartVsTheSpaceMutants } from "../../catalogue/games.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { HOUSE_RULES } from "../houserules.ts";

const found = findGames().find((g) => g.known.game.id === "bart-vs-the-space-mutants");

/** The game's own check (ROM $7E3E0): the 16-bit sum of the words from $200 to $7FFFF. */
function startupSum(rom: Uint8Array): number {
  let sum = 0;
  for (let p = 0x200; p + 1 < rom.length; p += 2) sum = (sum + ((rom[p] << 8) | rom[p + 1])) & 0xffff;
  return sum;
}

const every = (): RomPatch[] => HOUSE_RULES.flatMap((r) => [r.patch, ...(r.more ?? []).map((c) => c.patch)]);

test("the module is the catalogue line with two Tweaks, the starting level with four choices", () => {
  assert.equal(game.id, bartVsTheSpaceMutants.id);
  assert.equal(game.title, bartVsTheSpaceMutants.title);
  assert.deepEqual(
    HOUSE_RULES.map((r) => r.id),
    ["lives", "level"],
  );
  for (const p of every()) assert.ok(patchValid(p, 0x80000), p.id);
  for (const r of HOUSE_RULES[1].more!) assert.equal(patchesOverlap(HOUSE_RULES[0].patch, r.patch), false);
});

test("each Tweak fits a ROM in the library and keeps its start-up sum, alone and with the other", { skip: !found && "no ROM" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const sum = startupSum(rom);
  assert.equal(sum, (rom[0x18e] << 8) | rom[0x18f], "the header holds the sum");
  for (const p of every()) {
    assert.ok(patchFits(rom, p), p.id);
    const one = rom.slice();
    writePatch(one, p, true);
    assert.equal(startupSum(one), sum, p.id);
    if (p !== HOUSE_RULES[0].patch) {
      writePatch(one, HOUSE_RULES[0].patch, true);
      assert.equal(startupSum(one), sum, `${p.id} with lives`);
    }
  }
});
