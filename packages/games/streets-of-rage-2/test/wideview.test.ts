// Streets of Rage 2's wide view: the map reader and the guard, then, with local ROMs (skipped
// without them), cells matched exactly and real scenery in both margins of Stage 1, and the
// console's picture on the title screen.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { versionRegister } from "../../../machine/src/game.ts";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import {
  ELEVATOR_STAGE,
  HUD_LINES,
  P2_LIVES_ADDR,
  SCENE_ADDR,
  STAGE_ADDR,
  SCROLL_AX_ADDR,
  STRIDE_ADDR,
  SWAPPED_ADDR,
  TWO_PLAYER_ADDR,
  cellEntry,
  inPlay,
  planeMismatches,
  romTables,
  wideView,
  type RomMapTables,
} from "../wideview.ts";

function put16(mem: Uint8Array, at: number, value: number): void {
  mem[at] = (value >> 8) & 0xff;
  mem[at + 1] = value & 0xff;
}

function put32(mem: Uint8Array, at: number, value: number): void {
  put16(mem, at, value >>> 16);
  put16(mem, at + 2, value & 0xffff);
}

function makeFakeRomAndTables(): { rom: Uint8Array; tables: RomMapTables } {
  const rom = new Uint8Array(0x5000);
  const tables: RomMapTables = { tableA: 0x3df6, tableB: 0x3de4, ptrTable: 0x4092, limits: 0x3996, scrolls: 0x3178, starts: 0x4200 };
  // Stage 0 -> stageA at $3e16, stageB at $3e08; scene 0 -> mapA at $3f20, mapB at $3f30
  put16(rom, tables.tableA, 0x3e16 - tables.tableA);
  put16(rom, 0x3e16, 0x3f20 - 0x3e16);
  put16(rom, tables.tableB, 0x3e08 - tables.tableB);
  put16(rom, 0x3e08, 0x3f30 - 0x3e08);
  // Screen grid: Plane A = [0, 1, 20, 20], Plane B = [4, 5, 20, 20]
  rom.set([0, 1, 20, 20], 0x3f20);
  rom.set([4, 5, 20, 20], 0x3f30);
  // Scene 0 redraws plane A as the camera moves; scene 1 has another scroll routine and shares both grids
  put16(rom, tables.scrolls, 0x3188 - tables.scrolls);
  put16(rom, 0x3188, tables.scrolls + 0xa0 - 0x3188);
  put16(rom, 0x3e18, 0x3f20 - 0x3e16);
  put16(rom, 0x3e0a, 0x3f30 - 0x3e08);
  // The street camera stops at 192 in scene 0 and at 448 in scene 1
  put16(rom, tables.limits, 0x39a8 - tables.limits);
  put16(rom, 0x39a8, -192);
  put16(rom, 0x39b0, -448);
  // Both planes are drawn afresh in scene 0 only
  put16(rom, tables.starts, 0x4212 - tables.starts);
  rom.set([1, 1, 0, 0, 0, 0, 0, 0], 0x4212);
  for (let i = 0; i < 20; i++) put32(rom, tables.ptrTable + i * 4, 0xff0000 + i * 0x800);
  put32(rom, tables.ptrTable + 20 * 4, 0x000040e6);
  put16(rom, 0x40e6, 0x0780);
  return { rom, tables };
}

test("cellEntry decodes 256x256-pixel RAM screens and rejects blank sentinel and out-of-bounds cells", () => {
  const { rom, tables } = makeFakeRomAndTables();
  const ram = new Uint8Array(0x10000);
  put16(ram, STRIDE_ADDR, 4);
  put16(ram, STAGE_ADDR, 0);
  put16(ram, SCENE_ADDR, 0);

  // Screen 1 (Plane A, sx=1) lives at $FF0800: put tile $C11F at local cell (3, 7) -> world cell (35, 7)
  put16(ram, 0x0800 + (7 * 32 + 3) * 2, 0xc11f);
  // Screen 4 (Plane B, sx=0) lives at $FF2000: put tile $4086 at local cell (5, 10) -> world cell (5, 10)
  put16(ram, 0x2000 + (10 * 32 + 5) * 2, 0x4086);

  assert.equal(cellEntry(rom, tables, ram, 0, 35, 7), 0xc11f);
  assert.equal(cellEntry(rom, tables, ram, 1, 5, 10), 0x4086);
  // Sentinel screen (id 20) at sx=2 -> blank tile $0780 from ROM $40E6
  assert.equal(cellEntry(rom, tables, ram, 0, 64, 7), 0x0780);
  // Negative and past-stride cells -> the same blank tile (tile 0 can be solid art)
  assert.equal(cellEntry(rom, tables, ram, 0, -1, 7), 0x0780);
  assert.equal(cellEntry(rom, tables, ram, 0, 128, 7), 0x0780);
  // Blank ROM has no tables
  assert.equal(romTables(new Uint8Array(0x5000)), null);
});

