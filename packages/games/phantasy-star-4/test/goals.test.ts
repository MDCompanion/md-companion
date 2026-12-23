// The Goals line: finding Talk's table by the routine's bytes and choosing the entry from the story flags.

import { test } from "node:test";
import assert from "node:assert/strict";
import { GOALS, goalReader, STORY_FLAGS, talkEntry, talkTable } from "../goals.ts";
import { MAP_INDEX } from "../map.ts";
import { loadRom } from "../tools/sweep.ts";

/** A small ROM: the routine's bytes pointing at a table of (flag, entry) rows, ended by $FFFF. */
function smallRom(rows: number[][]): Uint8Array {
  const rom = new Uint8Array(0x100);
  rom.set([0x41, 0xf9, 0x00, 0x00, 0x00, 0x80, 0x0c, 0x50, 0xff, 0xff, 0x67, 0x18, 0x10, 0x10, 0x4e, 0xb9], 0x20);
  rom.set([...rows.flat(), 0xff, 0xff], 0x80);
  return rom;
}

function ramWith(flags: number[], map = 0): Uint8Array {
  const ram = new Uint8Array(0x10000);
  for (const n of flags) ram[STORY_FLAGS + (n >> 3)] |= 0x80 >> (n & 7);
  ram[MAP_INDEX] = map >> 8;
  ram[MAP_INDEX + 1] = map & 0xff;
  return ram;
}

test("Talk's entry: the first set flag in table order wins, none gives 0, and the Anger Tower rule", () => {
  const rom = smallRom([
    [0xdf, 49],
    [0x0a, 3],
    [0x08, 1],
  ]);
  const table = talkTable(rom);
  assert.equal(table, 0x80);
  assert.equal(talkEntry(ramWith([]), rom, table), 0);
  assert.equal(talkEntry(ramWith([0x08]), rom, table), 1);
  assert.equal(talkEntry(ramWith([0x08, 0x0a]), rom, table), 3);
  assert.equal(talkEntry(ramWith([0x08, 0x0a, 0xdf]), rom, table), 49);
  assert.equal(talkEntry(ramWith([0x08], 0xfe), rom, table), 50, "Anger Tower floor before its end flag");
  assert.equal(talkEntry(ramWith([0x08, 0xe7], 0xfe), rom, table), 1, "Anger Tower floor after its end flag");
  assert.equal(talkTable(new Uint8Array(0x100)), -1, "no routine, no table");
  assert.equal(goalReader(new Uint8Array(0x100)), null);
  assert.equal(GOALS.length, 51, "one line for each entry 0 to 50");
});

const rom = loadRom();
test("a ROM in the library: the table is found where it was read, and its entries all have lines", {
  skip: rom ? false : "no ROM: local/config.json or the ROM it names is absent",
}, () => {
  const table = talkTable(rom!);
  assert.equal(table, 0x5df52);
  for (let at = table; rom![at] !== 0xff; at += 2) assert.ok(GOALS[rom![at + 1]], `entry ${rom![at + 1]} has a line`);
  assert.equal(goalReader(rom!)!(ramWith([])), GOALS[0]);
});
