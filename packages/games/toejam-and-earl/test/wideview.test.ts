// ToeJam & Earl wide view and far-objects tests: tile decompressor, overlap match against Plane A,
// all-four-sides margins, off-screen elevator and presents, non-level fallbacks, and RAM invariance.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Genesis } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16 } from "../../shared/bytes.ts";
import { RAM, readPlayState } from "../level.ts";
import { game } from "../module.ts";
import { unpackPieceTiles } from "../sprites.ts";
import { overlapMismatches, type ToeJamWideView } from "../wideview.ts";

const romFile = findGames().find((g) => g.known.game.id === game.id && g.identity.support === "supported")?.path;

const BTN_UP = 1 << 0;
const BTN_DOWN = 1 << 1;
const BTN_LEFT = 1 << 2;
const BTN_RIGHT = 1 << 3;
const BTN_C = 1 << 5;
const BTN_START = 1 << 7;

function press(m: Genesis, btn: number, hold: number, wait: number, wv?: ToeJamWideView): void {
  m.setButtons(0, btn);
  for (let i = 0; i < hold; i++) {
    wv?.beforeFrame();
    m.runFrame();
  }
  m.setButtons(0, 0);
  for (let i = 0; i < wait; i++) {
    wv?.beforeFrame();
    m.runFrame();
  }
}

function nonBlackPixels(pixels: Uint32Array, width: number, x0: number, y0: number, x1: number, y1: number): number {
  let count = 0;
  for (let y = y0; y < y1; y++) {
    const row = y * width;
    for (let x = x0; x < x1; x++) {
      if ((pixels[row + x] & 0x00ffffff) !== 0) count++;
    }
  }
  return count;
}

test("unpackPieceTiles decodes 4-column RLE and raw 4bpp streams", () => {
  // 1 tile = 8 rows per column. Column 0: 8 zeros (-8 = 0xB8 -> 0xB8|0x40=0xF8=-8);
  // Column 1: 8 copies of 0xAB (0xC0 | (-8 & 0x3F) = 0xF8, 0xAB);
  // Column 2: 4 alternating 0x12/0x21 (0x64, 0x12) + 4 copies of 0xFF (0x44);
  // Column 3: 8 literal bytes 1..8 (0x08, 1..8).
  const stream = new Uint8Array([0xb8, 0xf8, 0xab, 0x64, 0x12, 0x44, 0x08, 1, 2, 3, 4, 5, 6, 7, 8]);
  const out = new Uint8Array(32);
  assert.equal(unpackPieceTiles(stream, 0, 1, true, out, 0), true);
  for (let r = 0; r < 8; r++) {
    assert.equal(out[r * 4 + 0], 0x00);
    assert.equal(out[r * 4 + 1], 0xab);
    assert.equal(out[r * 4 + 2], r < 4 ? (r & 1 ? 0x21 : 0x12) : 0xff);
    assert.equal(out[r * 4 + 3], r + 1);
  }

  // Raw copy mode.
  const raw = new Uint8Array(32);
  for (let i = 0; i < 32; i++) raw[i] = i * 3;
  const rawOut = new Uint8Array(32);
  assert.equal(unpackPieceTiles(raw, 0, 1, false, rawOut, 0), true);
  assert.deepEqual(rawOut, raw);
});

