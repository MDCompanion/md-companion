import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { patchFits, patchValid } from "../../../machine/src/patch.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { FIVE_LIVES, HOUSE_RULES, NINE_CONTINUES, THREE_MAGIC } from "../houserules.ts";

function enterStage1(machine: Genesis): void {
  const run = (n: number, btns = "") => {
    machine.setButtons(0, btns ? buttonMask(btns) : 0);
    for (let i = 0; i < n; i++) machine.runFrame();
    machine.setButtons(0, 0);
  };
  run(240);
  for (let i = 0; i < 12; i++) {
    run(10, "Start");
    run(90);
    if (machine.ram[0xc8e6] > 0) break;
  }
  run(120);
}

test("the module offers three comfort Tweaks and a wide view", () => {
  assert.equal(game.id, "golden-axe-3");
  assert.equal(game.title, "Golden Axe III");
  assert.equal(typeof game.wideView, "function");
  assert.equal(game.houseRules?.length, 3);
  for (const p of [NINE_CONTINUES, FIVE_LIVES, THREE_MAGIC]) {
    assert.equal(patchValid(p, 0x100000), true);
  }
});

test("Tweaks refuse a blank or unrelated ROM", () => {
  const blank = new Uint8Array(0x100000);
  for (const rule of HOUSE_RULES) {
    assert.equal(patchFits(blank, rule.patch), false);
  }
});

test("verified ROM: Tweaks fit, balance the checksum, and take effect in Stage 1", (t) => {
  const found = findGames().filter((g) => g.known.game.id === game.id && g.identity.support === "supported");
  if (found.length === 0) {
    t.skip("no verified Golden Axe III ROM found");
    return;
  }

  for (const copy of found) {
    const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
    for (const rule of HOUSE_RULES) {
      assert.equal(patchFits(rom, rule.patch), true, `${copy.identity.version}: ${rule.id} should match`);
    }

    // Plain game: starts Stage 1 with 4 continues, 2 extra lives (3 total) and 1 magic pot.
    const plain = new Genesis(rom, { sound: true, version: 0x20 });
    enterStage1(plain);
    assert.equal(plain.ram[0xc77c], 4, `${copy.identity.version}: plain continues`);
    assert.equal(plain.ram[0xc8e0], 2, `${copy.identity.version}: plain extra lives`);
    assert.equal(plain.ram[0xc8e4], 1, `${copy.identity.version}: plain magic pots`);

    const tweaked = new Genesis(rom, { sound: true, version: 0x20 });
    for (const rule of HOUSE_RULES) {
      assert.equal(tweaked.applyPatch(rule.patch), "done");
    }
    enterStage1(tweaked);
    assert.equal(tweaked.ram[0xc77c], 9, `${copy.identity.version}: tweaked continues`);
    assert.equal(tweaked.ram[0xc8e0], 4, `${copy.identity.version}: tweaked extra lives`);
    assert.equal(tweaked.ram[0xc8e4], 3, `${copy.identity.version}: tweaked magic pots`);
  }
});
