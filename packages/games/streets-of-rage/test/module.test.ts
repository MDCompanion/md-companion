import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { patchFits, patchValid, writePatch } from "../../../machine/src/patch.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { HOUSE_RULES, NINE_CONTINUES, SEVEN_LIVES, THREE_SPECIALS } from "../houserules.ts";

function word(ram: Uint8Array, at: number): number {
  return (ram[at & 0xffff] << 8) | ram[(at + 1) & 0xffff];
}

function enterRound1(machine: Genesis): void {
  const run = (n: number, btns = "") => {
    machine.setButtons(0, btns ? buttonMask(btns) : 0);
    for (let i = 0; i < n; i++) machine.runFrame();
    machine.setButtons(0, 0);
  };
  run(360);
  for (let k = 0; k < 8; k++) {
    if (machine.vdp.reg[18] === 0x04 && word(machine.ram, 0xff00) === 0x16) break;
    run(5, "Start");
    run(90);
  }
  // Wait past the Round 1 banner animation so the player is spawned and active.
  run(540);
}

test("the module offers three comfort Tweaks and a wide view", () => {
  assert.equal(game.id, "streets-of-rage");
  assert.equal(game.title, "Streets of Rage");
  assert.equal(typeof game.wideView, "function");
  assert.equal(game.houseRules?.length, 3);
  for (const p of [SEVEN_LIVES, NINE_CONTINUES, THREE_SPECIALS]) {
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

test("verified ROMs: Tweaks fit, balance the checksum, and take effect in Round 1", (t) => {
  const found = findGames().filter((g) => g.known.game.id === game.id && g.identity.support === "supported");
  if (found.length === 0) {
    t.skip("no verified Streets of Rage ROM found");
    return;
  }

  for (const copy of found) {
    const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
    for (const rule of HOUSE_RULES) {
      const p = rule.patchFor ? rule.patchFor(rom) : rule.patch;
      assert.ok(p, `${copy.identity.version}: ${rule.id} should match`);
      assert.equal(patchFits(rom, p), true);
    }

    // Plain game: starts Round 1 with 3 lives, 3 continues, and 1 police special call.
    const plain = new Genesis(rom, { sound: true });
    enterRound1(plain);
    assert.equal(plain.ram[0xff20], 3, `${copy.identity.version}: plain lives`);
    assert.equal(word(plain.ram, 0xff1a), 3, `${copy.identity.version}: plain continues`);
    assert.equal(plain.ram[0xff21], 1, `${copy.identity.version}: plain police specials`);

    // All three Tweaks enabled together: checksum still passes and all three take effect.
    const patched = new Uint8Array(rom);
    for (const rule of HOUSE_RULES) {
      const p = rule.patchFor ? rule.patchFor(patched) : rule.patch;
      assert.ok(p);
      writePatch(patched, p, true);
    }
    const g = new Genesis(patched, { sound: true });
    enterRound1(g);
    assert.equal(g.ram[0xff20], 7, `${copy.identity.version}: tweaked lives`);
    assert.equal(word(g.ram, 0xff1a), 9, `${copy.identity.version}: tweaked continues`);
    assert.equal(g.ram[0xff21], 3, `${copy.identity.version}: tweaked police specials`);

    // Calling the police consumes one call and leaves two remaining.
    g.setButtons(0, buttonMask("A"));
    for (let i = 0; i < 10; i++) g.runFrame();
    g.setButtons(0, 0);
    for (let i = 0; i < 30; i++) g.runFrame();
    assert.equal(g.ram[0xff21], 2, `${copy.identity.version}: 2 police specials left after first call`);
  }
});
