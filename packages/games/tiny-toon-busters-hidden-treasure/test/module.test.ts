// Tiny Toon Adventures: the Tweaks fit a ROM in the library (found by library.ts; skipped without
// it) and leave the ROM's start-up word sum as it was.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { patchFits, patchValid, patchesOverlap, writePatch } from "../../../machine/src/patch.ts";
import { tinyToon } from "../../catalogue/games.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { HOUSE_RULES } from "../houserules.ts";

const found = findGames().find((g) => g.known.game.id === "tiny-toon-busters-hidden-treasure");

/** The game's own check (ROM $320): the 16-bit sum of the words from $200 to the end. */
function startupSum(rom: Uint8Array): number {
  let sum = 0;
  for (let p = 0x200; p + 1 < rom.length; p += 2) sum = (sum + ((rom[p] << 8) | rom[p + 1])) & 0xffff;
  return sum;
}

test("the module is the catalogue line with two Tweaks", () => {
  assert.equal(game.id, tinyToon.id);
  assert.equal(game.title, tinyToon.title);
  assert.deepEqual(
    HOUSE_RULES.map((r) => r.id),
    ["lives", "hits"],
  );
  for (const r of HOUSE_RULES) assert.ok(patchValid(r.patch, 0x80000), r.id);
  for (const a of HOUSE_RULES) for (const b of HOUSE_RULES) if (a !== b) assert.equal(patchesOverlap(a.patch, b.patch), false);
});

test("each Tweak fits a ROM in the library and keeps its start-up sum, alone and together", { skip: !found && "no ROM" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const sum = startupSum(rom);
  assert.equal(sum, (rom[0x18e] << 8) | rom[0x18f], "the header holds the sum");
  const all = rom.slice();
  for (const r of HOUSE_RULES) {
    assert.ok(patchFits(rom, r.patch), r.id);
    const one = rom.slice();
    writePatch(one, r.patch, true);
    assert.equal(startupSum(one), sum, r.id);
    writePatch(all, r.patch, true);
  }
  assert.equal(startupSum(all), sum, "all on together");
});
