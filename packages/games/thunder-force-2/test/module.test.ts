import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { patchFits, patchValid } from "../../../machine/src/patch.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { status } from "../status.ts";
import {
  EXTRA_LIVES_JP,
  EXTRA_LIVES_US,
  HOUSE_RULES,
  KEEP_WEAPONS_JP,
  KEEP_WEAPONS_US,
  NINE_LIVES_JP,
  NINE_LIVES_US,
} from "../houserules.ts";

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

function enterStage1(machine: Genesis): void {
  for (let i = 0; i < 650; i++) machine.runFrame();
  machine.setButtons(0, buttonMask("Start"));
  for (let i = 0; i < 10; i++) machine.runFrame();
  machine.setButtons(0, 0);
  for (let i = 0; i < 650; i++) machine.runFrame();
}

test("the module offers three comfort Tweaks and a wide view", () => {
  assert.equal(game.id, "thunder-force-2");
  assert.equal(game.title, "Thunder Force II");
  assert.equal(typeof game.wideView, "function");
  assert.equal(game.houseRules?.length, 3);
  for (const p of [NINE_LIVES_US, NINE_LIVES_JP, KEEP_WEAPONS_US, KEEP_WEAPONS_JP, EXTRA_LIVES_US, EXTRA_LIVES_JP]) {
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

test("recognised builds accept every Tweak with preserved checksum and take effect in play", (t) => {
  const found = findGames().filter((g) => g.known.game.id === game.id && g.identity.support === "supported");
  if (found.length === 0) {
    t.skip("Thunder Force II ROM not present locally");
    return;
  }

  for (const copy of found) {
    const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
    const expectedSum = (rom[0x18e] << 8) | rom[0x18f];
    assert.equal(romChecksum(rom), expectedSum, `${copy.identity.version}: plain checksum`);
    const tweaked = new Genesis(rom, { sound: true });
    for (const rule of HOUSE_RULES) {
      const p = rule.patchFor?.(rom);
      assert.ok(p, `${copy.identity.version}: ${rule.id} fits`);
      assert.equal(tweaked.applyPatch(p), "done");
    }
    assert.equal(romChecksum(tweaked.rom), expectedSum, `${copy.identity.version}: all Tweaks checksum`);
  }

  // Verify each Tweak takes effect in Stage 1 play by buttons on the first verified copy.
  const baseRom = cartridgeImage(new Uint8Array(readFileSync(found[0].path)));
  const plain = new Genesis(baseRom, { sound: true });
  enterStage1(plain);
  assert.equal(u16(plain.ram, 0x981c), 3, "plain game starts with 3 lives");
  assert.equal(u32(plain.ram, 0x981e), 2000, "plain game sets first extra life at 20,000 points");

  // Starting lives + Extra lives + Keep weapons Tweaks on together
  const patched = new Genesis(baseRom, { sound: true });
  for (const rule of HOUSE_RULES) {
    const p = rule.patchFor?.(baseRom);
    assert.ok(p);
    assert.equal(patched.applyPatch(p), "done");
  }
  enterStage1(patched);
  assert.equal(u16(patched.ram, 0x981c), 9, "lives Tweak starts with 9 lives");
  assert.equal(u32(patched.ram, 0x981e), 1000, "extra-lives Tweak sets first extra life at 10,000 points");

  // Keep weapons after a death: switch from Twin Shot (0) to Back Shot (1) with C, then fly into an enemy.
  const switchAndDie = (m: Genesis): { before: number; after: number; livesBefore: number; livesAfter: number } => {
    m.setButtons(0, buttonMask("C"));
    for (let i = 0; i < 6; i++) m.runFrame();
    m.setButtons(0, 0);
    for (let i = 0; i < 6; i++) m.runFrame();
    const before = u16(m.ram, 0x99e8);
    const livesBefore = u16(m.ram, 0x981c);
    m.setButtons(0, buttonMask("Down") | buttonMask("B"));
    for (let f = 0; f < 450; f++) {
      m.runFrame();
      if (u16(m.ram, 0x981c) < livesBefore) break;
    }
    m.setButtons(0, 0);
    for (let i = 0; i < 10; i++) m.runFrame();
    return { before, after: u16(m.ram, 0x99e8), livesBefore, livesAfter: u16(m.ram, 0x981c) };
  };

  const plainDeath = switchAndDie(plain);
  assert.equal(plainDeath.before, 1, "plain switched to weapon 1");
  assert.equal(plainDeath.livesAfter, plainDeath.livesBefore - 1, "plain lost a life");
  assert.equal(plainDeath.after, 0, "plain resets selected weapon on death");

  const patchedDeath = switchAndDie(patched);
  assert.equal(patchedDeath.before, 1, "patched switched to weapon 1");
  assert.equal(patchedDeath.livesAfter, patchedDeath.livesBefore - 1, "patched lost a life");
  assert.equal(patchedDeath.after, 1, "keep-weapons Tweak preserves selected weapon on death");
});

test("Status reads each view's own weapons, upgrades in place of the starting two", () => {
  const ram = new Uint8Array(0x10000);
  assert.equal(status(ram), null, "title and config show no status");
  ram[0x981b] = 2;
  ram[0x981d] = 3;
  ram[0x9821] = 0xd0;
  ram[0x9820] = 0x07; // next life 2000 units of 10
  ram[0x99eb] = 1; // top view: Wide Shot
  ram[0x99ec] = 1; // Five Wave
  ram[0x99e9] = 2;
  assert.deepEqual(status(ram), {
    place: "Stage 2, top view",
    lives: 3,
    score: 0,
    next: 20000,
    claws: 0,
    weapon: "Five Wave",
    held: ["Twin Shot", "Wide Shot", "Five Wave"],
  });
  ram[0x9a39] = 1; // side view: its own flags and selection
  ram[0x99f6] = 1; // Laser
  ram[0x99fb] = 1; // Hunter
  ram[0x99f5] = 5;
  ram[0x9a05] = 2;
  assert.deepEqual(status(ram), {
    place: "Stage 2, side view",
    lives: 3,
    score: 0,
    next: 20000,
    claws: 2,
    weapon: "Hunter",
    held: ["Laser", "Back Fire", "Hunter"],
  });
});
