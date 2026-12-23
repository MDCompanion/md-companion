// Bart vs. the Space Mutants' wide view: the street reader follows the table layout on
// invented tables (layout word per column pair, 44-byte columns, the tile base added, nothing past
// the rows or the level's end); the guard wants the tables in the ROM and the screen as the
// streamer leaves it; and (with the player's ROM, skipped without it) buttons from power-on keep
// the console's picture until level 1, then the picture grows sideways, its middle is the
// console's pixel for pixel and work RAM stays equal to a plain machine's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import {
  CAMERA_LAST,
  COLUMNS_POINTER,
  LAYOUT_POINTER,
  TALL_COLUMNS,
  TILE_BASE,
  levelColumns,
  streetEntry,
  streetRows,
  streetTables,
} from "../wideview.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";

function put16(mem: Uint8Array, at: number, value: number): void {
  mem[at] = (value >> 8) & 0xff;
  mem[at + 1] = value & 0xff;
}

function put32(mem: Uint8Array, at: number, value: number): void {
  put16(mem, at, value >>> 16);
  put16(mem, at + 2, value & 0xffff);
}

/** A ROM with a layout at $1000 and columns at $2000, and work RAM pointing at them (level 640 pixels wide). */
function tables(): { rom: Uint8Array; ram: Uint8Array } {
  const rom = new Uint8Array(0x4000);
  const ram = new Uint8Array(0x10000);
  put32(ram, LAYOUT_POINTER, 0x1000);
  put32(ram, COLUMNS_POINTER, 0x2000);
  put16(ram, TILE_BASE, 0x398 << 5);
  put16(ram, CAMERA_LAST, 640 - 321);
  return { rom, ram };
}

test("the module offers a wide view", () => {
  assert.equal(typeof game.wideView, "function");
});

test("the street reader: a layout word per column pair, 44-byte columns, the tile base added", () => {
  const { rom, ram } = tables();
  put16(rom, 0x1000 + 3 * 2, 2 * 0x58); // columns 6 and 7 use the third pair of the column table
  put16(rom, 0x2000 + 2 * 0x58 + 0x2c + 5 * 2, 0x2005); // second column of that pair, row 5
  assert.equal(streetEntry(rom, ram, 7, 5), 0x239d);
  assert.equal(streetEntry(rom, ram, 6, 5), 0x398, "the first column of the pair: word 0 plus the base");
  assert.equal(levelColumns(ram), 80);
  assert.equal(streetRows(ram), 21);
  assert.equal(streetEntry(rom, ram, 7, 21), 0, "below the street");
  put16(ram, TALL_COLUMNS, 1);
  assert.equal(streetRows(ram), 22);
  assert.equal(streetEntry(rom, ram, -1, 0), 0);
  assert.equal(streetEntry(rom, ram, 80, 0), 0, "past the level's end");
});

test("the guard: tables in the ROM, per-row scroll, a 64 x 32 plane, no vertical scroll", () => {
  const { rom } = tables();
  const machine = new Genesis(rom, { render: drawWide });
  const { ram } = tables();
  machine.ram.set(ram);
  const reg = machine.vdp.reg;
  reg[11] = 2;
  reg[12] = 0x81;
  reg[16] = 0x01;
  assert.equal(streetTables(machine), true);
  reg[16] = 0x11;
  assert.equal(streetTables(machine), false, "another plane size");
  reg[16] = 0x01;
  reg[11] = 3;
  assert.equal(streetTables(machine), false, "scroll per line");
  reg[11] = 2;
  machine.vdp.vsram[0] = 8;
  assert.equal(streetTables(machine), false, "vertical scroll");
  machine.vdp.vsram[0] = 0;
  put32(machine.ram, COLUMNS_POINTER, 0x80000);
  assert.equal(streetTables(machine), false, "a pointer past the ROM");
  put32(machine.ram, COLUMNS_POINTER, 0);
  assert.equal(streetTables(machine), false, "no level");
});

const found = findGames().find((g) => g.known.game.id === "bart-vs-the-space-mutants");

/** From power-on: Start at the frame the wiki gives; level 1 plays by 2,300; then walk right, spraying now and then. */
function buttonsAt(frame: number): number {
  if ([600, 810, 1020, 1430, 1740, 2050].some((s) => frame >= s && frame < s + 5)) return buttonMask("Start");
  if (frame < 2400) return 0;
  return buttonMask(frame % 64 < 6 ? ["Right", "B"] : ["Right"]);
}

test("buttons from power-on: the console's picture until level 1, then wider with the console's middle and the same work RAM", {
  skip: found ? false : "no Bart vs. the Space Mutants ROM found",
}, () => {
  const rom = cartridgeImage(new Uint8Array(readFileSync(found!.path)));
  const plain = new Genesis(rom, { render: drawWide });
  const wide = new Genesis(rom, { render: drawWide });
  const rules = game.wideView!(wide);
  rules.viewWidth = 424;
  rules.viewHeight = 224;
  let grown = 0;
  let checked = 0;
  let scrolled = false;
  for (let f = 0; f < 2750; f++) {
    rules.beforeFrame();
    const mask = buttonsAt(f);
    plain.setButtons(0, mask);
    wide.setButtons(0, mask);
    plain.runFrame();
    wide.runFrame();
    const r = wideRenderer(wide)!;
    const p = wideRenderer(plain)!;
    if (f % 100 === 0)
      assert.ok(
        plain.ram.every((v, a) => v === wide.ram[a]),
        `work RAM differs at frame ${f}`,
      );
    if (f < 2000) assert.equal(r.left + r.right + r.top + r.bottom, 0, `grew at frame ${f}`);
    if (r.outWidth > 320) {
      grown++;
      assert.equal(r.outWidth, 424);
      assert.equal(r.outHeight, 224);
      if (f % 10 === 0 && r.mapDrawn) {
        checked++;
        if (((wide.ram[0x1ca] << 8) | wide.ram[0x1cb]) > 64) scrolled = true;
        for (let y = 0; y < 224; y += 4) {
          for (let x = 0; x < 320; x++) {
            assert.equal(r.pixels[y * r.outWidth + r.left + x], p.pixels[y * 320 + x], `middle differs at frame ${f}, ${x},${y}`);
          }
        }
      }
    }
  }
  assert.ok(grown > 500, `the wide view was on for ${grown} frames`);
  assert.ok(checked > 40, `${checked} frames compared`);
  assert.ok(scrolled, "compared after the street scrolled");
  assert.ok(wideRenderer(wide)!.mapDrawn, "the margins come from the street at the end");
});