test("live ROM: wide view matches Plane A overlap, fills all four margins, draws far objects, falls back on menus/elevator, and preserves RAM", {
  skip: !romFile ? "no ToeJam & Earl (US REV00) ROM" : false,
}, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(romFile!)));
  const m = new Genesis(rom, { sound: false, render: drawWide });
  const wv = game.wideView!(m) as ToeJamWideView;
  wv.viewWidth = 512;
  wv.viewHeight = 288;
  const renderer = wideRenderer(m)!;

  // Title screen must stay at console size.
  for (let i = 0; i < 600; i++) {
    wv.beforeFrame();
    m.runFrame();
  }
  assert.equal(wv.scene, "console");
  assert.equal(renderer.outWidth, 320);
  assert.equal(renderer.outHeight, 224);

  // Enter 1-player Level 1.
  press(m, BTN_START, 5, 60, wv);
  press(m, BTN_START, 5, 60, wv);
  press(m, BTN_DOWN, 5, 20, wv);
  press(m, BTN_START, 5, 60, wv);
  press(m, BTN_START, 5, 120, wv);

  // Wide view should now be active on Level 1.
  assert.equal(wv.scene, "map");
  assert.equal(renderer.outWidth, 512);
  assert.equal(renderer.outHeight, 288);
  assert.equal(wv.bottomPanel, 40);
  assert.equal(overlapMismatches(m, u16(m.ram, RAM.camX), u16(m.ram, RAM.camY)), 0);

  // All four margins must be drawn (non-black pixels on left, right, top, bottom).
  const px = renderer.pixels;
  assert.ok(nonBlackPixels(px, 512, 0, 32, 96, 256) > 500, "left margin drawn");
  assert.ok(nonBlackPixels(px, 512, 416, 32, 512, 256) > 500, "right margin drawn");
  assert.ok(nonBlackPixels(px, 512, 96, 0, 416, 32) > 500, "top margin drawn");
  assert.ok(nonBlackPixels(px, 512, 96, 256, 416, 288) > 500, "bottom margin drawn");

  const level1Start = m.snapshot();

  // Unspawned presents / off-screen elevator should appear in extraEntry at Level 1 start.
  assert.ok(wv.extraCount > 0, `expected far objects in margins, got ${wv.extraCount}`);

  // Walk left and down and verify overlap still matches 100%.
  press(m, BTN_LEFT, 45, 5, wv);
  assert.equal(overlapMismatches(m, u16(m.ram, RAM.camX), u16(m.ram, RAM.camY)), 0);
  press(m, BTN_DOWN, 45, 5, wv);
  assert.equal(overlapMismatches(m, u16(m.ram, RAM.camX), u16(m.ram, RAM.camY)), 0);

  // RAM invariance: wide view ON vs OFF produces identical work RAM.
  const snap = m.snapshot();
  for (let i = 0; i < 20; i++) {
    wv.beforeFrame();
    m.runFrame();
  }
  const ramWide = new Uint8Array(m.ram);

  m.restore(snap);
  wv.forceConsole = true;
  for (let i = 0; i < 20; i++) {
    wv.beforeFrame();
    m.runFrame();
  }
  assert.deepEqual(ramWide, m.ram, "work RAM must be identical with wide view on and off");
  wv.forceConsole = false;

  // Status bars in middle disables bottomPanel lifting.
  wv.panelsAtEdges = false;
  assert.equal(wv.bottomPanel, undefined);
  wv.panelsAtEdges = true;
  assert.equal(wv.bottomPanel, 40);

  // Opening the in-game map screen (C) falls back to console size, then returns when closed.
  press(m, BTN_C, 5, 60, wv);
  assert.equal(wv.scene, "console", "in-game map screen must fall back to console size");
  press(m, BTN_C, 5, 60, wv);
  assert.equal(wv.scene, "map", "closing map screen returns to wide view");

  // Walk to the elevator and ride to Level 2; confirm Level 2 wide view matches Plane A.
  m.restore(level1Start);
  for (let step = 0; step < 70; step++) {
    const s = readPlayState(m.ram);
    assert.ok(s);
    if (Math.abs(s.p1.x - 1392) <= 8 && Math.abs(s.p1.y - 800) <= 8) break;
    let btn = 0;
    if (s.p1.x < 1388) btn |= BTN_RIGHT;
    else if (s.p1.x > 1396) btn |= BTN_LEFT;
    if (s.p1.y > 804) btn |= BTN_UP;
    else if (s.p1.y < 796) btn |= BTN_DOWN;
    press(m, btn, 10, 0, wv);
  }
  press(m, BTN_RIGHT, 15, 0, wv);
  press(m, BTN_UP, 30, 60, wv);
  press(m, BTN_UP, 60, 0, wv);
  for (let f = 0; f < 600 && m.ram[RAM.p1MapLevel] === 1; f++) {
    wv.beforeFrame();
    m.runFrame();
  }
  assert.equal(m.ram[RAM.p1MapLevel], 2, "reached Level 2");
  let sawConsoleInElevator = false;
  for (let f = 0; f < 600; f++) {
    wv.beforeFrame();
    m.runFrame();
    if (wv.scene === "console") {
      sawConsoleInElevator = true;
      break;
    }
  }
  assert.ok(sawConsoleInElevator, "elevator cutscene should fall back to console size");
  // Wait for the elevator cutscene (~11s) to finish and land on Level 2.
  for (let f = 0; f < 850 && wv.scene !== "map"; f++) {
    wv.beforeFrame();
    m.runFrame();
  }
  assert.equal(wv.scene, "map", "Level 2 returns to wide view");
  assert.equal(overlapMismatches(m, u16(m.ram, RAM.camX), u16(m.ram, RAM.camY)), 0);
  // Level 2's own off-screen presents and people reach the margins too (the tables are read per level).
  wv.beforeFrame();
  m.runFrame();
  assert.ok(wv.extraCount > 0, `expected far objects in Level 2's margins, got ${wv.extraCount}`);
});

test("live ROM: two players on one shared screen get the wide view; split screen keeps the console picture", {
  skip: !romFile ? "no ToeJam & Earl (US REV00) ROM" : false,
}, () => {
  const m = new Genesis(cartridgeImage(new Uint8Array(readFileSync(romFile!))), { sound: false, render: drawWide });
  const wv = game.wideView!(m) as ToeJamWideView;
  wv.viewWidth = 512;
  wv.viewHeight = 288;
  const renderer = wideRenderer(m)!;
  press(m, 0, 0, 600, wv);
  // The menu's first choice is 2-player.
  for (const wait of [60, 60, 60, 320]) press(m, BTN_START, 5, wait, wv);
  const shared = () => {
    assert.equal(m.ram[RAM.splitScreen], 0);
    assert.equal(wv.scene, "map");
    assert.equal(renderer.outWidth, 512);
    assert.equal(overlapMismatches(m, u16(m.ram, RAM.camX), u16(m.ram, RAM.camY)), 0);
    assert.ok(nonBlackPixels(renderer.pixels, 512, 0, 32, 96, 256) > 500, "left margin drawn");
  };
  shared();
  // Player 1 walks away from Player 2 until the screen splits, then back until it joins again.
  for (let i = 0; i < 12 && !m.ram[RAM.splitScreen]; i++) press(m, BTN_LEFT, 60, 5, wv);
  assert.equal(m.ram[RAM.splitScreen], 1, "screen splits");
  assert.equal(wv.scene, "console");
  for (let i = 0; i < 12 && m.ram[RAM.splitScreen]; i++) press(m, BTN_RIGHT, 60, 5, wv);
  press(m, 0, 0, 60, wv);
  shared();
});
