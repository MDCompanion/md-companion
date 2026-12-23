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
  FREE_SPECIALS_BK3_JP,
  FREE_SPECIALS_EU_MAY,
  FREE_SPECIALS_US_EU_APR,
  HOUSE_RULES,
  NINE_CONTINUES_BK3_JP,
  NINE_CONTINUES_EU_MAY,
  NINE_CONTINUES_US_EU_APR,
  SEVEN_LIVES,
} from "../houserules.ts";
import { P1_ACTIVE, P1_STATE_ADDR, gridSane } from "../wideview.ts";

function word(ram: Uint8Array, at: number): number {
  return (ram[at & 0xffff] << 8) | ram[(at + 1) & 0xffff];
}

function enterStage1(machine: Genesis): void {
  const run = (n: number, btns = "") => {
    machine.setButtons(0, btns ? buttonMask(btns) : 0);
    for (let i = 0; i < n; i++) machine.runFrame();
    machine.setButtons(0, 0);
  };
  run(360);
  for (let k = 0; k < 24; k++) {
    if (word(machine.ram, P1_STATE_ADDR) === P1_ACTIVE && gridSane(machine.ram)) break;
    run(6, "Start");
    run(60);
  }
  // Wait past the Stage 1 banner so the player is in free control.
  run(540);
}

test("the module offers three comfort Tweaks and a wide view", () => {
  assert.equal(game.id, "streets-of-rage-3");
  assert.equal(game.title, "Streets of Rage 3");
  assert.equal(typeof game.wideView, "function");
  assert.equal(game.houseRules?.length, 3);
  for (const p of [
    SEVEN_LIVES,
    NINE_CONTINUES_US_EU_APR,
    NINE_CONTINUES_EU_MAY,
    NINE_CONTINUES_BK3_JP,
    FREE_SPECIALS_US_EU_APR,
    FREE_SPECIALS_EU_MAY,
    FREE_SPECIALS_BK3_JP,
  ]) {
    assert.equal(patchValid(p, 0x300000), true);
  }
});

test("Tweaks refuse a blank or unrelated ROM", () => {
  const blank = new Uint8Array(0x300000);
  for (const rule of HOUSE_RULES) {
    assert.equal(patchFits(blank, rule.patch), false);
    assert.equal(rule.patchFor?.(blank), null);
  }
});

test("verified ROMs: Tweaks fit, balance the checksum, and take effect in Stage 1", (t) => {
  const found = findGames().filter((g) => g.known.game.id === game.id && g.identity.support === "supported");
  if (found.length === 0) {
    t.skip("no verified Streets of Rage 3 ROM found");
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

    // Plain game: starts Stage 1 with 2 reserve lives (3 total), 3 continues, and full special meter ($80).
    const plain = new Genesis(rom, { sound: true, version });
    enterStage1(plain);
    assert.equal(word(plain.ram, 0xdf8a), 2, `${copy.identity.version}: plain reserve lives`);
    assert.equal(word(plain.ram, 0xdfa0), 3, `${copy.identity.version}: plain continues`);
    assert.equal(word(plain.ram, 0xf616), 0x80, `${copy.identity.version}: plain special meter starts full`);

    // Pressing A drains the special meter from $80.
    plain.setButtons(0, buttonMask("A"));
    for (let i = 0; i < 6; i++) plain.runFrame();
    plain.setButtons(0, 0);
    for (let i = 0; i < 10; i++) plain.runFrame();
    assert.ok(word(plain.ram, 0xf616) < 0x80, `${copy.identity.version}: plain special drains meter`);

    // All three Tweaks enabled together: checksum still passes and all three take effect.
    const patched = new Uint8Array(rom);
    for (const rule of HOUSE_RULES) {
      const p = rule.patchFor ? rule.patchFor(patched) : rule.patch;
      assert.ok(p);
      writePatch(patched, p, true);
    }
    const g = new Genesis(patched, { sound: true, version });
    enterStage1(g);
    assert.equal(word(g.ram, 0xdf8a), 6, `${copy.identity.version}: tweaked reserve lives (7 total)`);
    assert.equal(word(g.ram, 0xdfa0), 9, `${copy.identity.version}: tweaked continues`);
    assert.equal(word(g.ram, 0xf616), 0x80, `${copy.identity.version}: tweaked special meter starts full`);

    // Pressing A keeps the special meter at or above OK ($80) so specials never drain health.
    g.setButtons(0, buttonMask("A"));
    for (let i = 0; i < 6; i++) g.runFrame();
    g.setButtons(0, 0);
    for (let i = 0; i < 10; i++) g.runFrame();
    assert.ok(word(g.ram, 0xf616) >= 0x80, `${copy.identity.version}: free specials keep meter at OK`);
  }
});
