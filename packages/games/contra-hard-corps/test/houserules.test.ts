// Contra: Hard Corps Tweaks: pure patch checks plus live Stage 1 verification on the US ROM and on
// the European one, Probotector (each when present), for the 3-hit life bar and HUD pips, unlimited continues, and keeping
// weapons on death.

import assert from "node:assert/strict";
import { test } from "node:test";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { patchFits, writePatch } from "../../../machine/src/patch.ts";
import type { RomPatch } from "../../../machine/src/patch.ts";
import { HOUSE_RULES } from "../houserules.ts";
import { RAM, game } from "../module.ts";
import { consoleFor, localRom } from "./roms.ts";

function u16(b: Uint8Array, a: number): number {
  return (b[a] << 8) | b[a + 1];
}

function wordSum(rom: Uint8Array): number {
  let sum = 0;
  for (let a = 0x200; a < rom.length; a += 2) sum = (sum + u16(rom, a)) & 0xffff;
  return sum;
}

test("contra-hard-corps Tweaks are distinct, non-overlapping, and refuse a mismatched ROM", () => {
  const ids = new Set(HOUSE_RULES.map((r) => r.id));
  assert.equal(ids.size, 3);
  assert.equal(game.houseRules, HOUSE_RULES);

  // Every edit range across all Tweaks is disjoint so any combination can be active together.
  const ranges: { id: string; start: number; end: number }[] = [];
  for (const rule of HOUSE_RULES) {
    assert.ok(rule.patch);
    for (const edit of rule.patch.edits) {
      assert.equal(edit.expect.length, edit.put.length);
      ranges.push({ id: rule.id, start: edit.at, end: edit.at + edit.put.length });
    }
  }
  ranges.sort((a, b) => a.start - b.start);
  for (let i = 1; i < ranges.length; i++) {
    assert.ok(
      ranges[i - 1].end <= ranges[i].start,
      `edits overlap: ${ranges[i - 1].id} [${ranges[i - 1].start}..${ranges[i - 1].end}) vs ${ranges[i].id} [${ranges[i].start}..${ranges[i].end})`,
    );
  }

  // A blank/different ROM refuses every patch cleanly.
  const blank = new Uint8Array(0x200000);
  for (const rule of HOUSE_RULES) {
    assert.equal(patchFits(blank, rule.patch!), false);
    assert.equal(rule.patchFor!(blank), null);
  }
});

const FILES = ["US", "Europe"].map((version) => ({ version, rom: localRom(version) }));
const need = (version: string, rom: Uint8Array | null) => (rom ? false : `no Contra: Hard Corps (${version}) ROM`);

/** A Tweak's patch for this ROM. */
function tweak(rom: Uint8Array, id: string): RomPatch {
  const patch = HOUSE_RULES.find((r) => r.id === id)!.patchFor!(rom);
  assert.ok(patch, `${id} fits`);
  return patch;
}

function bootStage1(rom: Uint8Array, patches: RomPatch[]): Genesis {
  const m = new Genesis(rom, { sound: false, version: consoleFor(rom) });
  for (const patch of patches) {
    assert.equal(m.applyPatch(patch), "done", `applyPatch(${patch.id})`);
  }
  const run = (frames: number, btn = 0): void => {
    m.setButtons(0, btn);
    for (let i = 0; i < frames; i++) m.runFrame();
    m.setButtons(0, 0);
  };
  run(750);
  for (const b of ["Start", "Start", "B", "A", "C", "Start", "Start", "Start", "B", "Start"]) {
    run(6, buttonMask(b));
    run(90);
  }
  let entered = false;
  for (let k = 0; k < 60; k++) {
    run(4, buttonMask("B"));
    run(26);
    if (u16(m.ram, RAM.stage) === 0x0c00 && u16(m.ram, RAM.p1X) > 0) {
      entered = true;
      break;
    }
  }
  assert.ok(entered, "reached Stage 1");
  run(200);
  return m;
}