test("cellEntry: a street without a given width ends at its camera's limit, and a plane the game stops drawing", () => {
  const { rom, tables } = makeFakeRomAndTables();
  const ram = new Uint8Array(0x10000);
  // Screen 5 is the street's second, 20 its third; screens 0 and 1 are plane A's
  put16(ram, 5 * 0x800, 0x4005);
  put16(ram, 0, 0x4000);
  put16(ram, 0x800, 0x4001);
  rom[0x3f32] = 5;
  rom[0x3f33] = 5;
  // Two scenes share the grid: the later one's limit counts in both, (448 + 320) / 256 = 3 screens
  assert.equal(cellEntry(rom, tables, ram, 1, 64, 0), 0x4005);
  assert.equal(cellEntry(rom, tables, ram, 1, 96, 0), 0x0780);
  // Scene 1's routine leaves plane A alone after scene 0 drew it along the street: blank
  put16(ram, SCENE_ADDR, 2);
  assert.equal(cellEntry(rom, tables, ram, 0, 0, 0), 0x0780);
  // Drawn at the start and never again: its two screens repeat both ways
  rom[0x4212 + 4 + 1] = 1;
  assert.equal(cellEntry(rom, tables, ram, 0, 32, 0), 0x4001);
  assert.equal(cellEntry(rom, tables, ram, 0, 64, 0), 0x4000);
  assert.equal(cellEntry(rom, tables, ram, 0, -32, 0), 0x4001);
  // Left still, as in Stage 2's truck: only what its camera can show, and nothing put by past it
  put16(rom, 0x318a, tables.scrolls + 0x110 - 0x318a);
  put16(ram, 0x800 + 8 * 2, 0x4009);
  assert.equal(cellEntry(rom, tables, ram, 0, 0, 0), 0x4000);
  assert.equal(cellEntry(rom, tables, ram, 0, 40, 0), 0x0780);
  assert.equal(cellEntry(rom, tables, ram, 0, -24, 0), 0x0780);
  put16(ram, SCROLL_AX_ADDR, -192);
  assert.equal(cellEntry(rom, tables, ram, 0, 40, 0), 0x4009);
  put16(ram, SCROLL_AX_ADDR, 0);
  // Swapped: the street moves to the chip's plane A
  ram[SWAPPED_ADDR] = 1;
  assert.equal(cellEntry(rom, tables, ram, 0, 64, 0), 0x4005);
  assert.equal(cellEntry(rom, tables, ram, 1, 0, 0), 0x4000);
});

test("inPlay guards title/menus, two-player play, and Stage 7 elevator", () => {
  const { rom, tables } = makeFakeRomAndTables();
  const ram = new Uint8Array(0x10000);
  put16(ram, TWO_PLAYER_ADDR, 0);
  put16(ram, P2_LIVES_ADDR, 0xffff);
  put16(ram, STAGE_ADDR, 0);
  put16(ram, SCENE_ADDR, 0);
  put16(ram, STRIDE_ADDR, 12);
  const reg = new Uint8Array(24);
  reg[12] = 0x81;
  reg[16] = 0x01;
  reg[11] = 0x00;
  reg[17] = 0x00;
  reg[18] = 0x05;
  const fake = { rom, ram, vdp: { reg } } as unknown as Genesis;

  assert.equal(inPlay(fake, tables), true);
  // Two-player flag set -> console size
  put16(ram, TWO_PLAYER_ADDR, 1);
  assert.equal(inPlay(fake, tables), false);
  put16(ram, TWO_PLAYER_ADDR, 0);
  // P2 active (non-negative lives) -> console size
  put16(ram, P2_LIVES_ADDR, 2);
  assert.equal(inPlay(fake, tables), false);
  put16(ram, P2_LIVES_ADDR, 0xffff);
  // Stage 7 elevator -> console size
  put16(ram, STAGE_ADDR, ELEVATOR_STAGE);
  assert.equal(inPlay(fake, tables), false);
  put16(ram, STAGE_ADDR, 0);
  // Wrong HUD window height (e.g. title/menu) -> console size
  reg[18] = 0x00;
  assert.equal(inPlay(fake, tables), false);
});

test("verified ROMs: wide view stays console on title and draws both margins in Stage 1", (t) => {
  const found = findGames().filter((g) => g.known.game.id === game.id && g.identity.support === "supported");
  if (found.length === 0) {
    t.skip("no verified Streets of Rage 2 ROM found");
    return;
  }

  for (const copy of found) {
    const rom = cartridgeImage(new Uint8Array(readFileSync(copy.path)));
    const version = versionRegister(game.region?.(rom));
    const tables = romTables(rom);
    assert.ok(tables, `${copy.identity.version}: romTables should match`);

    const g = new Genesis(rom, { sound: true, version, render: drawWide });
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

    run(180);
    assert.equal(wv.scene, "console", `${copy.identity.version}: intro stays console`);
    run(6, "Start");
    run(60);
    assert.equal(wv.scene, "console", `${copy.identity.version}: title stays console`);

    for (let k = 0; k < 12; k++) {
      if (g.vdp.reg[18] === 0x05 && ((g.ram[STRIDE_ADDR] << 8) | g.ram[STRIDE_ADDR + 1]) > 0) break;
      run(6, "Start");
      run(60);
    }
    // Wait past Stage 1 banner and walk right so both side margins hold real street scenery
    run(360);
    run(120, "Right");

    assert.equal(wv.scene, "level", `${copy.identity.version}: Stage 1 grows to wide view`);
    assert.equal(planeMismatches(g, tables, 0), 0, `${copy.identity.version}: Plane A zero mismatches`);
    assert.equal(planeMismatches(g, tables, 1), 0, `${copy.identity.version}: Plane B zero mismatches`);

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
