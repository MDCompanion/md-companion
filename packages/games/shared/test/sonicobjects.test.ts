// Far objects (sonicobjects.ts): which are drawn, in which order, and why the others are left out.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { Genesis } from "../../../machine/src/genesis.ts";
import { drawFarObjects } from "../sonicobjects.ts";
import type { ObjectTable } from "../sonicobjects.ts";

const TABLE: ObjectTable = { base: 0xd000, count: 4, stride: 0x40, cameraX: 0xf700, cameraY: 0xf704, omit: [9] };

test("objects wholly outside the picture are drawn front-most first; one crossing in or on the omit list is left out, with why", () => {
  const ram = new Uint8Array(0x10000);
  const rom = new Uint8Array(0x1000);
  const vram = new Uint8Array(0x10000);
  // One frame at ROM $400: offset 2, then one 1x1 piece at (0, 0) with art word $10 (s1 pieces).
  rom.set([0x00, 0x02, 0x01, 0x00, 0x00, 0x00, 0x10, 0x00], 0x400);
  vram[0x10 << 5] = 0x11; // the piece's tile is loaded
  const object = (n: number, id: number, x: number, priority: number) => {
    const at = TABLE.base + n * TABLE.stride;
    ram[at] = id;
    ram[at + 1] = 0x04; // playfield coordinates, not drawn by the game
    ram.set([0, 0, 0x04, 0x00], at + 4); // mappings at $400
    ram[at + 8] = x >> 8;
    ram[at + 9] = x & 0xff;
    ram[at + 0x0d] = 10;
    ram[at + 0x18] = priority;
  };
  object(0, 1, 400, 3);
  object(1, 2, 500, 1);
  object(2, 3, 100, 0); // inside the picture
  object(3, 9, 600, 0); // omitted
  const dest = new Int16Array(16);
  const machine = { ram, rom, vdp: { vram } } as unknown as Genesis;
  const drawn = drawFarObjects(machine, TABLE, dest);
  assert.equal(drawn.count, 2);
  assert.deepEqual([...dest.slice(0, 8)], [500, 10, 0, 0x10, 400, 10, 0, 0x10], "priority 1 before priority 3");
  assert.deepEqual(
    drawn.left.map((l) => l.id),
    [3, 9],
  );
  assert.match(drawn.left[0].why, /crosses/);
  assert.match(drawn.left[1].why, /do not match/);
  // A destination for one sprite keeps the front-most.
  const one = new Int16Array(4);
  assert.equal(drawFarObjects(machine, TABLE, one).count, 1);
  assert.equal(one[0], 500);
});