function windowRowTiles(m: Genesis, row: number, colStart: number, count: number): number[] {
  const winBase = (m.vdp.reg[3] & 0x3e) << 10;
  return Array.from({ length: count }, (_, i) => u16(m.vdp.vram, winBase + (row * 64 + colStart + i) * 2) & 0x7ff);
}

for (const { version, rom: file } of FILES) {
  test(`${version}: all Tweaks fit and preserve the header checksum individually and together`, { skip: need(version, file) }, () => {
    const rom = file!;
    const headerSum = u16(rom, 0x18e);
    assert.equal(wordSum(rom), headerSum);

    for (const rule of HOUSE_RULES) {
      const copy = rom.slice();
      assert.equal(patchFits(copy, tweak(rom, rule.id)), true, `${rule.id} fits`);
      writePatch(copy, tweak(rom, rule.id), true);
      assert.equal(wordSum(copy), headerSum, `${rule.id} keeps word sum`);
    }

    const all = rom.slice();
    for (const rule of HOUSE_RULES) writePatch(all, tweak(rom, rule.id), true);
    assert.equal(wordSum(all), headerSum, "all Tweaks together keep word sum");
  });

  test(`${version}: Life bar restores 3 hits per life and HUD pips for P1 and P2`, { skip: need(version, file) }, () => {
    const rom = file!;

    // Plain: first hit drops HP 3 -> 0 and costs a life; HUD Row 4 stays blank ($006).
    const plain = bootStage1(rom, []);
    assert.equal(plain.ram[RAM.p1HitPoints], 3);
    assert.deepEqual(windowRowTiles(plain, 4, 5, 3), [0x006, 0x006, 0x006]);
    plain.setButtons(0, buttonMask("Right"));
    let plainHit = false;
    for (let f = 0; f < 600; f++) {
      plain.runFrame();
      if (plain.ram[RAM.p1HitPoints] === 0) {
        plainHit = true;
        break;
      }
    }
    assert.ok(plainHit, "plain game drops straight to 0 HP on first hit");

    // Patched: 3 hits drop HP 3 -> 2 -> 1 -> 0 with matching HUD pips, then respawn restores 3 pips.
    const patched = bootStage1(rom, [tweak(rom, "life-bar")]);
    assert.equal(patched.ram[RAM.p1HitPoints], 3);
    assert.deepEqual(windowRowTiles(patched, 4, 5, 3), [0x00d, 0x00d, 0x00d]);

    const seenHp: number[] = [3];
    const seenPips: number[][] = [windowRowTiles(patched, 4, 5, 3)];
    let respawned = false;
    for (let f = 0; f < 1200; f++) {
      patched.setButtons(0, buttonMask("Right"));
      patched.runFrame();
      const hp = patched.ram[RAM.p1HitPoints];
      if (hp !== seenHp[seenHp.length - 1]) {
        patched.runFrame();
        patched.runFrame();
        seenHp.push(hp);
        seenPips.push(windowRowTiles(patched, 4, 5, 3));
        if (patched.ram[RAM.p1Lives] < 3 && hp === 3) {
          respawned = true;
          break;
        }
      }
    }
    assert.deepEqual(seenHp, [3, 2, 1, 0, 3], "HP steps 3 -> 2 -> 1 -> 0 then respawns at 3");
    assert.deepEqual(seenPips, [
      [0x00d, 0x00d, 0x00d],
      [0x00d, 0x00d, 0x00e],
      [0x00d, 0x00e, 0x00e],
      [0x00e, 0x00e, 0x00e],
      [0x00d, 0x00d, 0x00d],
    ]);
    assert.ok(respawned, "respawned after 3 hits");

    // P2 drop-in also draws P2's 3-pip life bar at Row 4 col 25.
    patched.setButtons(0, 0);
    for (const step of [6, 30, 6, 60]) {
      patched.setButtons(1, step === 6 ? buttonMask("Start") : 0);
      for (let i = 0; i < step; i++) patched.runFrame();
    }
    assert.equal(patched.ram[RAM.p2HitPoints], 3);
    assert.deepEqual(windowRowTiles(patched, 4, 25, 3), [0x00d, 0x00d, 0x00d]);
  });

  test(`${version}: Unlimited continues keeps continue counter unchanged across a continue`, { skip: need(version, file) }, () => {
    const rom = file!;

    function dieAndContinue(patches: RomPatch[]): { before: number; after: number } {
      const m = bootStage1(rom, patches);
      const before = u16(m.ram, RAM.continuesWord);
      let zeroAt = -1;
      let continued = false;
      for (let f = 0; f < 2400; f++) {
        const lives = m.ram[RAM.p1Lives];
        if (lives > 0 && zeroAt === -1) {
          m.setButtons(0, buttonMask("Right"));
        } else {
          if (zeroAt === -1) zeroAt = f;
          const since = f - zeroAt;
          const btn = since > 120 && since % 60 < 6 ? (since % 120 < 60 ? buttonMask("Start") : buttonMask("B")) : 0;
          m.setButtons(0, btn);
        }
        m.runFrame();
        if (zeroAt !== -1 && m.ram[RAM.p1Lives] === 3) {
          continued = true;
          break;
        }
      }
      assert.ok(continued, "resumed play via Continue");
      return { before, after: u16(m.ram, RAM.continuesWord) };
    }

    // The European build gives one continue fewer.
    const start = version === "US" ? 6 : 5;
    const plain = dieAndContinue([]);
    assert.equal(plain.before, start);
    assert.equal(plain.after, start - 1, "plain game spends one continue");

    const patched = dieAndContinue([tweak(rom, "continues")]);
    assert.equal(patched.before, start);
    assert.equal(patched.after, start, "unlimited continues leaves the counter alone");
  });

  test(`${version}: Keep weapons on death preserves the held weapon slot and bitmask`, { skip: need(version, file) }, () => {
    const rom = file!;

    function pickWeaponAndDie(patches: RomPatch[]): { beforeSlot: number; beforeMask: number; afterSlot: number; afterMask: number } {
      const m = bootStage1(rom, patches);
      let pickedLives = -1;
      let beforeSlot = 0;
      let beforeMask = 0;
      for (let f = 0; f < 1600; f++) {
        const camX = u16(m.ram, RAM.camX);
        let btn = 0;
        if (pickedLives === -1) {
          btn = buttonMask("B");
          if (camX < 1570) btn |= buttonMask("Right");
          else {
            btn |= f % 40 < 20 ? buttonMask("Right+Up") : buttonMask("Right");
            if (f % 55 < 10) btn |= buttonMask("C");
          }
        } else {
          btn = buttonMask("Right");
        }
        m.setButtons(0, btn);
        m.runFrame();
        const slot = m.ram[RAM.p1Weapons];
        const mask = m.ram[RAM.p1Weapons + 1];
        const lives = m.ram[RAM.p1Lives];
        if (pickedLives === -1 && mask !== 1) {
          pickedLives = lives;
          beforeSlot = slot;
          beforeMask = mask;
        } else if (pickedLives !== -1 && lives < pickedLives) {
          return { beforeSlot, beforeMask, afterSlot: slot, afterMask: mask };
        }
      }
      assert.fail("did not pick up a weapon and die within 1600 frames");
    }

    const plain = pickWeaponAndDie([]);
    assert.notEqual(plain.beforeMask, 1);
    assert.equal(plain.afterMask, 1, "plain game strips held weapon on death");
    assert.equal(plain.afterSlot, 0, "plain game resets slot to starter weapon");

    const patched = pickWeaponAndDie([tweak(rom, "keep-weapons")]);
    assert.equal(patched.beforeMask, plain.beforeMask);
    assert.equal(patched.afterMask, patched.beforeMask, "patched game keeps weapon bitmask on death");
    assert.equal(patched.afterSlot, patched.beforeSlot, "patched game keeps selected weapon slot on death");
  });
}
