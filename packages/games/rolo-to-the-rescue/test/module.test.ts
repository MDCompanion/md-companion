// Rolo to the Rescue: the Tweaks keep the ROM's sum of longs and fit a ROM in the library (found by
// library.ts; skipped without it), and the layout reader follows the measured ring on an invented
// level, and the far layer is read from plane B as the chip holds it.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { patchFits, patchValid, patchesOverlap } from "../../../machine/src/patch.ts";
import { roloToTheRescue } from "../../catalogue/games.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { HOUSE_RULES } from "../houserules.ts";
import { BLOCKS, LAYOUT, LOADED_LEFT, LOADED_RIGHT, emptyEntry, farEntry, layoutEntry, plainRow, planeBEntry } from "../wideview.ts";

const found = findGames().find((g) => g.known.game.id === "rolo-to-the-rescue");

function word(mem: Uint8Array, at: number, value: number): void {
  mem[at] = (value >> 8) & 0xff;
  mem[at + 1] = value & 0xff;
}

/** The game's check: longs from 0 to $7FFAF, leaving out $18C. */
function longSum(rom: Uint8Array): number {
  let sum = 0;
  for (let at = 0; at < 0x7ffb0; at += 4)
    if (at !== 0x18c) sum = (sum + ((rom[at] << 24) | (rom[at + 1] << 16) | (rom[at + 2] << 8) | rom[at + 3])) >>> 0;
  return sum;
}

test("the module is the catalogue line with three Tweaks and a wide view", () => {
  assert.equal(game.id, roloToTheRescue.id);
  assert.equal(game.title, roloToTheRescue.title);
  assert.deepEqual(
    HOUSE_RULES.map((r) => r.id),
    ["lives", "invincible", "start-lives"],
  );
  assert.equal(typeof game.wideView, "function");
  for (const r of HOUSE_RULES) assert.ok(patchValid(r.patch, 0x80000), r.id);
  for (const a of HOUSE_RULES) for (const b of HOUSE_RULES) if (a !== b) assert.equal(patchesOverlap(a.patch, b.patch), false);
});

test("each Tweak fits a ROM in the library and keeps the sum the game checks", { skip: !found && "no ROM" }, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const before = longSum(rom);
  assert.equal(before, 0x32ea75c6);
  const all = rom.slice();
  for (const r of HOUSE_RULES) {
    assert.ok(patchFits(rom, r.patch), r.id);
    const one = rom.slice();
    for (const e of r.patch.edits) {
      one.set(e.put, e.at);
      all.set(e.put, e.at);
    }
    assert.equal(longSum(one), before, r.id);
  }
  assert.equal(longSum(all), before, "all on together");
});

test("the layout reader: 9-bit block numbers, the 64-column ring, and cells outside what is loaded", () => {
  const ram = new Uint8Array(0x10000);
  for (let i = 0; i < 4; i++) word(ram, BLOCKS + 0x112 * 8 + i * 2, 0x75 + i);
  // Block (bx 70, by 3): ring column 70 & 63 = 6. Upper bits of the layout word are not drawing.
  word(ram, LAYOUT + (3 * 64 + 6) * 2, 0x4e00 | 0x112);
  const camera = 60 * 16;
  assert.equal(layoutEntry(ram, 140, 6, camera), 0x75);
  assert.equal(layoutEntry(ram, 141, 6, camera), 0x76);
  assert.equal(layoutEntry(ram, 140, 7, camera), 0x77);
  assert.equal(layoutEntry(ram, 141, 7, camera), 0x78);
  // The same ring slot is block 6 too, but that column is not loaded round this camera.
  assert.ok(6 < 60 - LOADED_LEFT);
  assert.equal(layoutEntry(ram, 12, 6, camera), 0);
  assert.equal(layoutEntry(ram, (60 + LOADED_RIGHT + 1) * 2, 6, camera), 0);
  assert.equal(layoutEntry(ram, -1, 6, camera), 0);
  assert.equal(layoutEntry(ram, 140, -1, camera), 0);
  assert.equal(layoutEntry(ram, 140, 256, camera), 0);
});

test("the far layer: plane B wrapped left and right, plain edge rows repeated up and down, nothing else", () => {
  const vram = new Uint8Array(0x10000);
  const base = 0xe000;
  // Row 0 one plain tile (sky), row 27 one tile with flips (earth), row 5 varied.
  for (let c = 0; c < 64; c++) {
    word(vram, base + (0 * 64 + c) * 2, 0x200d);
    word(vram, base + (27 * 64 + c) * 2, c & 1 ? 0x31c4 : 0x21c4);
    word(vram, base + (5 * 64 + c) * 2, 0x2100 + c);
  }
  assert.equal(plainRow(vram, base, 0), true);
  assert.equal(plainRow(vram, base, 27), true);
  assert.equal(plainRow(vram, base, 5), false);
  // Left and right: the 64-column ring.
  assert.equal(planeBEntry(vram, base, 70, 5), 0x2106);
  assert.equal(farEntry(vram, base, -1, 5, 0, 27, true, true), 0x213f);
  assert.equal(farEntry(vram, base, 64 + 3, 5, 0, 27, true, true), 0x2103);
  // Above the top row and below the bottom one: the edge row only when plain.
  assert.equal(farEntry(vram, base, 9, -4, 0, 27, true, true), 0x200d);
  assert.equal(farEntry(vram, base, 9, -4, 0, 27, false, true), 0);
  assert.equal(farEntry(vram, base, 8, 40, 0, 27, true, true), 0x21c4);
  assert.equal(farEntry(vram, base, 8, 40, 0, 27, true, false), 0);
  // With the console's top row at plane row 5 (varied), nothing is drawn above it.
  assert.equal(farEntry(vram, base, 8, 4, 5, 32, plainRow(vram, base, 5), true), 0);
});

test("a level cell the view does not draw is a clear tile, never tile 0 (solid in this game)", () => {
  const ram = new Uint8Array(0x10000);
  const vram = new Uint8Array(0x10000);
  vram.fill(0x77, 0, 32); // tile 0 solid, as the game has it
  word(ram, BLOCKS, 0x594); // block 0's first entry
  assert.equal(emptyEntry(ram, vram), 0x594);
  vram.fill(0x11, 0x594 << 5, (0x594 << 5) + 32); // not clear: the first clear tile instead
  assert.equal(emptyEntry(ram, vram), 1);
  assert.equal(layoutEntry(ram, -1, 6, 0, 0x594), 0x594);
});
