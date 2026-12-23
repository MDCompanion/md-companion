// Aladdin: the module is the catalogue line with a wide view, four Tweaks and a status panel; it
// recognises a local game file (found by library.ts; skipped without it); each Tweak fits the ROM
// and, by buttons from power-on, keeps what it says it keeps while the original game loses it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { patchFits, patchValid, patchesOverlap } from "../../../machine/src/patch.ts";
import { aladdin } from "../../catalogue/games.ts";
import { GAMES, gameFor } from "../../index.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { TO_PLAY, frames, walkRight } from "../buttons.ts";
import { HOUSE_RULES } from "../houserules.ts";
import { game } from "../module.ts";
import { RAM, aladdinView } from "../status.ts";

const found = findGames().find((g) => g.known.game.id === "aladdin");

test("the module is the catalogue line with a wide view, four Tweaks and a status panel", () => {
  assert.equal(game.id, aladdin.id);
  assert.equal(game.title, aladdin.title);
  assert.equal(typeof game.wideView, "function");
  assert.deepEqual(
    HOUSE_RULES.map((r) => r.id),
    ["lives", "apples", "health", "continues"],
  );
  for (const r of HOUSE_RULES) assert.ok(patchValid(r.patch, 0x200000), r.id);
  for (const a of HOUSE_RULES) for (const b of HOUSE_RULES) if (a !== b) assert.equal(patchesOverlap(a.patch, b.patch), false);
  const known = GAMES.find((g) => g.game.id === "aladdin")!;
  assert.deepEqual(
    known.pagePanels!.panels.map((p) => p.id),
    ["status"],
  );
});

test("a local game file is recognised and each Tweak fits it", { skip: !found && "no ROM" }, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  const { known, identity } = gameFor(rom);
  assert.equal(known.game.id, "aladdin");
  assert.equal(identity.support, "supported");
  for (const r of HOUSE_RULES) assert.ok(patchFits(rom, r.patch), r.id);
});

/** From power-on: to the Market, then walking right into the first enemies, then back and forth among them until lives and a continue are lost. */
function loseScript(): number[] {
  const out = [...frames(TO_PLAY), ...walkRight(700)];
  for (let f = 0; out.length < 13000; f++) out.push(buttonMask(Math.floor(f / 250) % 2 ? "Right" : "Left"));
  return out;
}

test("by buttons: each Tweak keeps what the original game loses (lives, apples, health, continues)", { skip: !found && "no ROM" }, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  const lose = loseScript();
  // The throws: ten presses of A in the Market.
  const throws = [...frames(TO_PLAY), ...Array.from({ length: 240 }, (_, f) => (f % 20 < 6 ? buttonMask("A") : 0))];
  const machines = {
    plain: new Genesis(rom),
    lives: new Genesis(rom),
    health: new Genesis(rom),
    continues: new Genesis(rom),
  };
  for (const id of ["lives", "health", "continues"] as const)
    assert.equal(machines[id].applyPatch(HOUSE_RULES.find((r) => r.id === id)!.patch), "done", id);
  const seen = { lifeLost: -1, continueUsed: -1, hit: -1, livesKept: true, healthKept: true, continuesKept: true, gameOver: false };
  let lastLives = -1;
  for (let f = 0; f < lose.length; f++) {
    // The lives and health machines stop once the original game has lost its first life (and 600 frames more).
    const early = seen.lifeLost < 0 || f < seen.lifeLost + 600;
    for (const [id, m] of Object.entries(machines)) {
      if (!early && (id === "lives" || id === "health")) continue;
      m.setButtons(0, lose[f]);
      m.runFrame();
    }
    const p = machines.plain.ram;
    if (seen.hit < 0 && aladdinView(p).on && p[RAM.health] < p[RAM.largest]) seen.hit = f;
    if (seen.lifeLost < 0 && f > 1000 && p[RAM.lives] === 0x32) seen.lifeLost = f;
    if (seen.continueUsed < 0 && f > 1000 && p[RAM.continues] === 0) seen.continueUsed = f;
    const h = machines.health.ram;
    if (early && aladdinView(h).on && h[RAM.health] !== h[RAM.largest]) seen.healthKept = false;
    if (early && machines.lives.ram[RAM.lives] !== 0x33 && f > 1000) seen.livesKept = false;
    const c = machines.continues.ram;
    if (lastLives === 0x30 && c[RAM.lives] === 0x33) seen.gameOver = true;
    lastLives = c[RAM.lives];
    if (c[RAM.continues] !== 1 && f > 1000) seen.continuesKept = false;
    if (seen.continueUsed >= 0 && f > seen.continueUsed + 120) break;
  }
  assert.ok(seen.hit > 0, "the original game takes health");
  assert.ok(seen.lifeLost > 0, "the original game takes a life");
  assert.ok(seen.continueUsed > 0, "the original game uses a continue");
  assert.ok(seen.healthKept, "health stays full with the Tweak");
  assert.ok(seen.livesKept, "lives stay at 3 with the Tweak");
  assert.ok(seen.gameOver, "the game is over with the continues Tweak too");
  assert.ok(seen.continuesKept, "the continue is not used up with the Tweak");
  const plain = new Genesis(rom);
  const kept = new Genesis(rom);
  assert.equal(kept.applyPatch(HOUSE_RULES.find((r) => r.id === "apples")!.patch), "done");
  for (const b of throws) {
    for (const m of [plain, kept]) {
      m.setButtons(0, b);
      m.runFrame();
    }
  }
  assert.ok(aladdinView(plain.ram).apples < 10, `the original game threw (${aladdinView(plain.ram).apples} left)`);
  assert.equal(aladdinView(kept.ram).apples, 10);
});
