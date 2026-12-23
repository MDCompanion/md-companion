import { test } from "node:test";
import assert from "node:assert/strict";
import { Genesis } from "../src/index.ts";
import type { MachineState } from "../src/index.ts";

// Tests for the two sprite bits of the video chip's status word: bit 6 (too many sprites on a
// line) and bit 5 (two sprites with a solid pixel at the same place). All data here is invented.

const OVERFLOW = 0x40;
const COLLISION = 0x20;
const TABLE = 0xf800;

/** A 64 KB cartridge whose program is an endless loop: the tests drive the chip through the bus. */
function cart(): Uint8Array {
  const rom = new Uint8Array(0x10000);
  const w16 = (a: number, v: number) => {
    rom[a] = (v >> 8) & 0xff;
    rom[a + 1] = v & 0xff;
  };
  w16(0, 0xffff);
  w16(2, 0xff00);
  w16(4, 0x0000);
  w16(6, 0x0200);
  w16(0x1f0, 0x60fe);
  for (let v = 2; v < 64; v++) {
    w16(v * 4, 0x0000);
    w16(v * 4 + 2, 0x01f0);
  }
  w16(0x200, 0x60fe);
  return rom;
}

type Sprite = { x: number; y: number; size?: number; tile?: number };

/** Helpers for writing the chip's registers and memories through the bus. */
function tools(m: Genesis) {
  const ctl = (w: number) => m.write16(0xc00004, w);
  const data = (w: number) => m.write16(0xc00000, w);
  const vramAt = (addr: number) => {
    ctl(0x4000 | (addr & 0x3fff));
    ctl(addr >> 14);
  };
  /** Writes a sprite list at the table's place, each linked to the next, the last ending the list. */
  const sprites = (list: Sprite[]) => {
    vramAt(TABLE);
    list.forEach((s, i) => {
      const link = i + 1 < list.length ? i + 1 : 0;
      data(128 + s.y);
      data(((s.size ?? 0) << 8) | link);
      data(s.tile ?? 1);
      data(128 + s.x);
    });
  };
  return { ctl, data, vramAt, sprites };
}

/**
 * A machine with mode 5 set up: sprite table at $F800, scroll table at $FC00 (all zero, so no
 * scroll), whole-screen scrolling, step 2. Tiles 1 to 16 are solid (colour 1); tile 17 has its
 * left four pixels transparent and its right four solid; tile 18 is solid only in its top row.
 */
function machine(options: { h40?: boolean; display?: boolean } = {}) {
  const h40 = options.h40 ?? true;
  const display = options.display ?? true;
  const m = new Genesis(cart());
  const t = tools(m);
  for (const w of [0x8004, display ? 0x8144 : 0x8104, h40 ? 0x8c81 : 0x8c00, 0x8f02, 0x8230, 0x8407, 0x857c, 0x8d3f, 0x8b00]) t.ctl(w);
  t.vramAt(32);
  for (let tile = 1; tile <= 16; tile++) for (let i = 0; i < 16; i++) t.data(0x1111);
  for (let row = 0; row < 8; row++) {
    t.data(0x0000);
    t.data(0x1111);
  }
  t.data(0x1111);
  t.data(0x1111);
  for (let i = 0; i < 14; i++) t.data(0x0000);
  return { m, ...t };
}

const flags = (m: Genesis) => m.vdp.status & (OVERFLOW | COLLISION);

/** Sprites of 8x8 pixels side by side on one line, as many as asked. */
const row = (count: number): Sprite[] => Array.from({ length: count }, (_, i) => ({ x: i * 8, y: 50 }));

test("two solid sprites that overlap set the collision bit; two side by side do not", () => {
  const a = machine();
  a.sprites([
    { x: 10, y: 10 },
    { x: 14, y: 10 },
  ]);
  a.m.runFrame();
  assert.equal(flags(a.m), COLLISION);

  const b = machine();
  b.sprites([
    { x: 10, y: 10 },
    { x: 18, y: 10 },
  ]);
  b.m.runFrame();
  assert.equal(flags(b.m), 0);
});

