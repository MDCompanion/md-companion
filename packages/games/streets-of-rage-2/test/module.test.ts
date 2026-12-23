import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { versionRegister } from "../../../machine/src/game.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { patchFits, patchValid, writePatch } from "../../../machine/src/patch.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import {
  FREE_SPECIALS_JE,
  FREE_SPECIALS_US,
  HOUSE_RULES,
  NINE_CONTINUES_JE,
  NINE_CONTINUES_US,
  SEVEN_LIVES_JE,
  SEVEN_LIVES_US,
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
  run(180);
  for (let k = 0; k < 12; k++) {
    if (machine.vdp.reg[18] === 0x05 && word(machine.ram, 0xfc2c) > 0) break;
    run(6, "Start");
    run(60);
  }
  // Wait past the Stage 1 banner so the player is in free control.
  run(360);
}

test("the module offers three comfort Tweaks and a wide view", () => {
  assert.equal(game.id, "streets-of-rage-2");
  assert.equal(game.title, "Streets of Rage 2");
  assert.equal(typeof game.wideView, "function");
  assert.equal(game.houseRules?.length, 3);
  for (const p of [SEVEN_LIVES_US, SEVEN_LIVES_JE, NINE_CONTINUES_US, NINE_CONTINUES_JE, FREE_SPECIALS_US, FREE_SPECIALS_JE]) {
    assert.equal(patchValid(p, 0x200000), true);
  }
});

test("Tweaks refuse a blank or unrelated ROM", () => {
  const blank = new Uint8Array(0x200000);
  for (const rule of HOUSE_RULES) {
    assert.equal(patchFits(blank, rule.patch), false);
    assert.equal(rule.patchFor?.(blank), null);
  }
});

test("verified ROMs: Tweaks fit, balance the checksum, and take effect in Stage 1", (t) => {
  const found = findGames().filter((g) => g.known.game.id === game.id && g.identity.support === "supported");
  if (found.length === 0) {
    t.skip("no verified Streets of Rage 2 ROM found");
    return;
  }

  for (const copy of found) {
    const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
    const version = versionRegister(game.region?.(rom));
    for (const rule of HOUSE_RULES) {
      const p = rule.patchFor ? rule.patchFor(rom) : rule.patch;
      assert.ok(p, `${copy.identity.version}: ${rule.id} should match`);
      assert.equal(patchFits(rom, p), true);
    }

    // Plain game: starts Stage 1 with 2 reserve lives (3 total), 3 continues, and full HP (104).
    const plain = new Genesis(rom, { sound: true, version });
    enterStage1(plain);
    assert.equal(word(plain.ram, 0xef82), 2, `${copy.identity.version}: plain reserve lives`);
    assert.equal(word(plain.ram, 0xefa4), 3, `${copy.identity.version}: plain continues`);
    assert.equal(word(plain.ram, 0xef80), 104, `${copy.identity.version}: plain starting HP`);

    // Walk up to the first enemy and trigger Axel's defensive special (A): drains 8 HP.
    plain.setButtons(0, buttonMask("Right"));
    for (let i = 0; i < 100; i++) plain.runFrame();
    plain.setButtons(0, buttonMask("A"));
    for (let i = 0; i < 6; i++) plain.runFrame();
    plain.setButtons(0, 0);
    for (let i = 0; i < 60; i++) plain.runFrame();
    assert.equal(word(plain.ram, 0xef80), 96, `${copy.identity.version}: plain special drains 8 HP`);

    // All three Tweaks enabled together: checksum still passes and all three take effect.
    const patched = new Uint8Array(rom);
    for (const rule of HOUSE_RULES) {
      const p = rule.patchFor ? rule.patchFor(patched) : rule.patch;
      assert.ok(p);
      writePatch(patched, p, true);
    }
    const g = new Genesis(patched, { sound: true, version });
    enterStage1(g);
    assert.equal(word(g.ram, 0xef82), 6, `${copy.identity.version}: tweaked reserve lives (7 total)`);
    assert.equal(word(g.ram, 0xefa4), 9, `${copy.identity.version}: tweaked continues`);
    assert.equal(word(g.ram, 0xef80), 104, `${copy.identity.version}: tweaked starting HP`);

    // Same walk and special hit: HP stays at 104.
    g.setButtons(0, buttonMask("Right"));
    for (let i = 0; i < 100; i++) g.runFrame();
    g.setButtons(0, buttonMask("A"));
    for (let i = 0; i < 6; i++) g.runFrame();
    g.setButtons(0, 0);
    for (let i = 0; i < 60; i++) g.runFrame();
    assert.equal(word(g.ram, 0xef80), 104, `${copy.identity.version}: free specials keep full HP`);
  }
});
