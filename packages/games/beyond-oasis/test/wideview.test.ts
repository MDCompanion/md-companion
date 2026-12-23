// Beyond Oasis's wide view: the map reader, the guards and the "never fails" copy of the sprite
// loops' tests on made-up memory and a made-up ROM; and (with a local game file, skipped without
// it) from power-on by buttons (opening.ts: the title's button code, then the area list) on the first
// beach and in a room of enemies: the picture grows, its middle is the console's, work RAM stays
// equal to a plain machine's, ground drawn in the margins is what the game's own plane holds once
// the view scrolls over it, and the second machine's sprite list is the game's list plus the
// pieces the game dropped; and the game's bars sit at the edges of the bigger picture, pixel for
// pixel what the console draws at their own place, and are gone from the middle.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { localPath } from "../../shared/localdata.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import { BUILDS } from "../builds.ts";
import { game } from "../module.ts";
import { machineFor } from "../tools/positions.ts";
import {
  ALI,
  BAR_MIRROR,
  BAR_TABLE,
  BUILD_AT,
  CULL_SITES,
  HOLD,
  ICON,
  MAP_FLAGS,
  MAP_STATE,
  MODE,
  barPieces,
  buildAllRom,
  cellEntry,
  dropped,
  inPlay,
  roomSize,
  stateSane,
  wideView,
} from "../wideview.ts";
import { wideRenderer } from "../../../wideview/render.ts";
import { romOf, stamp } from "./builds.ts";

function put16(mem: Uint8Array, at: number, value: number): void {
  mem[at & 0xffff] = (value >> 8) & 0xff;
  mem[(at + 1) & 0xffff] = value & 0xff;
}

function word(mem: Uint8Array, at: number): number {
  return (mem[at & 0xffff] << 8) | mem[(at + 1) & 0xffff];
}

/** Work RAM with plane A's map state as the game sets it for a room of 64 by 96 cells whose table is at $FF3FAC. */
function room(): Uint8Array {
  const ram = new Uint8Array(0x10000);
  const at = MAP_STATE[0];
  put16(ram, at + 0x16, 0x00ff);
  put16(ram, at + 0x18, 0x3fac);
  put16(ram, at + 0x20, 64);
  put16(ram, at + 0x22, 96);
  put16(ram, at + 0x24, 7);
  ram[at + 0x27] = 1;
  return ram;
}

/** A ROM taken for the US build, with `sites` screen-range tests in the sprite loops' range. */
function madeUpRom(sites: number): Uint8Array {
  const rom = stamp(new Uint8Array(0x200000));
  for (let n = 0; n < sites; n++) rom.set([0x0c, 0x46, 0x01, n & 1 ? 0x60 : 0x00, 0x62, 0x00], 0xa800 + n * 16);
  return rom;
}

test("the module offers the wide view", () => {
  assert.equal(typeof game.wideView, "function");
});

test("the map reader: one word per cell, rows by the state's shift, nothing outside the room", () => {
  const ram = room();
  assert.deepEqual(roomSize(ram), [64, 96]);
  assert.equal(stateSane(ram, 0), true);
  assert.equal(stateSane(ram, 1), false, "plane B's state is not live");
  put16(ram, 0x3fac + (5 << 7) + 9 * 2, 0x8123);
  assert.equal(cellEntry(ram, 0, 9, 5), 0x8123);
  assert.equal(cellEntry(ram, 0, 10, 5), 0);
  assert.equal(cellEntry(ram, 0, -1, 5), -1, "left of the room");
  assert.equal(cellEntry(ram, 0, 64, 5), -1, "right of the room");
  assert.equal(cellEntry(ram, 0, 9, 96), -1, "below the room");
  put16(ram, MAP_STATE[0] + 0x16, 0x0012);
  assert.equal(stateSane(ram, 0), false, "a table outside work RAM");
});

test("the guard: play or the pause menu over the room, the field's planes, map states not swapped", () => {
  const m = new Genesis(new Uint8Array(0x400));
  m.ram.set(room());
  m.vdp.reg[12] = 0x81;
  m.vdp.reg[16] = 0x01;
  put16(m.ram, MODE, 0x000c);
  assert.equal(inPlay(m), false, "no Ali and no pause menu: a scene");
  put16(m.ram, ALI, 2);
  assert.equal(inPlay(m), true);
  put16(m.ram, ALI, 0);
  m.ram[HOLD] = 0xff;
  assert.equal(inPlay(m), true, "the pause menu takes Ali out of the list");
  put16(m.ram, MODE, 0x0004);
  assert.equal(inPlay(m), false, "the title's mode");
  put16(m.ram, MODE, 0x0008);
  m.ram[MAP_FLAGS] = 0x80;
  assert.equal(inPlay(m), false, "the two map states swapped");
  m.ram[MAP_FLAGS] = 0x20;
  m.vdp.reg[16] = 0x11;
  assert.equal(inPlay(m), false, "another plane size");
});

