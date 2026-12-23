import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { patchFits, patchValid } from "../../../machine/src/patch.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { status } from "../status.ts";
import { game } from "../module.ts";
import { EXTRA_LIVES, HOUSE_RULES, KEEP_WEAPONS, NINE_LIVES } from "../houserules.ts";

function u16(ram: Uint8Array, at: number): number {
  return (ram[at & 0xffff] << 8) | ram[(at + 1) & 0xffff];
}

function u32(ram: Uint8Array, at: number): number {
  return ((u16(ram, at) << 16) | u16(ram, at + 2)) >>> 0;
}

function romChecksum(rom: Uint8Array): number {
  let sum = 0;
  for (let i = 0x200; i < rom.length; i += 2) sum = (sum + ((rom[i] << 8) | rom[i + 1])) & 0xffff;
  return sum;
}

function press(m: Genesis, btn: string, hold = 8, wait = 20): void {
  m.setButtons(0, buttonMask(btn));
  for (let i = 0; i < hold; i++) m.runFrame();
  m.setButtons(0, 0);
  for (let i = 0; i < wait; i++) m.runFrame();
}

function enterHydra(machine: Genesis): void {
  for (let i = 0; i < 600; i++) machine.runFrame();
  press(machine, "Start", 8, 60);
  press(machine, "Start", 8, 550);
}

test("the module offers three comfort Tweaks and a wide view", () => {
  assert.equal(game.id, "thunder-force-3");
  assert.equal(game.title, "Thunder Force III");
  assert.equal(typeof game.wideView, "function");
  assert.equal(game.houseRules?.length, 3);
  for (const p of [NINE_LIVES, KEEP_WEAPONS, EXTRA_LIVES]) {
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

test("verified build accepts every Tweak with preserved checksum and takes effect in play", (t) => {
  const found = findGames().filter((g) => g.known.game.id === game.id && g.identity.support === "supported");
  if (found.length === 0) {
    t.skip("Thunder Force III ROM not present locally");
    return;
  }

  const baseRom = cartridgeImage(new Uint8Array(readFileSync(found[0].path)));
  const expectedSum = (baseRom[0x18e] << 8) | baseRom[0x18f];
  assert.equal(romChecksum(baseRom), expectedSum, "plain ROM checksum matches header");

  const patched = new Genesis(baseRom, { sound: true });
  for (const rule of HOUSE_RULES) {
    const p = rule.patchFor?.(baseRom);
    assert.ok(p, `${rule.id} fits`);
    assert.equal(patched.applyPatch(p), "done");
  }
  assert.equal(romChecksum(patched.rom), expectedSum, "all Tweaks preserve ROM checksum");

  // Verify starting lives and extra-life threshold on plain vs patched.
  const plain = new Genesis(baseRom, { sound: true });
  enterHydra(plain);
  assert.equal(u16(plain.ram, 0xf2b4), 4, "plain starts with 4 lives");
  assert.equal(u32(plain.ram, 0xf2b6), 2000, "plain sets first extra life at 20,000 points");

  enterHydra(patched);
  assert.deepEqual(status(patched.ram), {
    place: "Hydra",
    lives: 9,
    score: 0,
    next: 10000,
    weapon: "Twin Shot",
    held: ["Twin Shot", "Back Fire"],
  });
  assert.equal(u16(patched.ram, 0xf2b4), 9, "lives Tweak starts with 9 lives");
  assert.equal(u32(patched.ram, 0xf2b6), 1000, "extra-lives Tweak sets first extra life at 10,000 points");

  // Keep weapons after a death: switch from Twin Shot (0) to Back Fire (1) with C, then fly into terrain/enemies.
  const switchAndDie = (m: Genesis): { before: number; after: number; livesBefore: number; livesAfter: number } => {
    press(m, "C", 6, 10);
    const before = u16(m.ram, 0xf2ba);
    const livesBefore = u16(m.ram, 0xf2b4);
    m.setButtons(0, buttonMask("Up") | buttonMask("Right"));
    for (let f = 0; f < 600; f++) {
      m.runFrame();
      if (u16(m.ram, 0xf2b4) < livesBefore) break;
    }
    m.setButtons(0, 0);
    for (let i = 0; i < 30; i++) m.runFrame();
    return { before, after: u16(m.ram, 0xf2ba), livesBefore, livesAfter: u16(m.ram, 0xf2b4) };
  };

  const plainDeath = switchAndDie(plain);
  assert.equal(plainDeath.before, 1, "plain switched to Back Fire (1)");
  assert.equal(plainDeath.livesAfter, plainDeath.livesBefore - 1, "plain lost a life");
  assert.equal(plainDeath.after, 0, "plain reset selected weapon to Twin Shot (0) on death");

  const patchedDeath = switchAndDie(patched);
  assert.equal(status(patched.ram)?.lives, 8);
  assert.equal(patchedDeath.before, 1, "patched switched to Back Fire (1)");
  assert.equal(patchedDeath.livesAfter, patchedDeath.livesBefore - 1, "patched lost a life");
  assert.equal(patchedDeath.after, 1, "keep-weapons Tweak kept Back Fire (1) after death");
});

test("Status names the weapons held from the weapon byte, upgrades in place of the starting two", () => {
  const ram = new Uint8Array(0x10000);
  ram[0xf2b8] = 0x07;
  ram[0xf2b9] = 0xd0; // next life 2000 units of 10
  ram[0xf2a1] = 4;
  ram[0xf2bd] = 0b10110; // Lancer, Wave, Hunter
  ram[0xf2bb] = 4;
  assert.deepEqual(status(ram), {
    place: "Ellis",
    lives: 0,
    score: 0,
    next: 20000,
    weapon: "Hunter",
    held: ["Twin Shot", "Lancer", "Wave", "Hunter"],
  });
  ram[0xf2a1] = 5;
  ram[0xf2bd] = 1;
  ram[0xf2bb] = 0;
  assert.deepEqual(status(ram), { place: "Stage 6", lives: 0, score: 0, next: 20000, weapon: "Sever", held: ["Sever", "Back Fire"] });
});
