import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { patchFits, patchValid } from "../../../machine/src/patch.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import {
  FULL_CANDY_EU,
  FULL_CANDY_JP,
  FULL_CANDY_US,
  FULL_HEALTH_EU,
  FULL_HEALTH_JP,
  FULL_HEALTH_US,
  HOUSE_RULES,
  NINE_LIVES_EU,
  NINE_LIVES_JP,
  NINE_LIVES_US,
} from "../houserules.ts";

function word(ram: Uint8Array, at: number): number {
  return (ram[at & 0xffff] << 8) | ram[(at + 1) & 0xffff];
}

function enterStage1(machine: Genesis): void {
  const run = (n: number, btns = "") => {
    machine.setButtons(0, btns ? buttonMask(btns) : 0);
    for (let i = 0; i < n; i++) machine.runFrame();
    machine.setButtons(0, 0);
  };
  const hA = () => {
    const b = (machine.vdp.reg[13] & 0x3f) << 10;
    return ((machine.vdp.vram[b] << 8) | machine.vdp.vram[b + 1]) & 0x3ff;
  };
  for (let k = 0; k < 25; k++) {
    run(5, k % 2 === 0 ? "Start" : "C");
    run(55);
    if (k >= 17) {
      const before = hA();
      run(30, "Right");
      if (hA() !== before) return;
    }
  }
}

test("the module offers three comfort Tweaks and a wide view", () => {
  assert.equal(game.id, "world-of-illusion");
  assert.equal(game.title, "World of Illusion Starring Mickey Mouse & Donald Duck");
  assert.equal(typeof game.wideView, "function");
  assert.equal(game.houseRules?.length, 3);
  for (const p of [
    NINE_LIVES_US,
    NINE_LIVES_EU,
    NINE_LIVES_JP,
    FULL_HEALTH_US,
    FULL_HEALTH_EU,
    FULL_HEALTH_JP,
    FULL_CANDY_US,
    FULL_CANDY_EU,
    FULL_CANDY_JP,
  ]) {
    assert.equal(patchValid(p, 0x100000), true);
  }
});

test("Tweaks refuse a blank or unrelated ROM", () => {
  const blank = new Uint8Array(0x100000);
  for (const rule of HOUSE_RULES) {
    assert.equal(patchFits(blank, rule.patch), false);
    assert.equal(rule.patchFor?.(blank), null);
  }
});

test("verified ROMs: Tweaks fit, balance the checksum, and take effect in Stage 1", (t) => {
  const found = findGames().filter((g) => g.known.game.id === game.id && g.identity.support === "supported");
  if (found.length === 0) {
    t.skip("no verified World of Illusion ROM found");
    return;
  }

  for (const copy of found) {
    const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
    for (const rule of HOUSE_RULES) {
      const p = rule.patchFor ? rule.patchFor(rom) : rule.patch;
      assert.ok(p, `${copy.identity.version}: ${rule.id} should match`);
      assert.equal(patchFits(rom, p), true);
    }

    // Plain game: starts Stage 1 with 3 lives and 5 health cards.
    const plain = new Genesis(rom, { sound: true });
    enterStage1(plain);
    assert.equal(word(plain.ram, 0xfd52), 3, `${copy.identity.version}: plain lives`);
    assert.equal(plain.ram[0xa038], 5, `${copy.identity.version}: plain health`);

    // All three Tweaks on together: the patched ROM must also pass the game's own checksum at
    // start.
    const tweaked = new Genesis(rom, { sound: true });
    for (const rule of HOUSE_RULES) {
      const p = rule.patchFor!(rom)!;
      assert.equal(tweaked.applyPatch(p), "done");
    }
    enterStage1(tweaked);
    assert.equal(word(tweaked.ram, 0xfd52), 9, `${copy.identity.version}: tweaked lives`);
    assert.equal(tweaked.ram[0xa038], 8, `${copy.identity.version}: tweaked health`);
  }
});
