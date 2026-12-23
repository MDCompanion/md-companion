// ToeJam & Earl: Tweak patch structure, checksum balance, and live 1-player and 2-player checks
// proving each Tweak works by button input alongside the wide view and companion panels.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { PanelStore } from "../../../companion-kit/src/pagepanels.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import { patchFits, patchesOverlap, writePatch } from "../../../machine/src/patch.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { FIVE_LIVES, HOUSE_RULES, LONGER_PRESENTS, WALK_FASTER } from "../houserules.ts";
import { RAM } from "../level.ts";
import { game } from "../module.ts";
import { observer } from "../panels.ts";
import { STATUS_RAM } from "../status.ts";
import type { ToeJamWideView } from "../wideview.ts";

const romFile = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported")?.path;

const BTN_UP = 1 << 0;
const BTN_DOWN = 1 << 1;
const BTN_RIGHT = 1 << 3;
const BTN_B = 1 << 4;
const BTN_A = 1 << 6;
const BTN_START = 1 << 7;

const PRESENT_TIMER_P1 = 0xde52;
const PRESENT_TIMER_P2 = 0xde54;

function u16(ram: Uint8Array, addr: number): number {
  return (ram[addr] << 8) | ram[addr + 1];
}

function romWordSum(rom: Uint8Array): number {
  let sum = 0;
  for (let i = 0x200; i < rom.length; i += 2) sum = (sum + ((rom[i] << 8) | rom[i + 1])) & 0xffff;
  return sum;
}

function press(m: Genesis, btn: number, hold: number, wait: number, port = 0): void {
  m.setButtons(port, btn);
  for (let i = 0; i < hold; i++) m.runFrame();
  m.setButtons(port, 0);
  for (let i = 0; i < wait; i++) m.runFrame();
}

function memStore(): PanelStore {
  const map = new Map<string, Uint8Array>();
  return {
    async get(k) {
      return map.get(k) ?? null;
    },
    async set(k, v) {
      map.set(k, new Uint8Array(v));
    },
    async keys(prefix) {
      return [...map.keys()].filter((k) => k.startsWith(prefix)).sort();
    },
  };
}

test("Tweaks are registered, non-overlapping, and refuse a mismatched ROM", () => {
  assert.equal(game.houseRules, HOUSE_RULES);
  assert.equal(HOUSE_RULES.length, 3);
  for (let i = 0; i < HOUSE_RULES.length; i++) {
    for (let j = i + 1; j < HOUSE_RULES.length; j++) {
      assert.equal(patchesOverlap(HOUSE_RULES[i].patch, HOUSE_RULES[j].patch), false);
    }
  }
  const blank = new Uint8Array(0x100000);
  for (const rule of HOUSE_RULES) {
    assert.equal(patchFits(blank, rule.patch), false, `${rule.id} refuses blank ROM`);
  }
});

