// Golden Axe III's wide view: the map reader and the guard, then, with a local ROM (skipped without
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
  OFF_CELL_X,
  OFF_CELL_Y,
  OFF_CHUNK_TABLE,
  OFF_GRID_PTR,
  OFF_GRID_W,
  OFF_META_HEADER,
  OFF_WORLD_X,
  OFF_WORLD_Y,
  REC_A,
  cellEntry,
  chunkAt,
  inPlay,
  layoutSane,
  mapBaseCells,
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
  const rom = new Uint8Array(0x100000);
  const ram = new Uint8Array(0x10000);
  // Grid at $70000 (width 10): row 1 col 1 = chunk 1, border cols = 0
  put16(ram, REC_A + OFF_CELL_X, 0x000e); // chunk 0, cell 14 (+6 = chunk 1 cell 0)
  put16(ram, REC_A + OFF_CELL_Y, 0x0108); // chunk 1, cell 8
  put16(ram, REC_A + OFF_WORLD_X, 256);
  put16(ram, REC_A + OFF_WORLD_Y, 256);
  put16(ram, REC_A + OFF_GRID_W, 10);
  put32(ram, REC_A + OFF_GRID_PTR, 0x70000);
  put32(ram, REC_A + OFF_CHUNK_TABLE, 0x70100);
  put32(ram, REC_A + OFF_META_HEADER, 0x70200);
  rom[0x70000 + 10 + 1] = 1;
  // Chunk 1 pointer = $60000, set 0
  rom[0x70104] = 0x00;
  rom[0x70105] = 0x06;
  rom[0x70106] = 0x00;
  rom[0x70107] = 0x00;
  // Metatile set 0 (6 bytes): table $50000, baseAttr $6001
  rom[0x70200] = 0x00;
  rom[0x70201] = 0x05;
  rom[0x70202] = 0x00;
  rom[0x70203] = 0x00;
  rom[0x70204] = 0x60;
  rom[0x70205] = 0x01;
  // Chunk 1 metatile (0, 4) (cellY=0 -> mapY=36 -> lyCell=8 -> ly=4) = metatile 3
  rom[0x60000 + 4 * 10 + 0] = 3;
  // Metatile 3: four quadrants [0x0001, 0x0002, 0x0003, 0x0004]
  for (let q = 0; q < 4; q++) {
    rom[0x50000 + 3 * 8 + q * 2] = 0x00;
    rom[0x50000 + 3 * 8 + q * 2 + 1] = q + 1;
  }
  return { rom, ram };
}

test("layoutSane accepts a valid stage record and rejects blank or single-screen records", () => {
  const { rom, ram } = makeStage();
  assert.equal(layoutSane(ram, rom.length), true);
  assert.equal(layoutSane(new Uint8Array(0x10000), rom.length), false);
  put16(ram, REC_A + OFF_GRID_W, 2);
  assert.equal(layoutSane(ram, rom.length), false);
});

test("cellEntry decodes 10x14 chunks into 16x16 metatile quadrants with baseAttr and returns 0 in border chunks", () => {
  const { rom, ram } = makeStage();
  assert.equal(chunkAt(rom, ram, 0, 0), 1);
  assert.equal(chunkAt(rom, ram, -1, 0), 0);
  assert.equal(cellEntry(rom, ram, 0, 0), 0x6002);
  assert.equal(cellEntry(rom, ram, 1, 0), 0x6003);
  assert.equal(cellEntry(rom, ram, 0, 1), 0x6004);
  assert.equal(cellEntry(rom, ram, 1, 1), 0x6005);
  assert.equal(cellEntry(rom, ram, -1, 0), 0);
});

test("a layer's place in its map is read to the cell, not to a whole chunk", () => {
  const { ram } = makeStage();
  // Stage 1 once the wagon has gone: column 182, 6 cells left of the screen, at camera 666.
  put16(ram, REC_A + OFF_CELL_X, 0x0902);
  put16(ram, REC_A + OFF_WORLD_X, 666 + 256);
  assert.equal(mapBaseCells(ram, REC_A).baseX, 104);
});

test("inPlay stays false on a freshly reset machine", () => {
  const g = new Genesis(new Uint8Array(0x100000), { render: drawWide });
  assert.equal(inPlay(g), false);
  const wv = wideView(g);
  wv.viewWidth = 480;
  wv.viewHeight = 224;
  wv.beforeFrame();
  assert.equal(wv.scene, "console");
});

test("verified ROM: title stays console, Stage 1 grows wide with real scenery in both margins", (t) => {
  const found = findGames().filter((g) => g.known.game.id === game.id && g.identity.support === "supported");
  if (found.length === 0) {
    t.skip("no verified Golden Axe III ROM found");
    return;
  }

  for (const copy of found) {
    const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
    const g = new Genesis(rom, { sound: true, version: 0x20, render: drawWide });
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

    run(240);
    assert.equal(wv.scene, "console", `${copy.identity.version}: title stays console`);

    for (let i = 0; i < 12; i++) {
      run(10, "Start");
      run(90);
      if (g.ram[0xc8e6] > 0) break;
    }

    // Clear initial enemies and scroll right past camX = 80 so both margins hold real stage scenery.
    for (let step = 0; step < 25; step++) {
      if (step === 2) {
        run(5, "A");
        run(120);
      }
      run(15, "Right");
      run(5, "B");
      run(15, "Right");
      const camX = ((g.ram[REC_A + OFF_WORLD_X] << 8) | g.ram[REC_A + OFF_WORLD_X + 1]) - 256;
      if (camX >= 80 && planeAMismatches(g) === 0 && (wv.scene as string) === "level") break;
    }

    const camX = ((g.ram[REC_A + OFF_WORLD_X] << 8) | g.ram[REC_A + OFF_WORLD_X + 1]) - 256;
    assert.ok(camX >= 80, `${copy.identity.version}: scrolled right (camX=${camX})`);
    assert.equal(wv.scene, "level", `${copy.identity.version}: grows wide in Stage 1`);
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
