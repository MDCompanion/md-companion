// Streets of Rage's wide view: the map reader and the guard, then, with local ROMs (skipped without
// them), cells matched exactly and real scenery in both margins of Round 1, and the console's
// picture on the title screen.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import {
  ELEVATOR_STAGE,
  HUD_LINES,
  LAYER,
  MODE_ADDR,
  MODE_PLAY,
  PLAYERS_ADDR,
  STAGE_ADDR,
  cellEntry,
  inPlay,
  planeMismatches,
  recordSane,
  wideView,
} from "../wideview.ts";

function put16(mem: Uint8Array, at: number, value: number): void {
  mem[at & 0xffff] = (value >> 8) & 0xff;
  mem[(at + 1) & 0xffff] = value & 0xff;
}

function put32(mem: Uint8Array, at: number, value: number): void {
  put16(mem, at, value >>> 16);
  put16(mem, at + 2, value & 0xffff);
}

function makeRecords(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  // Plane A: 64x16 metatiles at $FF0000, metatile table at $FF4000
  put32(ram, LAYER[0] + 0x2a, 0xff0000);
  put16(ram, LAYER[0] + 0x2e, 64);
  put16(ram, LAYER[0] + 0x30, 16);
  put32(ram, LAYER[0] + 0x32, 0xff4000);
  // Plane B: 64x16 metatiles at $FF2000, metatile table at $FF4800
  put32(ram, LAYER[1] + 0x2a, 0xff2000);
  put16(ram, LAYER[1] + 0x2e, 64);
  put16(ram, LAYER[1] + 0x30, 16);
  put32(ram, LAYER[1] + 0x32, 0xff4800);
  return ram;
}

test("recordSane and cellEntry decode 16x16 metatile maps and reject out-of-bounds cells", () => {
  const ram = makeRecords();
  assert.equal(recordSane(ram, 0), true);
  assert.equal(recordSane(ram, 1), true);

  // Metatile #5 at (mx=3, my=2) -> cells (6..7, 4..5)
  ram[0x0000 + 2 * 64 + 3] = 5;
  put16(ram, 0x4000 + 5 * 8 + 0, 0x2011);
  put16(ram, 0x4000 + 5 * 8 + 2, 0x2012);
  put16(ram, 0x4000 + 5 * 8 + 4, 0x2013);
  put16(ram, 0x4000 + 5 * 8 + 6, 0x2014);

  assert.equal(cellEntry(ram, 0, 6, 4), 0x2011);
  assert.equal(cellEntry(ram, 0, 7, 4), 0x2012);
  assert.equal(cellEntry(ram, 0, 6, 5), 0x2013);
  assert.equal(cellEntry(ram, 0, 7, 5), 0x2014);
  assert.equal(cellEntry(ram, 0, -1, 4), 0);
  assert.equal(cellEntry(ram, 0, 128, 4), 0);
  assert.equal(cellEntry(ram, 0, 6, 32), 0);

  // Narrow or invalid pointers fail recordSane
  put16(ram, LAYER[0] + 0x2e, 20);
  assert.equal(recordSane(ram, 0), false);
});

test("inPlay guards title/menus, two-player play, and Round 7 elevator", () => {
  const ram = makeRecords();
  put16(ram, MODE_ADDR, MODE_PLAY);
  put16(ram, STAGE_ADDR, 0);
  ram[PLAYERS_ADDR] = 1;
  const reg = new Uint8Array(24);
  reg[12] = 0x81;
  reg[16] = 0x01;
  reg[11] = 0x00;
  reg[17] = 0x00;
  reg[18] = 0x04;
  const fake = { ram, vdp: { reg } } as unknown as Genesis;

  assert.equal(inPlay(fake), true);
  // A boss's health bar adds a fifth row to the strip; any other height is not the counters
  reg[18] = 0x05;
  assert.equal(inPlay(fake), true);
  reg[18] = 0x06;
  assert.equal(inPlay(fake), false);
  reg[18] = 0x04;
  // Two-player active -> console size
  ram[PLAYERS_ADDR] = 3;
  assert.equal(inPlay(fake), false);
  ram[PLAYERS_ADDR] = 1;
  // Round 7 elevator -> console size
  put16(ram, STAGE_ADDR, ELEVATOR_STAGE);
  assert.equal(inPlay(fake), false);
  put16(ram, STAGE_ADDR, 0);
  // Non-play mode (e.g. title) -> console size
  put16(ram, MODE_ADDR, 0x0a);
  assert.equal(inPlay(fake), false);
});

test("verified ROMs: wide view stays console on title and draws both margins in Round 1", (t) => {
  const found = findGames().filter((g) => g.known.game.id === game.id && g.identity.support === "supported");
  if (found.length === 0) {
    t.skip("no verified Streets of Rage ROM found");
    return;
  }

  for (const copy of found) {
    const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
    const g = new Genesis(rom, { sound: true, render: drawWide });
    const wv = wideView(g);
    wv.viewWidth = 480;
    wv.viewHeight = 224;

    const run = (n: number, btns = "") => {
      g.setButtons(0, btns ? buttonMask(btns) : 0);
      for (let i = 0; i < n; i++) {
        wv.beforeFrame();
        g.runFrame();
      }
      g.setButtons(0, 0);
    };

    run(360);
    assert.equal(wv.scene, "console", `${copy.identity.version}: intro stays console`);
    run(5, "Start");
    run(90);
    assert.equal(wv.scene, "console", `${copy.identity.version}: title stays console`);

    for (let k = 0; k < 8; k++) {
      if (g.vdp.reg[18] === 0x04 && ((g.ram[MODE_ADDR] << 8) | g.ram[MODE_ADDR + 1]) === MODE_PLAY) break;
      run(5, "Start");
      run(90);
    }
    // Wait past Round 1 banner and walk right so both side margins hold real street scenery
    run(540);
    run(260, "Right");

    assert.equal(wv.scene, "level", `${copy.identity.version}: Round 1 grows to wide view`);
    assert.equal(planeMismatches(g, 0), 0, `${copy.identity.version}: Plane A zero mismatches`);
    assert.equal(planeMismatches(g, 1), 0, `${copy.identity.version}: Plane B zero mismatches`);

    const r = wideRenderer(g)!;
    assert.equal(r.outWidth, 480);
    assert.equal(r.outHeight, 224);
    assert.equal(r.mapDrawn, true, `${copy.identity.version}: margins drawn from map`);

    let leftLit = 0;
    let rightLit = 0;
    for (let y = HUD_LINES; y < 224; y++) {
      const row = y * r.outWidth;
      for (let x = 0; x < 80; x++) if ((r.pixels[row + x] & 0x00ffffff) !== 0) leftLit++;
      for (let x = 400; x < 480; x++) if ((r.pixels[row + x] & 0x00ffffff) !== 0) rightLit++;
    }
    assert.ok(leftLit > 2000, `${copy.identity.version}: left margin has real scenery (${leftLit} lit px)`);
    assert.ok(rightLit > 2000, `${copy.identity.version}: right margin has real scenery (${rightLit} lit px)`);

    // Switching back to console size drops cleanly
    wv.forceConsole = true;
    run(2);
    assert.equal(wv.scene, "console");
    assert.equal(r.outWidth, 320);
  }
});
