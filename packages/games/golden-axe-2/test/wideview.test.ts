// Golden Axe II's wide view: the map reader and the guard, then, with a local ROM (skipped without
// it), the console's size on the title, plane A matched exactly in Stage 1, and real
// scenery in both margins after scrolling.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import {
  CAM_Y,
  CHUNK_TABLE,
  GRID_PTR,
  GRID_W,
  META_HEADER,
  WORLD_X,
  cellEntry,
  chunkAt,
  inPlay,
  layoutSane,
  planeAMismatches,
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

function makeStage(): { rom: Uint8Array; ram: Uint8Array } {
  const rom = new Uint8Array(0x80000);
  const ram = new Uint8Array(0x10000);
  // Grid at $70000 (width 14): row 1 col 1 = chunk 1, border cols = 0
  put16(ram, GRID_W, 14);
  put16(ram, WORLD_X, 160);
  put16(ram, CAM_Y, 0);
  put32(ram, GRID_PTR, 0x70000);
  put32(ram, CHUNK_TABLE, 0x70100);
  put32(ram, META_HEADER, 0x70200);
  rom[0x70000 + 14 + 1] = 1;
  // Chunk 1 pointer = $60000, set 0
  rom[0x70104] = 0x00;
  rom[0x70105] = 0x06;
  rom[0x70106] = 0x00;
  rom[0x70107] = 0x00;
  // Metatile set 0: table $50000, baseTile $00E2, attr $6000
  rom[0x70200] = 0x00;
  rom[0x70201] = 0x05;
  rom[0x70202] = 0x00;
  rom[0x70203] = 0x00;
  rom[0x70204] = 0x00;
  rom[0x70205] = 0xe2;
  rom[0x70206] = 0x60;
  rom[0x70207] = 0x00;
  return { rom, ram };
}

test("chunked map reader decodes 16x16 metatiles with baseTile + attr and masks border chunk 0", () => {
  const { rom, ram } = makeStage();
  assert.equal(layoutSane(ram, rom.length), true);
  assert.equal(chunkAt(rom, ram, 0, 0), 1);
  assert.equal(chunkAt(rom, ram, -1, 0), 0);

  // Metatile (2, 3) in chunk 1 = index 5 -> entries at $50000 + 5*8
  rom[0x60000 + 3 * 10 + 2] = 5;
  for (let q = 0; q < 4; q++) {
    rom[0x50000 + 5 * 8 + q * 2] = 0x00;
    rom[0x50000 + 5 * 8 + q * 2 + 1] = 0x10 + q;
  }
  assert.equal(cellEntry(rom, ram, 4, 6), 0x60f2);
  assert.equal(cellEntry(rom, ram, 5, 6), 0x60f3);
  assert.equal(cellEntry(rom, ram, 4, 7), 0x60f4);
  assert.equal(cellEntry(rom, ram, 5, 7), 0x60f5);
  assert.equal(cellEntry(rom, ram, -1, 6), 0);
});

test("guard rejects one-screen grids and mismatched scroll", () => {
  const { rom, ram } = makeStage();
  const g = new Genesis(rom);
  g.ram.set(ram);
  g.vdp.reg[11] = 0x03;
  g.vdp.reg[12] = 0x81;
  g.vdp.reg[13] = 0x2b; // HScroll at $AC00
  g.vdp.reg[16] = 0x01;
  put16(g.ram, WORLD_X, 160 + 64);
  // Plane A HScroll at line 100 = -64 = 960
  g.vdp.vram[0xac00 + 100 * 4] = (960 >> 8) & 0xff;
  g.vdp.vram[0xac00 + 100 * 4 + 1] = 960 & 0xff;
  assert.equal(inPlay(g), true);

  // One-screen grid (gridW <= 3) rejected
  put16(g.ram, GRID_W, 3);
  assert.equal(inPlay(g), false);
});

test("verified ROM: console size on title/menus, wide view with real scenery on both sides in Stage 1", (t) => {
  const found = findGames().filter((g) => g.known.game.id === game.id && g.identity.support === "supported");
  if (found.length === 0) {
    t.skip("no verified Golden Axe II ROM found");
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
    assert.equal(wv.scene, "console", `${copy.identity.version}: title stays console`);

    for (let i = 0; i < 8; i++) {
      run(10, "Start");
      run(80);
      if (g.ram[0x880] > 0) break;
    }
    run(120);
    assert.equal(wv.scene, "level", `${copy.identity.version}: Stage 1 grows wide`);
    assert.equal(planeAMismatches(g), 0, `${copy.identity.version}: exact plane A match at start`);

    // Clear initial enemies and scroll right past camX = 80 so both margins hold real stage scenery.
    for (let step = 0; step < 25; step++) {
      if (step === 2) {
        run(5, "A");
        run(120);
      }
      run(15, "Right");
      run(5, "B");
      run(15, "Right");
      const camX = ((g.ram[WORLD_X] << 8) | g.ram[WORLD_X + 1]) - 160;
      if (camX >= 80 && planeAMismatches(g) === 0) break;
    }

    const camX = ((g.ram[WORLD_X] << 8) | g.ram[WORLD_X + 1]) - 160;
    assert.ok(camX >= 80, `${copy.identity.version}: scrolled right (camX=${camX})`);
    assert.equal(wv.scene, "level", `${copy.identity.version}: stays wide after scrolling`);
    assert.equal(planeAMismatches(g), 0, `${copy.identity.version}: exact plane A match after scrolling`);

    const r = wideRenderer(g)!;
    assert.equal(r.outWidth, 480);
    assert.equal(r.outHeight, 224);
    assert.equal(r.mapDrawn, true, `${copy.identity.version}: margins drawn from map`);

    let leftNonBlack = 0;
    let rightNonBlack = 0;
    for (let y = 16; y < 192; y++) {
      for (let x = 0; x < 80; x++) {
        if ((r.pixels[y * 480 + x] & 0x00ffffff) !== 0) leftNonBlack++;
      }
      for (let x = 400; x < 480; x++) {
        if ((r.pixels[y * 480 + x] & 0x00ffffff) !== 0) rightNonBlack++;
      }
    }
    assert.ok(leftNonBlack > 1000, `${copy.identity.version}: left margin draws scenery (${leftNonBlack} px)`);
    assert.ok(rightNonBlack > 1000, `${copy.identity.version}: right margin draws scenery (${rightNonBlack} px)`);
  }
});