test("sprites whose shared pixels are transparent in one of them do not set the collision bit", () => {
  const a = machine();
  // The second sprite covers columns 14 to 21 but is transparent in 14 to 17, where the first one is.
  a.sprites([
    { x: 10, y: 10 },
    { x: 14, y: 10, tile: 17 },
  ]);
  a.m.runFrame();
  assert.equal(flags(a.m), 0);
  // Moved one pixel left, its solid half reaches column 17 and the bit is set.
  a.sprites([
    { x: 10, y: 10 },
    { x: 13, y: 10, tile: 17 },
  ]);
  a.m.runFrame();
  assert.equal(flags(a.m), COLLISION);
});

test("reading the status word clears both sprite bits, and the next frame sets them again", () => {
  const a = machine();
  const list = row(21);
  list[1] = { x: 4, y: 50 }; // overlaps the first sprite
  a.sprites(list);
  a.m.runFrame();
  assert.equal(flags(a.m), OVERFLOW | COLLISION);
  assert.equal(a.m.read16(0xc00004) & 0x60, 0x60);
  assert.equal(flags(a.m), 0);
  assert.equal(a.m.read16(0xc00004) & 0x60, 0);
  a.m.runFrame();
  assert.equal(flags(a.m), OVERFLOW | COLLISION);
});

test("twenty-one sprites on a line set the overflow bit in the wide mode; twenty do not", () => {
  const a = machine();
  a.sprites(row(21));
  a.m.runFrame();
  assert.equal(flags(a.m), OVERFLOW);

  const b = machine();
  b.sprites(row(20));
  b.m.runFrame();
  assert.equal(flags(b.m), 0);
});

test("seventeen sprites on a line set the overflow bit in the narrow mode; sixteen do not", () => {
  const a = machine({ h40: false });
  a.sprites(row(17));
  a.m.runFrame();
  assert.equal(flags(a.m), OVERFLOW);

  const b = machine({ h40: false });
  b.sprites(row(16));
  b.m.runFrame();
  assert.equal(flags(b.m), 0);
});

test("with the display off neither sprite bit is set", () => {
  const a = machine({ display: false });
  const list = row(21);
  list[1] = { x: 4, y: 50 };
  a.sprites(list);
  a.m.runFrame();
  assert.equal(flags(a.m), 0);
  // The same machine with the display turned on sets both.
  a.ctl(0x8144);
  a.m.runFrame();
  assert.equal(flags(a.m), OVERFLOW | COLLISION);
});

test("a sprite at horizontal position 0 after one elsewhere hides the rest of the line's list", () => {
  // Position word 0 is x = -128 here.
  const hidden = machine();
  hidden.sprites([
    { x: 10, y: 10 },
    { x: -128, y: 10 },
    { x: 100, y: 10 },
    { x: 104, y: 10 },
  ]);
  hidden.m.runFrame();
  assert.equal(flags(hidden.m), 0);

  // Without the sprite at position 0, the pair overlaps as usual.
  const plain = machine();
  plain.sprites([
    { x: 10, y: 10 },
    { x: 100, y: 10 },
    { x: 104, y: 10 },
  ]);
  plain.m.runFrame();
  assert.equal(flags(plain.m), COLLISION);

  // At the head of the list, a sprite at position 0 hides nothing.
  const first = machine();
  first.sprites([
    { x: -128, y: 10 },
    { x: 100, y: 10 },
    { x: 104, y: 10 },
  ]);
  first.m.runFrame();
  assert.equal(flags(first.m), COLLISION);
});

