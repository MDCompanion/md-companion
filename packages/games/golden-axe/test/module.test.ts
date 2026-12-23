import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { patchFits, patchValid } from "../../../machine/src/patch.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import {
  FIVE_LIVES_R0,
  FIVE_LIVES_R1,
  HOUSE_RULES,
  NINE_CONTINUES_R0,
  NINE_CONTINUES_R1,
  THREE_POTS_R0,
  THREE_POTS_R1,
} from "../houserules.ts";

function enterStage1(machine: Genesis): void {
  const run = (n: number, btns = "") => {
    machine.setButtons(0, btns ? buttonMask(btns) : 0);
    for (let i = 0; i < n; i++) machine.runFrame();
    machine.setButtons(0, 0);
  };
  run(380);
  run(10, "Start");
  run(60);
  run(10, "Start");
  run(60);
  run(10, "Start");
  run(240);
}

test("the module offers three comfort Tweaks and a wide view", () => {
  assert.equal(game.id, "golden-axe");
  assert.equal(game.title, "Golden Axe");
  assert.equal(typeof game.wideView, "function");
  assert.equal(game.houseRules?.length, 3);
  for (const p of [NINE_CONTINUES_R0, NINE_CONTINUES_R1, FIVE_LIVES_R0, FIVE_LIVES_R1, THREE_POTS_R0, THREE_POTS_R1]) {
    assert.equal(patchValid(p, 0x80000), true);
  }
});

test("Tweaks refuse a blank or unrelated ROM", () => {
  const blank = new Uint8Array(0x80000);
  for (const rule of HOUSE_RULES) {
    assert.equal(patchFits(blank, rule.patch), false);
    assert.equal(rule.patchFor?.(blank), null);
  }
});

test("verified ROMs: Tweaks fit, balance the checksum, and take effect in Stage 1", (t) => {
  const found = findGames().filter((g) => g.known.game.id === game.id && g.identity.support === "supported");
  if (found.length === 0) {
    t.skip("no verified Golden Axe ROM found");
    return;
  }

  for (const copy of found) {
    const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
    for (const rule of HOUSE_RULES) {
      const p = rule.patchFor ? rule.patchFor(rom) : rule.patch;
      assert.ok(p, `${copy.identity.version}: ${rule.id} should match`);
      assert.equal(patchFits(rom, p), true);
    }

    // Plain game: starts Stage 1 with 3 continues, 3 lives and 1 magic pot.
    const plain = new Genesis(rom, { sound: true });
    enterStage1(plain);
    assert.equal(plain.ram[0xfe34], 3, `${copy.identity.version}: plain continues`);
    assert.equal(plain.ram[0xfe7c], 3, `${copy.identity.version}: plain lives`);
    assert.equal(plain.ram[0xfe80], 1, `${copy.identity.version}: plain magic pots`);

    // All three Tweaks on together: the patched ROM must also pass the game's own checksum at
    // start.
    const tweaked = new Genesis(rom, { sound: true });
    for (const rule of HOUSE_RULES) {
      const p = rule.patchFor!(rom)!;
      assert.equal(tweaked.applyPatch(p), "done");
    }
    enterStage1(tweaked);
    assert.equal(tweaked.ram[0xfe34], 9, `${copy.identity.version}: tweaked continues`);
    assert.equal(tweaked.ram[0xfe7c], 5, `${copy.identity.version}: tweaked lives`);
    assert.equal(tweaked.ram[0xfe80], 3, `${copy.identity.version}: tweaked magic pots`);
  }
});
