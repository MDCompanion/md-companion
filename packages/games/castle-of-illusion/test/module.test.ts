import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { patchFits, patchValid } from "../../../machine/src/patch.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { FIVE_STARS_JP, FIVE_STARS_UE, HOUSE_RULES, KEEP_APPLES_JP, KEEP_APPLES_UE, NINE_LIVES_JP, NINE_LIVES_UE } from "../houserules.ts";

function word(ram: Uint8Array, at: number): number {
  return (ram[at & 0xffff] << 8) | ram[(at + 1) & 0xffff];
}

function long(ram: Uint8Array, at: number): number {
  return ((word(ram, at) << 16) | word(ram, at + 2)) >>> 0;
}

function enterStage1(machine: Genesis): void {
  const run = (n: number, btns = "") => {
    machine.setButtons(0, btns ? buttonMask(btns) : 0);
    for (let i = 0; i < n; i++) machine.runFrame();
    machine.setButtons(0, 0);
  };
  for (let k = 0; k < 25; k++) {
    run(60);
    if (machine.vdp.reg[18] !== 0) break;
    run(10, "Start");
    if (machine.vdp.reg[18] !== 0) break;
  }
  run(90);
  for (let step = 0; step < 30; step++) {
    run(25, "Right");
    run(10, "Up");
    run(30);
    if (long(machine.ram, 0xfa88) !== 0) break;
  }
  run(180);
}

test("the module offers three comfort Tweaks and a wide view", () => {
  assert.equal(game.id, "castle-of-illusion");
  assert.equal(game.title, "Castle of Illusion Starring Mickey Mouse");
  assert.equal(typeof game.wideView, "function");
  assert.equal(game.houseRules?.length, 3);
  for (const p of [NINE_LIVES_UE, NINE_LIVES_JP, FIVE_STARS_UE, FIVE_STARS_JP, KEEP_APPLES_UE, KEEP_APPLES_JP]) {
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
    t.skip("no verified Castle of Illusion ROM found");
    return;
  }

  for (const copy of found) {
    const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
    for (const rule of HOUSE_RULES) {
      const p = rule.patchFor ? rule.patchFor(rom) : rule.patch;
      assert.ok(p, `${copy.identity.version}: ${rule.id} should match`);
      assert.equal(patchFits(rom, p), true);
    }

    // Plain game: starts Stage 1 with 3 lives and 3 Power Stars.
    const plain = new Genesis(rom, { sound: true });
    enterStage1(plain);
    assert.equal(word(plain.ram, 0xf324), 3, `${copy.identity.version}: plain lives`);
    assert.equal(word(plain.ram, 0xf322), 3, `${copy.identity.version}: plain power stars`);

    // All three Tweaks on together: the patched ROM must also pass the game's own checksum at
    // start.
    const tweaked = new Genesis(rom, { sound: true });
    for (const rule of HOUSE_RULES) {
      const p = rule.patchFor!(rom)!;
      assert.equal(tweaked.applyPatch(p), "done");
    }
    enterStage1(tweaked);
    assert.equal(word(tweaked.ram, 0xf324), 9, `${copy.identity.version}: tweaked lives`);
    assert.equal(word(tweaked.ram, 0xf322), 5, `${copy.identity.version}: tweaked power stars`);
  }
});