test("live ROM: Tweaks keep the ROM checksum and work in 1-player and 2-player play with wide view and panels", {
  skip: !romFile ? "no ToeJam & Earl (US REV00) ROM" : false,
}, async () => {
  const baseRom = cartridgeImage(new Uint8Array(readFileSync(romFile!)));
  const headerSum = (baseRom[0x18e] << 8) | baseRom[0x18f];
  assert.equal(romWordSum(baseRom), headerSum);

  // Verify every patch fits the verified ROM and preserves the 16-bit ROM checksum.
  const patchedRom = new Uint8Array(baseRom);
  for (const rule of HOUSE_RULES) {
    assert.equal(patchFits(patchedRom, rule.patch), true, `${rule.id} fits US rev 00`);
    writePatch(patchedRom, rule.patch, true);
    assert.equal(romWordSum(patchedRom), headerSum, `${rule.id} preserves ROM checksum`);
  }

  // Helper to boot into 1P or 2P Level 1 and measure lives, walking delta and Starter Sneakers timer.
  async function measure(rom: Uint8Array, twoPlayer: boolean) {
    const m = new Genesis(rom, twoPlayer ? undefined : { sound: false, render: drawWide });
    const wv = twoPlayer ? null : (game.wideView!(m) as ToeJamWideView);
    if (wv) {
      wv.viewWidth = 512;
      wv.viewHeight = 288;
    }
    const stepFrame = () => {
      if (wv) wv.beforeFrame();
      m.runFrame();
    };
    const pressW = (btn: number, hold: number, wait: number, port = 0) => {
      m.setButtons(port, btn);
      for (let i = 0; i < hold; i++) stepFrame();
      m.setButtons(port, 0);
      for (let i = 0; i < wait; i++) stepFrame();
    };
    for (let i = 0; i < 600; i++) stepFrame();
    pressW(BTN_START, 5, 60);
    pressW(BTN_START, 5, 60);
    if (!twoPlayer) pressW(BTN_DOWN, 5, 20);
    pressW(BTN_START, 5, 60);
    pressW(BTN_START, 5, 120);

    const obs = await observer(memStore());
    obs.take(900, m.ram, []);
    const views = obs.views();

    // Check wide view in 1-player mode on Level 1.
    const renderer = wv ? wideRenderer(m) : null;
    const wideOk = !wv || (wv.scene === "map" && renderer?.outWidth === 512 && renderer?.outHeight === 288 && wv.extraCount > 0);

    const p1Lives = m.ram[STATUS_RAM.p1Lives];
    const p2Lives = twoPlayer ? m.ram[STATUS_RAM.p2Lives] : -1;
    const x1_0 = u16(m.ram, RAM.p1X);
    const y1_0 = u16(m.ram, RAM.p1Y);
    const x2_0 = twoPlayer ? u16(m.ram, RAM.p2X) : 0;
    const y2_0 = twoPlayer ? u16(m.ram, RAM.p2Y) : 0;

    m.setButtons(0, BTN_RIGHT);
    if (twoPlayer) m.setButtons(1, BTN_RIGHT);
    for (let i = 0; i < 40; i++) m.runFrame();
    m.setButtons(0, 0);
    if (twoPlayer) m.setButtons(1, 0);
    const dx1 = u16(m.ram, RAM.p1X) - x1_0;
    const dx2 = twoPlayer ? u16(m.ram, RAM.p2X) - x2_0 : 0;

    m.setButtons(0, BTN_UP);
    if (twoPlayer) m.setButtons(1, BTN_UP);
    for (let i = 0; i < 40; i++) m.runFrame();
    m.setButtons(0, 0);
    if (twoPlayer) m.setButtons(1, 0);
    const dy1 = y1_0 - u16(m.ram, RAM.p1Y);
    const dy2 = twoPlayer ? y2_0 - u16(m.ram, RAM.p2Y) : 0;

    // Activate Starter Sneakers (slot 0) on P1 (and P2 in 2-player mode) and read the timer.
    press(m, BTN_B, 5, 20, 0);
    press(m, BTN_A, 5, 15, 0);
    const p1Present = m.ram[STATUS_RAM.activePresent];
    const p1Timer = u16(m.ram, PRESENT_TIMER_P1);

    let p2Present = 0xff;
    let p2Timer = 0;
    if (twoPlayer) {
      press(m, BTN_B, 5, 20, 1);
      press(m, BTN_A, 5, 15, 1);
      p2Present = m.ram[STATUS_RAM.activePresent + 1];
      p2Timer = u16(m.ram, PRESENT_TIMER_P2);
    }

    return { views, wideOk, p1Lives, p2Lives, dx1, dy1, dx2, dy2, p1Present, p1Timer, p2Present, p2Timer };
  }

  // 1-player: plain vs all three Tweaks on.
  const plain1p = await measure(baseRom, false);
  const tweak1p = await measure(patchedRom, false);

  assert.equal(tweak1p.wideOk, true, "wide view renders cleanly with Tweaks on");
  assert.equal(tweak1p.views.level, 1, "Map panel tracks Level 1 with Tweaks on");
  assert.equal(tweak1p.views.status?.players[0].lives, 5, "Status panel reports 5 starting lives in 1P");
  assert.equal(plain1p.p1Lives, 3);
  assert.equal(tweak1p.p1Lives, 5);
  assert.ok(tweak1p.dx1 >= Math.floor(plain1p.dx1 * 1.4), `1P X faster: ${tweak1p.dx1} vs ${plain1p.dx1}`);
  assert.ok(tweak1p.dy1 >= Math.floor(plain1p.dy1 * 1.4), `1P Y faster: ${tweak1p.dy1} vs ${plain1p.dy1}`);
  assert.equal(plain1p.p1Present, 7);
  assert.equal(tweak1p.p1Present, 7);
  assert.ok(plain1p.p1Timer > 700 && plain1p.p1Timer <= 750, `1P plain sneakers timer: ${plain1p.p1Timer}`);
  assert.ok(tweak1p.p1Timer > 1450 && tweak1p.p1Timer <= 1500, `1P doubled sneakers timer: ${tweak1p.p1Timer}`);

  // 2-player: plain vs all three Tweaks on.
  const plain2p = await measure(baseRom, true);
  const tweak2p = await measure(patchedRom, true);

  assert.equal(tweak2p.views.status?.players.length, 2, "Status panel tracks both players in 2P with Tweaks on");
  assert.equal(tweak2p.views.status?.players[0].lives, 5);
  assert.equal(tweak2p.views.status?.players[1].lives, 5);
  assert.equal(plain2p.p1Lives, 3);
  assert.equal(plain2p.p2Lives, 3);
  assert.equal(tweak2p.p1Lives, 5);
  assert.equal(tweak2p.p2Lives, 5);
  assert.ok(tweak2p.dx1 >= Math.floor(plain2p.dx1 * 1.4), `2P P1 X faster: ${tweak2p.dx1} vs ${plain2p.dx1}`);
  assert.ok(tweak2p.dy1 >= Math.floor(plain2p.dy1 * 1.4), `2P P1 Y faster: ${tweak2p.dy1} vs ${plain2p.dy1}`);
  assert.ok(tweak2p.dx2 >= Math.floor(plain2p.dx2 * 1.4), `2P P2 X faster: ${tweak2p.dx2} vs ${plain2p.dx2}`);
  assert.ok(tweak2p.dy2 >= Math.floor(plain2p.dy2 * 1.4), `2P P2 Y faster: ${tweak2p.dy2} vs ${plain2p.dy2}`);
  assert.equal(tweak2p.p1Present, 7);
  assert.equal(tweak2p.p2Present, 7);
  assert.ok(tweak2p.p1Timer > 1450 && tweak2p.p1Timer <= 1500, `2P P1 doubled sneakers timer: ${tweak2p.p1Timer}`);
  assert.ok(tweak2p.p2Timer > 1450 && tweak2p.p2Timer <= 1500, `2P P2 doubled sneakers timer: ${tweak2p.p2Timer}`);

  // Also ensure individual patches can be cleanly taken off.
  for (const patch of [WALK_FASTER, LONGER_PRESENTS, FIVE_LIVES]) {
    writePatch(patchedRom, patch, false);
  }
  assert.deepEqual(patchedRom, baseRom, "taking all Tweaks off restores the ROM byte-for-byte");
});
