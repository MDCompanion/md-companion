// sprites.ts on invented work RAM and an invented ROM: a zero-filled array with the routine's
// first bytes where routineKnown looks for them, and drawings made up here. A drawing is: the
// number of sprites minus 1, an unused byte, then 6 bytes a sprite (dy, size, two attribute
// bytes, dx, and the mirrored dx used by the second kind of drawing).

import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_EXTRA, OBJECTS, OBJECT_BYTES, ObjectSprites, pieces, routineKnown } from "../sprites.ts";

const ROUTINE = [0x08, 0x2c, 0x00, 0x01, 0x00, 0x02, 0x67, 0x02, 0x4e, 0x75, 0x22, 0x6c, 0x00, 0x0c, 0x08, 0x2c, 0x00, 0x05, 0x00, 0x02];
const ROUTINE_AT = 0x044b60;

function makeRom(withRoutine = true): Uint8Array {
  const rom = new Uint8Array(0x50000);
  if (withRoutine) rom.set(ROUTINE, ROUTINE_AT);
  return rom;
}

interface Part {
  dy: number;
  size: number;
  a: number;
  b: number;
  dx: number;
  mirrorDx?: number;
}

/** Writes a drawing at `at` and returns `at`. */
function drawing(rom: Uint8Array, at: number, parts: Part[]): number {
  rom[at] = parts.length - 1;
  rom[at + 1] = 0;
  parts.forEach((p, k) => {
    const o = at + 2 + k * 6;
    rom.set([p.dy & 0xff, p.size, p.a, p.b, p.dx & 0xff, (p.mirrorDx ?? 0) & 0xff], o);
  });
  return at;
}

interface Obj {
  id?: number;
  flags?: number;
  front?: number;
  drawing: number;
  or?: number;
  tileHigh?: number;
  tileLow?: number;
  x: number;
  y: number;
}

function putObject(ram: Uint8Array, n: number, o: Obj): void {
  const at = OBJECTS + n * OBJECT_BYTES;
  ram.fill(0, at, at + OBJECT_BYTES);
  const id = o.id ?? 1;
  ram[at] = id >> 8;
  ram[at + 1] = id & 0xff;
  ram[at + 2] = o.flags ?? 0;
  ram[at + 5] = o.front ?? 0;
  ram[at + 0x0c] = (o.drawing >>> 24) & 0xff;
  ram[at + 0x0d] = (o.drawing >> 16) & 0xff;
  ram[at + 0x0e] = (o.drawing >> 8) & 0xff;
  ram[at + 0x0f] = o.drawing & 0xff;
  ram[at + 0x13] = o.or ?? 0;
  ram[at + 0x16] = o.tileHigh ?? 0;
  ram[at + 0x17] = o.tileLow ?? 0;
  ram[at + 0x2c] = (o.x >> 8) & 0xff;
  ram[at + 0x2d] = o.x & 0xff;
  ram[at + 0x2e] = (o.y >> 8) & 0xff;
  ram[at + 0x2f] = o.y & 0xff;
}

const setMap = (ram: Uint8Array, map: number) => {
  ram[0xec28] = map >> 8;
  ram[0xec29] = map & 0xff;
};

test("routineKnown is true with the routine's bytes in place and false without", () => {
  assert.equal(routineKnown(makeRom()), true);
  assert.equal(routineKnown(makeRom(false)), false);
  const moved = new Uint8Array(0x50000);
  moved.set(ROUTINE, ROUTINE_AT + 2);
  assert.equal(routineKnown(moved), false);
  assert.equal(routineKnown(new Uint8Array(0x1000)), false);
});

test("without the routine ObjectSprites gives nothing", () => {
  const rom = makeRom(false);
  const ram = new Uint8Array(0x10000);
  const d = drawing(rom, 0x1000, [
    { dy: 0, size: 0, a: 0, b: 0, dx: 0 },
    { dy: 0, size: 0, a: 0, b: 0, dx: 0x7f },
  ]);
  putObject(ram, 0, { drawing: d, x: 0x150, y: 0x100 });
  const extra = new ObjectSprites(rom);
  assert.equal(extra.known, false);
  extra.take(ram);
  extra.take(ram);
  assert.equal(extra.count, 0);
});

test("first-kind sprites add the drawing's offsets and attribute bytes to the object's, with the carry into the high byte", () => {
  const rom = makeRom();
  const ram = new Uint8Array(0x10000);
  const d = drawing(rom, 0x1000, [
    { dy: -8, size: 5, a: 0x02, b: 0x20, dx: -16 },
    { dy: 4, size: 0, a: 0x00, b: 0x05, dx: 8 },
  ]);
  putObject(ram, 3, { flags: 0x10, drawing: d, or: 0x40, tileHigh: 0x21, tileLow: 0xf0, x: 0x100, y: 0x100 });
  const out = pieces(ram, rom);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], { object: 3, y: 0xf8, x: 0xf0, size: 5, attr: 0xe410, kept: true, front: false });
  assert.deepEqual(out[1], { object: 3, y: 0x104, x: 0x108, size: 0, attr: 0xe1f5, kept: true, front: false });
  // Without the in-front flag the high byte has no $80.
  putObject(ram, 3, { flags: 0, drawing: d, or: 0x40, tileHigh: 0x21, tileLow: 0xf0, x: 0x100, y: 0x100 });
  assert.equal(pieces(ram, rom)[0].attr, 0x6410);
  assert.equal(pieces(ram, rom)[1].attr, 0x61f5);
});

