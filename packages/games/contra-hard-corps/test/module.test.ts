// Contra: Hard Corps: cartridge recognition, module registration, and (on the local US ROM
// and the European one, Probotector, when present) live checks for full-speed boot with sound, camera, player positions, lives and 2P.

import assert from "node:assert/strict";
import { test } from "node:test";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { GAMES } from "../../index.ts";
import { FACTS, RAM, game, identify } from "../module.ts";
import { consoleFor, localRom } from "./roms.ts";

function u16(b: Uint8Array, a: number): number {
  return (b[a] << 8) | b[a + 1];
}

function hScrollA(m: Genesis): number {
  const base = (m.vdp.reg[13] & 0x3f) << 10;
  return ((m.vdp.vram[base] << 8) | m.vdp.vram[base + 1]) & 0x3ff;
}

function vScrollA(m: Genesis): number {
  return m.vdp.vsram[0] & 0x3ff;
}

test("contra-hard-corps module is registered and rejects unrelated or wrong-size images", () => {
  assert.ok(GAMES.some((g) => g.game.id === game.id));
  const empty = new Uint8Array(0x400);
  assert.equal(identify(empty).support, "not-this-game");

  const wrongSize = new Uint8Array(0x10000);
  const hdr = "SEGA GENESIS    ";
  for (let i = 0; i < hdr.length; i++) wrongSize[0x100 + i] = hdr.charCodeAt(i);
  const serial = "GM T-95106-00";
  for (let i = 0; i < serial.length; i++) wrongSize[0x180 + i] = serial.charCodeAt(i);
  assert.equal(identify(wrongSize).support, "unsupported");
  assert.equal(FACTS.romSize, 0x200000);
});

for (const [version, crc32] of [
  ["US", "C579F45E"],
  ["Europe", "BC597D48"],
]) {
  const file = localRom(version);
  test(`${version}: boots with sound and confirms stage, camera, player positions, lives and 2P drop-in`, {
    skip: file ? false : `no Contra: Hard Corps (${version}) ROM`,
  }, () => {
    const rom = file!;
    const id = identify(rom);
    assert.equal(id.support, "supported");
    assert.equal(id.crc32, crc32);

    const m = new Genesis(rom, { sound: true, version: consoleFor(rom) });
    const left = new Float32Array(2048);
    const right = new Float32Array(2048);
    let nonZeroAudio = 0;

    function run(frames: number, btn0 = 0, btn1 = 0): void {
      m.setButtons(0, btn0);
      m.setButtons(1, btn1);
      for (let i = 0; i < frames; i++) {
        m.runFrame();
        const n = m.sound!.drain(left, right);
        for (let j = 0; j < n; j++) {
          if (left[j] !== 0 || right[j] !== 0) nonZeroAudio++;
        }
      }
      m.setButtons(0, 0);
      m.setButtons(1, 0);
    }

    // Boot past intro to title, select 1P and character, then advance through briefing with B.
    run(750);
    for (const b of ["Start", "Start", "B", "A", "C", "Start", "Start", "Start", "B", "Start"]) {
      run(6, buttonMask(b));
      run(90);
    }
    assert.ok(nonZeroAudio > 10000, "sound board produces non-zero audio");

    let enteredPlay = false;
    for (let k = 0; k < 60; k++) {
      run(4, buttonMask("B"));
      run(26);
      if (u16(m.ram, RAM.stage) === 0x0c00 && u16(m.ram, RAM.p1X) > 0) {
        enteredPlay = true;
        break;
      }
    }
    assert.ok(enteredPlay, "reached Stage 1 gameplay");

    // Wait for truck arrival cutscene to finish so P1 stands on the street.
    for (let i = 0; i < 20; i++) {
      run(20, buttonMask("Right"));
      if (hScrollA(m) !== 0) break;
    }
    run(120);

    assert.equal(u16(m.ram, RAM.stage), 0x0c00);
    const camX0 = u16(m.ram, RAM.camX);
    const camY0 = u16(m.ram, RAM.camY);
    assert.equal(-camX0 & 0x3ff, hScrollA(m), "camera X matches negated Plane A HScroll");
    assert.equal(camY0 & 0x3ff, vScrollA(m), "camera Y matches Plane A VScroll");
    assert.equal(u16(m.ram, RAM.camXMax), 2560, "Stage 1 first camera lock sits at 2560");

    run(30, buttonMask("Right+B"));
    const camX1 = u16(m.ram, RAM.camX);
    assert.ok(camX1 > camX0 + 20, "camera X advances while walking right");
    assert.equal(-camX1 & 0x3ff, hScrollA(m), "camera X matches HScroll after scrolling");

    const p1xBefore = u16(m.ram, RAM.p1X);
    run(25, buttonMask("Left"));
    const p1xAfter = u16(m.ram, RAM.p1X);
    assert.ok(p1xAfter < p1xBefore - 20, "P1 X decreases when walking left");

    const p1yBefore = u16(m.ram, RAM.p1Y);
    run(12, buttonMask("C"));
    const p1yJump = u16(m.ram, RAM.p1Y);
    assert.ok(p1yJump < p1yBefore - 20, "P1 Y decreases during jump");
    run(40);
    assert.ok(Math.abs(u16(m.ram, RAM.p1Y) - p1yBefore) <= 20, "P1 Y returns near ground");

    assert.equal(m.ram[RAM.p1Lives], 3);
    assert.equal(m.ram[RAM.p1HitPoints], 3);

    // Drop in Player 2 on port 1: takes 1 life from P1 and spawns P2 at $D780.
    run(6, 0, buttonMask("Start"));
    run(30);
    run(6, 0, buttonMask("Start"));
    run(60);
    assert.equal(m.ram[RAM.p1Lives], 2, "P2 drop-in takes one life from P1");
    assert.equal(m.ram[RAM.p2Lives], 1, "P2 starts with 1 life on drop-in");
    assert.equal(m.ram[RAM.p2HitPoints], 3, "P2 hit-point byte starts at 3");
    const p2x0 = u16(m.ram, RAM.p2X);
    const p2y0 = u16(m.ram, RAM.p2Y);
    assert.ok(p2x0 > 128 && p2y0 > 128, "P2 coordinates populated");

    run(20, 0, buttonMask("Right"));
    assert.ok(u16(m.ram, RAM.p2X) > p2x0 + 15, "P2 X increases when walking right");
    run(10, 0, buttonMask("C"));
    assert.ok(u16(m.ram, RAM.p2Y) < p2y0 - 15, "P2 Y decreases when jumping");
  });
}
