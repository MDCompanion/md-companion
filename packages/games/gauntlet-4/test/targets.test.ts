// Exit squares and keys stay put across the same walk the map test uses, and reading does not
// change work RAM.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { findGames } from "../../library.ts";
import { mazeByte } from "../maze.ts";
import { exits, keys } from "../targets.ts";
import { inMaze } from "../wideview.ts";
import { u16 as word, u32 as long } from "../../shared/bytes.ts";
import { drawWide } from "../../../wideview/render.ts";

const found = findGames().find((g) => g.known.game.id === "gauntlet-4");

const OPENING: [number, string][] = [[1500, ""]];
for (let k = 0; k < 6; k++) OPENING.push([5, "Start"], [195, ""]);
OPENING.push([5, "C"], [100, ""], [5, "Start"], [300, ""], [5, "Start"], [100, ""]);

/** The long at $0B50. One player on this walk; the other three stay zero. */
const PLAYER_PTR = 0x0b50;

/** Column and row the dispatch at ROM $67C2 reads for a pixel position. */
function under(ram: Uint8Array, x: number, y: number): number {
  const col = ((x + 7) & 0x1f0) >> 4;
  const row = ((y + 8) & 0x1f0) >> 4;
  return mazeByte(ram, col, row);
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

test("exits and keys are unchanged by the opening walk, and reading does not write", {
  skip: found ? false : "no Gauntlet IV ROM found",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const machine = new Genesis(rom, { render: drawWide });
  for (const [frames, button] of OPENING) {
    const mask = button ? buttonMask(button) : 0;
    for (let i = 0; i < frames; i++) {
      machine.setButtons(0, mask);
      machine.runFrame();
    }
  }
  assert.ok(inMaze(machine), "the opening reaches play");
  const before = Uint8Array.from(machine.ram);
  const exit0 = exits(machine.ram);
  const key0 = keys(machine.ram);
  assert.deepEqual(machine.ram, before, "reading wrote work RAM");
  console.log("exits", exit0.length, "keys", key0.length);

  const shots = [machine.snapshot()];
  for (const dir of ["Right", "Down", "Left"]) {
    const mask = buttonMask(dir);
    for (let i = 0; i < 240; i++) {
      machine.setButtons(0, mask);
      machine.runFrame();
    }
    shots.push(machine.snapshot());
  }
  const seen = new Map<number, number>();
  for (const shot of shots) {
    for (const dir of ["Right", "Down", "Left", "Up"]) {
      machine.restore(shot);
      const mask = buttonMask(dir);
      for (let i = 0; i < 240; i++) {
        machine.setButtons(0, mask);
        machine.runFrame();
        const ram = machine.ram;
        for (let p = 0; p < 4; p++) {
          const ptr = long(ram, PLAYER_PTR + p * 4);
          if ((ptr & 0xff0000) !== 0xff0000) continue;
          const off = ptr & 0xffff;
          const byte = under(ram, word(ram, off + 2), word(ram, off + 4));
          seen.set(byte, (seen.get(byte) ?? 0) + 1);
        }
      }
      assert.ok(same(exits(machine.ram), exit0), dir);
      assert.ok(same(keys(machine.ram), key0), dir);
    }
  }
  const after = Uint8Array.from(machine.ram);
  exits(machine.ram);
  keys(machine.ram);
  assert.deepEqual(machine.ram, after, "reading wrote work RAM");
  console.log("under", [...seen.entries()].map(([b, n]) => b.toString(16) + "x" + n).join(" "));
  assert.equal(exit0.length, 3);
  assert.equal(key0.length, 2);
  assert.deepEqual(exit0, [
    { col: 31, row: 1 },
    { col: 1, row: 31 },
    { col: 31, row: 31 },
  ]);
  assert.deepEqual(key0, [
    { x: 496, y: 352 },
    { x: 48, y: 496 },
  ]);
  assert.ok((seen.get(0) ?? 0) > 0, "the walk never stood on an empty square");
  assert.ok((seen.get(4) ?? 0) > 0, "the walk never stood on byte 4");
});