test("the sprite loops' tests: what they drop, and a copy in which none can fail (this build only)", () => {
  assert.equal(dropped(128, 128), false);
  assert.equal(dropped(96, 96), false, "32 pixels left of and above the picture is still drawn");
  assert.equal(dropped(95, 128), true);
  assert.equal(dropped(448, 128), false);
  assert.equal(dropped(449, 128), true);
  assert.equal(dropped(128, 353), true);
  assert.equal(dropped(128, 368, BUILDS[1]), false, "16 lines lower where 240 are drawn");
  assert.equal(dropped(128, 369, BUILDS[1]), true);
  assert.equal(dropped(-40, 128), true, "a place left of the chip's own range");
  const rom = madeUpRom(CULL_SITES);
  const all = buildAllRom(rom)!;
  assert.ok(all, "the build is recognised");
  assert.equal(word(all, 0xa802), 0xffff);
  assert.equal(word(rom, 0xa802), 0x0100, "the game's own ROM is left as it is");
  assert.equal(buildAllRom(madeUpRom(CULL_SITES - 1)), null, "another count of tests: another build");
  const other = madeUpRom(CULL_SITES);
  other[BUILD_AT] = 0x4e;
  assert.equal(buildAllRom(other), null, "another routine at the address");
  // A build that is not recognised keeps the console's own picture.
  const m = new Genesis(other);
  const rules = wideView(m);
  rules.viewWidth = 480;
  assert.equal(rules.supported, false);
});

test("the bars: found by the ROM's own table wherever they are in the sprite table, and moved to the edge of their half", () => {
  // A made-up table of nine pieces (down, size, attribute, across), and a made-up sprite table.
  const rom = new Uint8Array(0x10000);
  const table = [
    [0x88, 0x09, 0x8781, 0x68],
    [0x98, 0x03, 0x8787, 0x70],
    [0xb8, 0x02, 0x878b, 0x70],
    [0xd0, 0x09, 0x878e, 0x68],
    [0xe0, 0x03, 0x8794, 0x70],
    [0x100, 0x02, 0x8798, 0x70],
    [0x88, 0x09, 0x879b, 0x68],
    [0x98, 0x03, 0x87a1, 0x70],
    [0xb8, 0x02, 0x87a5, 0x70],
  ];
  for (const [i, [y, size, attr, x]] of table.entries())
    rom.set([y >> 8, y & 255, size, 0, attr >> 8, attr & 255, x >> 8, x & 255], BAR_TABLE + i * 8);
  const SAT = 0xb800;
  const sprites = (first: number, side: number, enemy: boolean, icon: boolean) => {
    const vram = new Uint8Array(0x10000);
    let n = first;
    const add = (y: number, size: number, attr: number, x: number) => {
      vram.set([y >> 8, y & 255, size, n + 1, attr >> 8, attr & 255, (x >> 8) & 255, x & 255], SAT + n * 8);
      n++;
    };
    for (let i = 0; i < first; i++) vram.set([0, 0xc5, 0x0d, i + 1, 0x84, 0xe4, 1, 0x38], SAT + i * 8);
    for (let i = 0; i < 6; i++) add(table[i][0], table[i][1], table[i][2], table[i][3] + side);
    if (enemy) for (let i = 6; i < 9; i++) add(table[i][0], table[i][1], table[i][2], table[i][3] + BAR_MIRROR - side);
    if (icon) add(ICON.y, ICON.size, ICON.attr, side + ICON.x);
    return vram;
  };
  const out = new Int16Array(80 * 4);
  // At rest on the left (side word 32): Ali's six go 80 left and 23 up, each keeping its size and attribute.
  assert.deepEqual(barPieces(rom, sprites(0, 32, false, false), SAT, 80, 23, out), { first: 0, count: 6 });
  assert.deepEqual(Array.from(out.slice(0, 8)), [
    0x68 + 32 - 128 - 80,
    0x88 - 128 - 23,
    0x09,
    0x8781 - 0x10000,
    0x70 + 32 - 128 - 80,
    0x98 - 128 - 23,
    0x03,
    0x8787 - 0x10000,
  ]);
  // On the right (312): to the right; an enemy's three to the other edge; the weapon's picture with Ali's.
  assert.deepEqual(barPieces(rom, sprites(0, 312, true, true), SAT, 80, 23, out), { first: 0, count: 10 });
  assert.equal(out[0], 0x68 + 312 - 128 + 80);
  assert.equal(out[6 * 4], 0x68 + BAR_MIRROR - 312 - 128 - 80);
  assert.deepEqual(Array.from(out.slice(9 * 4, 10 * 4)), [312 + ICON.x - 128 + 80, ICON.y - 128 - 23, ICON.size, ICON.attr - 0x10000]);
  // Under the pause menu the menu's own pieces come first: found where they are.
  assert.deepEqual(barPieces(rom, sprites(9, 32, false, true), SAT, 80, 23, out), { first: 9, count: 7 });
  assert.equal(out[9 * 4], 0x68 + 32 - 128 - 80);
  // Leaving by the left edge (side word under 32) they are still the left half's.
  barPieces(rom, sprites(0, 10, false, false), SAT, 80, 23, out);
  assert.equal(out[0], 0x68 + 10 - 128 - 80);
  // Not the bars: one piece with another attribute, a side word out of range, or an empty table.
  const odd = sprites(0, 32, false, false);
  odd[SAT + 3 * 8 + 5] ^= 1;
  assert.equal(barPieces(rom, odd, SAT, 80, 23, out).count, 0);
  assert.equal(barPieces(rom, sprites(0, 400, false, false), SAT, 80, 23, out).count, 0);
  assert.equal(barPieces(rom, new Uint8Array(0x10000), SAT, 80, 23, out).count, 0);
});