test("second-kind sprites take bit 3 from the drawing and count the cells of the sprites before them", () => {
  const rom = makeRom();
  const ram = new Uint8Array(0x10000);
  const d = drawing(rom, 0x1000, [
    { dy: 0, size: 5, a: 0x08, b: 0x99, dx: 0x10, mirrorDx: -32 }, // 2 x 2 cells
    { dy: 0, size: 0x0f, a: 0x00, b: 0x99, dx: -8, mirrorDx: 8 }, // 4 x 4 cells
    { dy: 0, size: 0x06, a: 0xf7, b: 0x99, dx: 0, mirrorDx: 0 }, // 2 wide, 3 high
  ]);
  const base: Obj = { flags: 0x20, drawing: d, or: 0x20, tileHigh: 0x0d, tileLow: 0x40, x: 0x100, y: 0x100 };
  putObject(ram, 0, base);
  let out = pieces(ram, rom);
  assert.deepEqual(
    out.map((p) => p.attr),
    [0x2d40, 0x2544, 0x2554],
  );
  assert.deepEqual(
    out.map((p) => p.x),
    [0x110, 0xf8, 0x100],
  );
  // Mirrored: the horizontal-flip bit toggles and the sixth byte is the offset.
  putObject(ram, 0, { ...base, flags: 0xa0 });
  out = pieces(ram, rom);
  assert.deepEqual(
    out.map((p) => p.attr),
    [0x2540, 0x2d44, 0x2d54],
  );
  assert.deepEqual(
    out.map((p) => p.x),
    [0xe0, 0x108, 0x100],
  );
  // In front: $80 joins the high byte.
  putObject(ram, 0, { ...base, flags: 0x30 });
  assert.equal(pieces(ram, rom)[1].attr, 0xa544);
});

test("for every size byte a second-kind sprite moves the next one's tiles by width times height in cells", () => {
  const rom = makeRom();
  const ram = new Uint8Array(0x10000);
  for (let size = 0; size < 16; size++) {
    const d = drawing(rom, 0x1000, [
      { dy: 0, size, a: 0, b: 0, dx: 0 },
      { dy: 0, size: 0, a: 0, b: 0, dx: 0 },
    ]);
    putObject(ram, 0, { flags: 0x20, drawing: d, tileLow: 0x10, x: 0x100, y: 0x100 });
    const out = pieces(ram, rom);
    const cells = (((size >> 2) & 3) + 1) * ((size & 3) + 1);
    assert.equal(out[1].attr - out[0].attr, cells, `size ${size}`);
  }
});

test("an object above line $60 or at line $160 and below is left out whole", () => {
  const rom = makeRom();
  const ram = new Uint8Array(0x10000);
  const d = drawing(rom, 0x1000, [
    { dy: 0, size: 0, a: 0, b: 0, dx: 0 },
    { dy: 40, size: 0, a: 0, b: 0, dx: 0 },
  ]);
  for (const [y, kept] of [
    [0x5f, false],
    [0x60, true],
    [0x15f, true],
    [0x160, false],
    [-4, false],
  ] as const) {
    putObject(ram, 0, { drawing: d, x: 0x100, y });
    const out = pieces(ram, rom);
    assert.equal(out.length, 2);
    assert.deepEqual(
      out.map((p) => p.kept),
      [kept, kept],
      `object at ${y}`,
    );
  }
});

test("one sprite is left out when its x is below $41 or at $1C0 and beyond", () => {
  const rom = makeRom();
  const ram = new Uint8Array(0x10000);
  const d = drawing(rom, 0x1000, [
    { dy: 0, size: 0, a: 0, b: 0, dx: -1 },
    { dy: 0, size: 0, a: 0, b: 0, dx: 0 },
  ]);
  for (const [x, first, second] of [
    [0x41, false, true],
    [0x42, true, true],
    [0x1c0, true, false],
    [0x1c1, false, false],
    [0x30, false, false],
  ] as const) {
    putObject(ram, 0, { drawing: d, x, y: 0x100 });
    assert.deepEqual(
      pieces(ram, rom).map((p) => p.kept),
      [first, second],
      `object at x ${x}`,
    );
  }
});

test("hidden objects and empty records give no sprites", () => {
  const rom = makeRom();
  const ram = new Uint8Array(0x10000);
  const d = drawing(rom, 0x1000, [{ dy: 0, size: 0, a: 0, b: 0, dx: 0 }]);
  putObject(ram, 0, { flags: 0x02, drawing: d, x: 0x100, y: 0x100 });
  putObject(ram, 1, { id: 0, drawing: d, x: 0x100, y: 0x100 });
  assert.equal(pieces(ram, rom).length, 0);
  putObject(ram, 2, { drawing: d, x: 0x100, y: 0x100 });
  assert.deepEqual(
    pieces(ram, rom).map((p) => p.object),
    [2],
  );
});

