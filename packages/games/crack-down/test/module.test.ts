// Crack Down: the Tweaks fit the player's ROM (found by library.ts; skipped without it), and the
// act is placed so the console's picture stays whole.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { patchFits, patchValid, patchesOverlap } from "../../../machine/src/patch.ts";
import { crackDown } from "../../catalogue/games.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { HOUSE_RULES } from "../houserules.ts";
import { ACT_HEIGHT, ACT_WIDTH, placeAct } from "../wideview.ts";

const found = findGames().find((g) => g.known.game.id === "crack-down");

test("the module is the catalogue line with four Tweaks and a wide view", () => {
  assert.equal(game.id, crackDown.id);
  assert.equal(game.title, crackDown.title);
  assert.deepEqual(
    HOUSE_RULES.map((r) => r.id),
    ["lives", "credits", "invincible", "ammo"],
  );
  assert.equal(typeof game.wideView, "function");
  for (const r of HOUSE_RULES) assert.ok(patchValid(r.patch, 0x80000), r.id);
  for (const a of HOUSE_RULES) for (const b of HOUSE_RULES) if (a !== b) assert.equal(patchesOverlap(a.patch, b.patch), false);
});

test("each Tweak fits a ROM in the library", { skip: !found && "no ROM" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  for (const r of HOUSE_RULES) assert.ok(patchFits(rom, r.patch), r.id);
});

test("the act is centred where it fits and the console's picture always stays whole", () => {
  for (const [view, screen, act] of [
    [640, 320, ACT_WIDTH],
    [400, 320, ACT_WIDTH],
    [360, 224, ACT_HEIGHT],
    [240, 224, ACT_HEIGHT],
    [320, 320, ACT_WIDTH],
  ]) {
    for (let origin = -100; origin <= 400; origin++) {
      const before = placeAct(view, screen, act, origin);
      assert.ok(before >= 0 && before + screen <= Math.max(view, screen), `${view} ${origin}`);
    }
  }
  assert.equal(placeAct(640, 320, ACT_WIDTH, 9), 73, "act's left edge at 64 of 640");
});