test("a fill of video memory over the sprite table updates the chip's own copy", () => {
  const a = machine();
  a.sprites(row(21));
  a.m.runFrame();
  assert.equal(flags(a.m), OVERFLOW);

  // Fill $F7FE onwards with zero bytes: DMA on, step 1, length $110, fill. The first word goes
  // through the data port at $F7FE, just before the table, so the table itself sees only the fill.
  for (const w of [0x8154, 0x8f01, 0x9310, 0x9401, 0x9780]) a.ctl(w);
  a.ctl(0x4000 | (0xf7fe & 0x3fff));
  a.ctl(0x0080 | (0xf7fe >> 14));
  a.data(0x0000);
  a.m.read16(0xc00004); // clear the bits before the next frame
  a.m.runFrame();
  assert.ok(
    a.m.vdp.vram.subarray(TABLE, TABLE + 21 * 8).every((b) => b === 0),
    "the table in video memory is wiped",
  );
  assert.ok(
    a.m.vdp.sat.subarray(0, 21 * 8).every((b) => b === 0),
    "the sprite table copy is wiped by the fill",
  );
  assert.equal(flags(a.m), 0);

  // Writing the table through the data port again replaces the copy.
  a.ctl(0x8144);
  a.ctl(0x8f02);
  a.sprites([{ x: 10, y: 50 }]);
  a.m.read16(0xc00004);
  a.m.runFrame();
  assert.deepEqual([...a.m.vdp.sat.slice(0, 8)], [0x00, 128 + 50, 0, 0, 0, 1, 0, 128 + 10]);
  assert.equal(flags(a.m), 0);
});

test("the chip's copy of the sprite table follows data-port writes to the table only", () => {
  const a = machine();
  a.sprites([{ x: 10, y: 20, size: 5, tile: 3 }]);
  assert.deepEqual([...a.m.vdp.sat.slice(0, 8)], [0x00, 128 + 20, 0x05, 0x00, 0x00, 0x03, 0x00, 128 + 10]);
  const before = a.m.vdp.sat.slice();
  a.vramAt(0x1000);
  for (let i = 0; i < 8; i++) a.data(0xabcd);
  assert.deepEqual(a.m.vdp.sat, before);
  // A change made to video memory directly (as a fill or copy would) does not reach the copy.
  a.m.vdp.vram[TABLE + 1] = 0x99;
  assert.deepEqual(a.m.vdp.sat, before);
});

test("a sprite hanging past the right edge does not collide with itself on a later line", () => {
  // 32x32 solid sprite at x = 312: collision marks are cleared each line and never carry over.
  const hanging = machine();
  hanging.sprites([{ x: 312, y: 40, size: 0x0f, tile: 1 }]);
  hanging.m.runFrame();
  assert.equal(flags(hanging.m), 0);

  const inside = machine();
  inside.sprites([{ x: 200, y: 40, size: 0x0f, tile: 1 }]);
  inside.m.runFrame();
  assert.equal(flags(inside.m), 0);
});

test("a saved state carries the chip's sprite table copy", () => {
  const rom = cart();
  const a = machine();
  // Two overlapping sprites at y = 100.
  a.sprites([
    { x: 10, y: 100 },
    { x: 14, y: 100 },
  ]);
  // Make video memory's table disagree with the chip's copy: there, the first sprite sits off the picture.
  a.m.vdp.vram[TABLE] = 0x01;
  a.m.vdp.vram[TABLE + 1] = 0xf0;
  const state = a.m.snapshot();

  const b = new Genesis(rom);
  b.restore(state);
  a.m.runFrame();
  b.runFrame();
  assert.equal(flags(a.m), COLLISION);
  assert.equal(flags(b), flags(a.m));
  assert.deepEqual(b.ram, a.m.ram);
  assert.deepEqual(b.vdp.sat, a.m.vdp.sat);

  // Without the copy, one is made from video memory, where the sprite is off the picture.
  const noCopy = new Genesis(rom);
  const withoutCopy = structuredClone(state) as MachineState;
  delete withoutCopy.vdp.sat;
  noCopy.restore(withoutCopy);
  noCopy.runFrame();
  assert.equal(flags(noCopy), 0);
});