// For ObjectSprites: a drawing whose first sprite is on screen and whose second lies beyond the right edge.
function straddling(rom: Uint8Array): number {
  return drawing(rom, 0x1000, [
    { dy: 0, size: 5, a: 0x01, b: 0x00, dx: 0 },
    { dy: 0, size: 0, a: 0x02, b: 0x00, dx: 0x7f },
  ]);
}

test("ObjectSprites gives the left-out sprites of objects the game has drawn, counted from the picture's corner", () => {
  const rom = makeRom();
  const ram = new Uint8Array(0x10000);
  const d = straddling(rom);
  putObject(ram, 0, { drawing: d, x: 0x150, y: 0x100 });
  const extra = new ObjectSprites(rom);
  extra.take(ram);
  assert.equal(extra.count, 1);
  assert.deepEqual(Array.from(extra.entries.subarray(0, 4)), [0x150 + 0x7f - 128, 0x100 - 128, 0, 0x0200]);
});

test("an object never kept gives nothing until it has been kept once", () => {
  const rom = makeRom();
  const ram = new Uint8Array(0x10000);
  const d = straddling(rom);
  putObject(ram, 0, { drawing: d, x: 0x150, y: 0x40 }); // above the picture: left out whole
  const extra = new ObjectSprites(rom);
  extra.take(ram);
  assert.equal(extra.count, 0);
  putObject(ram, 0, { drawing: d, x: 0x150, y: 0x100 });
  extra.take(ram);
  assert.equal(extra.count, 1);
  putObject(ram, 0, { drawing: d, x: 0x150, y: 0x40 });
  extra.take(ram);
  assert.equal(extra.count, 2);
  assert.equal(extra.entries[1], 0x40 - 128);
});

test("a new map index or a new first word forgets that an object was drawn", () => {
  const rom = makeRom();
  const ram = new Uint8Array(0x10000);
  const d = straddling(rom);
  setMap(ram, 5);
  putObject(ram, 0, { drawing: d, x: 0x150, y: 0x100 });
  putObject(ram, 1, { drawing: d, x: 0x150, y: 0x100 });
  const extra = new ObjectSprites(rom);
  extra.take(ram);
  putObject(ram, 0, { drawing: d, x: 0x150, y: 0x40 });
  putObject(ram, 1, { drawing: d, x: 0x150, y: 0x40 });
  extra.take(ram);
  assert.equal(extra.count, 4);
  setMap(ram, 6);
  extra.take(ram);
  assert.equal(extra.count, 0);
  // Drawn again on the new map, then one object's first word changes.
  putObject(ram, 0, { drawing: d, x: 0x150, y: 0x100 });
  putObject(ram, 1, { drawing: d, x: 0x150, y: 0x100 });
  extra.take(ram);
  putObject(ram, 0, { drawing: d, x: 0x150, y: 0x40 });
  putObject(ram, 1, { id: 2, drawing: d, x: 0x150, y: 0x40 });
  extra.take(ram);
  assert.equal(extra.count, 2);
  assert.deepEqual(Array.from(extra.entries.subarray(0, 8)), [
    0x150 - 128,
    0x40 - 128,
    5,
    0x0100,
    0x150 + 0x7f - 128,
    0x40 - 128,
    0,
    0x0200,
  ]);
  // The map index can also be given by the caller.
  extra.take(ram, 6);
  assert.equal(extra.count, 2);
  extra.take(ram, 7);
  assert.equal(extra.count, 0);
});

test("the front list comes first, then the lower on screen the earlier", () => {
  const rom = makeRom();
  const ram = new Uint8Array(0x10000);
  const d = straddling(rom);
  const ys = [0x100, 0x120, 0x110, 0x0f0];
  const front = [0, 0, 1, 1];
  ys.forEach((y, n) => {
    putObject(ram, n, { drawing: d, front: front[n], x: 0x150, y });
  });
  const extra = new ObjectSprites(rom);
  extra.take(ram);
  assert.equal(extra.count, 4);
  const order: number[] = [];
  for (let e = 0; e < extra.count; e++) order.push(extra.entries[e * 4 + 1] + 128);
  assert.deepEqual(order, [0x110, 0x0f0, 0x120, 0x100]);
});

test("ObjectSprites never gives more than MAX_EXTRA sprites", () => {
  const rom = makeRom();
  const ram = new Uint8Array(0x10000);
  const d = drawing(rom, 0x1000, [
    { dy: 0, size: 0, a: 0, b: 0, dx: 0 },
    { dy: 0, size: 0, a: 0, b: 0, dx: 0x7f },
    { dy: 8, size: 0, a: 0, b: 0, dx: 0x7f },
  ]);
  for (let n = 0; n < 64; n++) putObject(ram, n, { drawing: d, x: 0x150, y: 0x100 });
  const extra = new ObjectSprites(rom);
  extra.take(ram);
  assert.equal(extra.count, MAX_EXTRA);
  assert.ok(MAX_EXTRA < 128);
});