// At Zoom 6x on a 1920 x 1080 screen the margins (15 game pixels) are too narrow to take the bars
// outwards, and the screen shows only 180 of the 224 lines: the bars stay at their own places
// across, but are kept inside what is shown, so Ali's heart and an enemy's crest stay whole.
const us = romOf(BUILDS[0]);
const fightState = localPath("states/beyond-oasis/fight.state");
test("at a zoom that cuts the picture the bars stay whole inside what is shown", { skip: !us || !existsSync(fightState) }, () => {
  const rom = us!;
  const state = decodeState(new Uint8Array(readFileSync(fightState))) as MachineState;
  const plain = machineFor(rom);
  const wide = machineFor(rom);
  plain.restore(state);
  wide.restore(state);
  const rules = wideView(wide);
  const r = wideRenderer(wide)!;
  const p = wideRenderer(plain)!;
  const aspect = 32 / 35;
  rules.viewWidth = Math.floor(1920 / (6 * aspect) + 1e-6);
  rules.viewHeight = 224;
  r.seenWidth = 1920 / (6 * aspect);
  r.seenHeight = 1080 / 6;
  rules.panelsAtEdges = true;
  let checked = 0;
  for (let f = 0; f < 120; f++) {
    rules.beforeFrame();
    plain.runFrame();
    wide.runFrame();
    if (!r.mapDrawn || rules.barCount < 9 || f % 10) continue;
    const cutY = Math.ceil((r.outHeight - r.seenHeight) / 2);
    const cutX = Math.max(0, Math.ceil((r.outWidth - r.seenWidth) / 2));
    // Each piece: its pixels as the console drew them at its own place, found again whole within
    // the shown lines, the same distance down for all of a side's pieces.
    for (const [from, to] of [
      [0, 6],
      [6, 9],
    ]) {
      let down = -1;
      for (let n = rules.barFirst + from; n < rules.barFirst + to; n++) {
        const [x, y, size, attr] = rules.spriteEntry.subarray(n * 4, n * 4 + 4);
        const w = (((size >> 2) & 3) + 1) * 8;
        const h = ((size & 3) + 1) * 8;
        // Too narrow to go outwards: the piece is not moved across, and the picture has no lines above the console's.
        assert.equal(r.top, 0);
        const ownX = x;
        const ownY = y;
        const fits = (d: number) => {
          let shown = 0;
          for (let row = 0; row < h; row++)
            for (let col = 0; col < w; col++) {
              const cx = ownX + col;
              const cy = ownY + row;
              if (cx < 0 || cx >= 320 || cy < 0 || cy >= 224) continue;
              const at = ((((attr & 0x7ff) + (col >> 3) * (h >> 3) + (row >> 3)) & 0x7ff) << 5) + ((row & 7) << 2) + ((col & 7) >> 1);
              if (((wide.vdp.vram[at] >> (col & 1 ? 0 : 4)) & 15) === 0) continue; // a clear pixel of the piece
              shown++;
              if (r.pixels[(cy + d) * r.outWidth + r.left + cx] !== p.pixels[cy * 320 + cx]) return false;
            }
          return shown > 0;
        };
        if (down < 0) for (let d = 0; d <= 2 * cutY && down < 0; d++) if (fits(d)) down = d;
        assert.ok(down >= 0 && fits(down), `piece ${n - rules.barFirst} found whole`);
        assert.ok(
          ownY + r.top + down >= cutY && ownY + r.top + down + h <= r.outHeight - cutY,
          `piece ${n - rules.barFirst} inside the shown lines`,
        );
        assert.ok(ownX + r.left >= cutX && ownX + r.left + w <= r.outWidth - cutX, `piece ${n - rules.barFirst} inside the shown columns`);
      }
    }
    checked++;
  }
  assert.ok(checked > 3, `checked ${checked} frames`);
  assert.deepEqual(wide.ram, plain.ram);
});
