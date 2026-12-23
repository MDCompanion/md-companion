import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { patchFits, patchValid } from "../../../machine/src/patch.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { FIVE_BARS, FIVE_LIVES, HOUSE_RULES, NINE_CONTINUES } from "../houserules.ts";

function enterStage1(machine: Genesis): void {
  const run = (n: number, btns = "") => {
    machine.setButtons(0, btns ? buttonMask(btns) : 0);
    for (let i = 0; i < n; i++) machine.runFrame();
    machine.setButtons(0, 0);
  };
  run(360);
  for (let i = 0; i < 8; i++) {
    run(10, "Start");
    run(80);
    if (machine.ram[0x880] > 0) break;
  }
  run(120);
}

test("the module offers three comfort Tweaks and a wide view", () => {
  assert.equal(game.id, "golden-axe-2");
  assert.equal(game.title, "Golden Axe II");
  assert.equal(typeof game.wideView, "function");
  assert.equal(game.houseRules?.length, 3);
  for (const p of [NINE_CONTINUES, FIVE_LIVES, FIVE_BARS]) {
    assert.equal(patchValid(p, 0x80000), true);
  }
});

test("Tweaks refuse a blank or unrelated ROM", () => {
  const blank = new Uint8Array(0x80000);
  for (const rule of HOUSE_RULES) {
    assert.equal(patchFits(blank, rule.patch), false);
  }
});

test("verified ROM: Tweaks fit, balance the checksum, and take effect in Stage 1", (t) => {
  const found = findGames().filter((g) => g.known.game.id === game.id && g.identity.support === "supported");
  if (found.length === 0) {
    t.skip("no verified Golden Axe II ROM found");
    return;
  }

  for (const copy of found) {
    const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
    for (const rule of HOUSE_RULES) {
      assert.equal(patchFits(rom, rule.patch), true, `${copy.identity.version}: ${rule.id} should match`);
    }

    // Plain game: starts Stage 1 with 3 continues, 3 lives and 3 life bars.
    const plain = new Genesis(rom, { sound: true });
    enterStage1(plain);
    assert.equal(plain.ram[0x7e8], 3, `${copy.identity.version}: plain continues`);
    assert.equal(plain.ram[0x880], 3, `${copy.identity.version}: plain lives`);
    assert.equal(plain.ram[0x83e], 3, `${copy.identity.version}: plain life bars`);

    const tweaked = new Genesis(rom, { sound: true });
    for (const rule of HOUSE_RULES) {
      assert.equal(tweaked.applyPatch(rule.patch), "done");
    }
    enterStage1(tweaked);
    assert.equal(tweaked.ram[0x7e8], 9, `${copy.identity.version}: tweaked continues`);
    assert.equal(tweaked.ram[0x880], 5, `${copy.identity.version}: tweaked lives`);
    assert.equal(tweaked.ram[0x83e], 5, `${copy.identity.version}: tweaked life bars`);
  }
});
