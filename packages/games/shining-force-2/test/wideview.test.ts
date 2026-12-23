// The wide view's game rules (wideview.ts) on invented work RAM: an invented layout, invented
// blocks, invented units. The addresses are private to wideview.ts and repeated here from the
// constants at the top of that file, so a change there must be made here too.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { Genesis } from "../../../machine/src/genesis.ts";
import { consoleSquares, coverOf, MapCopy, MapNumber, SizeChooser, UnitsShown, WideView } from "../wideview.ts";
import { MAP, NO_BATTLE } from "../memory-map.ts";
import { SeenArea } from "../seen.ts";

// From the top of wideview.ts (work RAM, low 16 bits).
const LAYOUT = 0x0000;
const BLOCKS = 0x2000;
const VIEW_A = 0xa810;
const VIEW_B = 0xa814;
const AREA_BOUNDS = 0xa82e;
const MAP_PLANE = 0xaf46;
const MAP_INDEX = 0xf711;
const BATTLE_INDEX = 0xf712;
const ENTITIES = 0xa902;
const ENTITY_BYTES = 32;
const BLINK_COUNT = 0xaf69;
const BLINK_RELOAD = 0xaf6a;
const BLINK_LIMIT = 0xaf6b;
const FRONT_LAYER = 0xb13f;
// Offsets in a unit's record.
const E_X = 0x00;
const E_Y = 0x02;
const E_FACING = 0x10;
const E_LAYER = 0x11;
const E_SLOT = 0x12;
const E_FLAGS = 0x1d;
const E_ANIM = 0x1e;

const SQUARE = 24;

const blank = () => new Uint8Array(0x10000);
function put16(ram: Uint8Array, at: number, v: number): void {
  ram[at & 0xffff] = (v >> 8) & 0xff;
  ram[(at + 1) & 0xffff] = v & 0xff;
}
const putLayout = (ram: Uint8Array, bx: number, by: number, word: number) => put16(ram, LAYOUT + ((by * 64 + bx) << 1), word);
/** The invented tile word of tile k (0-8, row by row) of block b. */
const blockTile = (b: number, k: number) => 0x8000 | (b << 4) | k;
function putBlock(ram: Uint8Array, b: number): void {
  for (let k = 0; k < 9; k++) put16(ram, BLOCKS + b * 18 + k * 2, blockTile(b, k));
}
/** Sets both planes' view words (1/16 pixel) and which plane holds the map. */
function putViews(ram: Uint8Array, a: { x: number; y: number }, b: { x: number; y: number }, mapOnA: boolean): void {
  put16(ram, VIEW_A, a.x);
  put16(ram, VIEW_A + 2, a.y);
  put16(ram, VIEW_B, b.x);
  put16(ram, VIEW_B + 2, b.y);
  ram[MAP_PLANE] = mapOnA ? 0xff : 0;
}
function putBounds(ram: Uint8Array, x0: number, y0: number, x1: number, y1: number): void {
  put16(ram, AREA_BOUNDS, x0);
  put16(ram, AREA_BOUNDS + 2, y0);
  put16(ram, AREA_BOUNDS + 4, x1);
  put16(ram, AREA_BOUNDS + 6, y1);
}
interface Unit {
  x?: number;
  y?: number;
  facing?: number;
  layer?: number;
  slot?: number;
  flags?: number;
  anim?: number;
}
function putUnit(ram: Uint8Array, n: number, u: Unit): void {
  const at = ENTITIES + n * ENTITY_BYTES;
  put16(ram, at + E_X, u.x ?? 0);
  put16(ram, at + E_Y, u.y ?? 0);
  ram[at + E_FACING] = u.facing ?? 0;
  ram[at + E_LAYER] = u.layer ?? 0;
  ram[at + E_SLOT] = u.slot ?? 0;
  ram[at + E_FLAGS] = u.flags ?? 0;
  ram[at + E_ANIM] = u.anim ?? 0;
}
/** Every unit far off the map, so that only the ones a test places count. */
function noUnits(ram: Uint8Array): void {
  for (let n = 0; n < 48; n++) putUnit(ram, n, { x: 0x7000, y: 0x7000 });
}
function copyOf(ram: Uint8Array, frame = 0, map?: number): MapCopy {
  const c = new MapCopy();
  if (map === undefined) c.take(ram, frame);
  else c.take(ram, frame, map);
  return c;
}

test("tile reads the block's tile word for any cell, ignores the layout word's top six bits, and is 0 off the layout", () => {
  const ram = blank();
  putLayout(ram, 0, 0, 5);
  putLayout(ram, 1, 0, 0xfc00 | 1023);
  putLayout(ram, 2, 3, 0x0400 | 17); // bit 10 set: still block 17
  putLayout(ram, 63, 63, 0x8400 | 700);
  for (const b of [5, 1023, 17, 700]) putBlock(ram, b);
  const c = copyOf(ram);
  assert.equal(c.tile(0, 0), blockTile(5, 0));
  assert.equal(c.tile(2, 1), blockTile(5, 5));
  assert.equal(c.tile(1, 2), blockTile(5, 7));
  assert.equal(c.tile(3, 0), blockTile(1023, 0));
  assert.equal(c.tile(5, 2), blockTile(1023, 8));
  assert.equal(c.tile(7, 10), blockTile(17, 4));
  assert.equal(c.tile(189, 189), blockTile(700, 0));
  assert.equal(c.tile(191, 191), blockTile(700, 8));
  for (const [x, y] of [
    [-1, 0],
    [0, -1],
    [192, 0],
    [0, 192],
    [192, 192],
  ])
    assert.equal(c.tile(x, y), 0, `cell (${x}, ${y})`);
});

test("the origins come from the view words in sixteenths of a pixel, the top row 8 pixels below the view", () => {
  const ram = blank();
  putViews(ram, { x: 0x1230, y: 0x0450 }, { x: 0x0a00, y: 0x2005 }, true);
  const c = copyOf(ram);
  assert.equal(c.originX[0], 0x123);
  assert.equal(c.originY[0], 0x45 + 8);
  assert.equal(c.originX[1], 0xa0);
  assert.equal(c.originY[1], 0x200 + 8);
  assert.equal(c.primary, 0);
  ram[MAP_PLANE] = 0;
  assert.equal(copyOf(ram).primary, 1);
  ram[MAP_PLANE] = 0x01;
  assert.equal(copyOf(ram).primary, 0, "any byte but 0 means plane A");
});

test("the clip follows the bounds words and is widened to hold the console's own picture", () => {
  const ram = blank();
  // Bounds in 1/16 pixel: x 48..600, y 30..400 (pixels).
  putBounds(ram, 48 * 16, 30 * 16, 600 * 16, 400 * 16);
  putViews(ram, { x: 100 * 16, y: 80 * 16 }, { x: 0, y: 0 }, true);
  let c = copyOf(ram);
  assert.deepEqual([c.clipX0, c.clipY0, c.clipX1, c.clipY1], [48 + 8, 30 + 8, 600 + 16, 400 + 16]);
  // The camera beyond the bounds on the low side.
  putViews(ram, { x: 20 * 16, y: 10 * 16 }, { x: 0, y: 0 }, true);
  c = copyOf(ram);
  assert.deepEqual([c.clipX0, c.clipY0], [20 + 8, 10 + 8]);
  assert.deepEqual([c.clipX1, c.clipY1], [616, 416]);
  // And on the high side.
  putViews(ram, { x: 500 * 16, y: 300 * 16 }, { x: 0, y: 0 }, true);
  c = copyOf(ram);
  assert.deepEqual([c.clipX0, c.clipY0], [56, 38]);
  assert.deepEqual([c.clipX1, c.clipY1], [500 + 256, 300 + 8 + 224]);
  // The plane that holds the map is the one whose camera counts.
  putViews(ram, { x: 500 * 16, y: 300 * 16 }, { x: 100 * 16, y: 80 * 16 }, false);
  c = copyOf(ram);
  assert.deepEqual([c.clipX0, c.clipY0, c.clipX1, c.clipY1], [56, 38, 616, 416]);
});

test("take copies: memory changed afterwards does not change the copy", () => {
  const ram = blank();
  putLayout(ram, 4, 4, 9);
  putBlock(ram, 9);
  putUnit(ram, 3, { x: 0x100, y: 0x200 });
  const c = copyOf(ram);
  putLayout(ram, 4, 4, 10);
  putBlock(ram, 10);
  put16(ram, BLOCKS + 9 * 18, 0x1234);
  putUnit(ram, 3, { x: 0x5000, y: 0x5000 });
  assert.equal(c.tile(12, 12), blockTile(9, 0));
  assert.deepEqual(c.unitSquare(3), { x: 0, y: 1 }); // 0x100 and 0x200 sixteenths over 384
  c.take(ram, 0);
  assert.equal(c.tile(12, 12), blockTile(10, 0));
});

test("a battle's field is filed apart from the map it was cut from", () => {
  const ram = blank();
  ram[MAP.battle.addr] = NO_BATTLE;
  assert.equal(copyOf(ram, 0, 7).ground, 7);
  ram[MAP.battle.addr] = 4;
  assert.equal(copyOf(ram, 0, 7).ground, 256 + 4);
});

test("coverOf: outside the clip, unseen squares in a chequer, seen squares, and showUnexplored", () => {
  const ram = blank();
  ram[MAP.battle.addr] = NO_BATTLE;
  putBounds(ram, 0, 0, 480 * 16, 480 * 16); // clip 8..496 by 8..496
  putViews(ram, { x: 48 * 16, y: 40 * 16 }, { x: 0, y: 0 }, true);
  const c = copyOf(ram, 0, 7);
  assert.deepEqual([c.clipX0, c.clipY0, c.clipX1, c.clipY1], [8, 8, 496, 496]);
  const seen = new SeenArea();
  seen.markRect(7, { x0: 2, y0: 2, x1: 3, y1: 3 });
  seen.markRect(8, { x0: 5, y0: 5, x1: 5, y1: 5 }); // another map: must not count
  // Outside the clip.
  for (const [cx, cy] of [
    [0, 5],
    [5, 0],
    [62, 5],
    [5, 62],
  ]) {
    assert.equal(coverOf(c, seen, false, cx, cy), 1, `cell (${cx}, ${cy})`);
    assert.equal(coverOf(c, seen, true, cx, cy), 1, `cell (${cx}, ${cy}), all shown`);
  }
  assert.equal(coverOf(c, seen, false, 1, 1), 2 + 0); // square (0, 0), the clip's first cell
  assert.equal(coverOf(c, seen, false, 61, 61), 2 + ((20 + 20) & 1));
  // Unseen squares alternate by square, every cell of a square alike.
  for (let cy = 3; cy < 6; cy++) for (let cx = 3; cx < 6; cx++) assert.equal(coverOf(c, seen, false, cx, cy), 2); // square (1, 1)
  for (let cy = 3; cy < 6; cy++) for (let cx = 12; cx < 15; cx++) assert.equal(coverOf(c, seen, false, cx, cy), 3); // square (4, 1)
  assert.equal(coverOf(c, seen, false, 15, 15), 2); // square (5, 5): seen on another map only
  // Seen squares (2..3, 2..3) are cells 6..11.
  for (let cy = 6; cy < 12; cy++) for (let cx = 6; cx < 12; cx++) assert.equal(coverOf(c, seen, false, cx, cy), 0);
  assert.equal(coverOf(c, seen, false, 12, 6), 2 + ((4 + 2) & 1));
  // Everything inside the clip shown.
  for (const [cx, cy] of [
    [1, 1],
    [15, 15],
    [40, 20],
    [61, 61],
  ])
    assert.equal(coverOf(c, seen, true, cx, cy), 0);
});

test("consoleSquares covers exactly the console's shown pixels, its hidden columns left out", () => {
  const ram = blank();
  // Cameras (the picture's top-left, in pixels), some on a square's edge and some just off it.
  for (const [x, y] of [
    [0, 8],
    [16, 24],
    [17, 23],
    [100, 200],
    [232, 8],
    [400, 377],
  ]) {
    for (const onA of [true, false]) {
      // View y is 8 above the picture's top row.
      const view = { x: x * 16, y: (y - 8) * 16 };
      const other = { x: 999 * 16, y: 0 };
      putViews(ram, onA ? view : other, onA ? other : view, onA);
      const c = copyOf(ram);
      const p = c.primary;
      const ox = c.originX[p];
      const oy = c.originY[p];
      const r = consoleSquares(c);
      const covers = (s0: number, s1: number, from: number, to: number) =>
        s0 * SQUARE <= from && from < (s0 + 1) * SQUARE && s1 * SQUARE <= to && to < (s1 + 1) * SQUARE;
      assert.ok(covers(r.x0, r.x1, ox + 8, ox + 255), `x for camera (${x}, ${y}): ${JSON.stringify(r)}`);
      assert.ok(covers(r.y0, r.y1, oy, oy + 223), `y for camera (${x}, ${y}): ${JSON.stringify(r)}`);
    }
  }
});

/** A camera on plane A at view (vx, vy) pixels, the game's scroll variables equal to its buffers. */
function unitRam(vx: number, vy: number): Uint8Array {
  const ram = blank();
  noUnits(ram);
  putViews(ram, { x: vx * 16, y: vy * 16 }, { x: 0, y: 0 }, true);
  return ram;
}
/** The position word (1/16 pixel) that the routine's formula turns into screen coordinate s. */
const posFor = (view: number, s: number, extra = 0) => view * 16 + s * 16 - 15 + extra;

test("unitX and unitY follow (position - view + 15) >> 4 with the map plane's view", () => {
  const ram = unitRam(256, 128);
  putUnit(ram, 0, { x: 256 * 16 + 16 * 50 + 5, y: 128 * 16 + 16 * 20 });
  putUnit(ram, 1, { x: posFor(256, -24), y: posFor(128, 256, 15) });
  let c = copyOf(ram);
  assert.equal(c.unitX(0), (16 * 50 + 5 + 15) >> 4);
  assert.equal(c.unitY(0), (16 * 20 + 15) >> 4);
  assert.equal(c.unitX(1), -24);
  assert.equal(c.unitY(1), 256);
  // With the map on plane B, plane B's view counts.
  putViews(ram, { x: 0, y: 0 }, { x: 256 * 16, y: 128 * 16 }, false);
  c = copyOf(ram);
  assert.equal(c.unitX(0), (16 * 50 + 5 + 15) >> 4);
  assert.equal(c.unitY(1), 256);
});

test("a unit is left out exactly when x or y is below -24 or above 256", () => {
  const vx = 300;
  const vy = 200;
  const ram = unitRam(vx, vy);
  const cases: [number, number, boolean][] = [
    [-24, 0, false],
    [-25, 0, true],
    [256, 0, false],
    [257, 0, true],
    [0, -24, false],
    [0, -25, true],
    [0, 256, false],
    [0, 257, true],
    [100, 100, false],
  ];
  cases.forEach(([x, y], n) => {
    putUnit(ram, n, { x: posFor(vx, x), y: posFor(vy, y) });
  });
  const c = copyOf(ram);
  cases.forEach(([x, y, out], n) => {
    assert.deepEqual([c.unitX(n), c.unitY(n)], [x, y]);
    assert.equal(c.unitLeftOut(n), out, `unit at (${x}, ${y})`);
  });
});

test("a unit at $7000 or beyond on either axis is not on the map", () => {
  const ram = unitRam(0, 0);
  putUnit(ram, 0, { x: 0x7000, y: 0x100 });
  putUnit(ram, 1, { x: 0x100, y: 0x7000 });
  putUnit(ram, 2, { x: 0x5fff, y: 0x5fff });
  const c = copyOf(ram);
  assert.equal(c.unitOnMap(0), false);
  assert.equal(c.unitOnMap(1), false);
  assert.equal(c.unitOnMap(2), true);
  assert.equal(c.unitOnScreen(0), false);
});

test("unitOnScreen: any of the 24 x 24 sprite, which rises 16 above y, inside the shown picture", () => {
  const vx = 300;
  const vy = 200;
  const ram = unitRam(vx, vy);
  const cases: [number, number, boolean][] = [
    [0, 100, true],
    [-15, 100, true], // reaches column 8
    [-16, 100, false], // wholly in the hidden columns
    [255, 100, true],
    [256, 100, false],
    [100, -7, true],
    [100, -8, false],
    [100, 239, true],
    [100, 240, false],
    [-30, 100, false], // left out by the game as well
  ];
  cases.forEach(([x, y], n) => {
    putUnit(ram, n, { x: posFor(vx, x), y: posFor(vy, y) });
  });
  const c = copyOf(ram);
  cases.forEach(([x, y, on], n) => {
    assert.equal(c.unitOnScreen(n), on, `unit at (${x}, ${y})`);
  });
});

test("unitSquare divides the position by 24 pixels", () => {
  const ram = unitRam(0, 0);
  putUnit(ram, 0, { x: 384 * 5 + 383, y: 384 * 7 });
  putUnit(ram, 1, { x: 0, y: 383 });
  const c = copyOf(ram);
  assert.deepEqual(c.unitSquare(0), { x: 5, y: 7 });
  assert.deepEqual(c.unitSquare(1), { x: 0, y: 0 });
});

test("unitAttr: tiles by slot and pose, palette line 2, flips and priority", () => {
  const ram = unitRam(0, 0);
  ram[FRONT_LAYER] = 1;
  putUnit(ram, 0, { slot: 3, anim: 14 });
  putUnit(ram, 1, { slot: 3, anim: 15 });
  putUnit(ram, 2, { slot: 3, anim: 30 });
  putUnit(ram, 3, { slot: 3, anim: 0xff }); // counts as below 15
  putUnit(ram, 4, { slot: 0, flags: 0x02 }); // flipped down
  putUnit(ram, 5, { slot: 0, flags: 0x03 }); // not flipped
  putUnit(ram, 6, { slot: 0, facing: 2 });
  putUnit(ram, 7, { slot: 0, facing: 0xfe });
  putUnit(ram, 8, { slot: 0, layer: 2 }); // above the front layer
  putUnit(ram, 9, { slot: 0, layer: 1 });
  putUnit(ram, 10, { slot: 0, flags: 0x10, anim: 15 }); // the faster counter, in steps of 3
  putUnit(ram, 11, { slot: 0, flags: 0x10, anim: 14 });
  const c = copyOf(ram, 0);
  const facings: number[] = [];
  const mirrored = (f: number) => (facings.push(f), f === 2);
  assert.equal(c.unitAttr(0, mirrored), 0x4000 | (0x380 + 3 * 18));
  assert.equal(c.unitAttr(1, mirrored), 0x4000 | (0x380 + 3 * 18 + 9));
  assert.equal(c.unitAttr(2, mirrored), 0x4000 | (0x380 + 3 * 18 + 9));
  assert.equal(c.unitAttr(3, mirrored), 0x4000 | (0x380 + 3 * 18));
  assert.equal(c.unitAttr(4, mirrored), 0x4000 | 0x1000 | 0x380);
  assert.equal(c.unitAttr(5, mirrored), 0x4000 | 0x380);
  facings.length = 0;
  assert.equal(c.unitAttr(6, mirrored), 0x4000 | 0x0800 | 0x380);
  assert.equal(c.unitAttr(7, mirrored), 0x4000 | 0x380);
  assert.deepEqual(facings, [2, -2], "the facing is passed as a signed byte");
  assert.equal(c.unitAttr(8, mirrored), 0x8000 | 0x4000 | 0x380);
  assert.equal(c.unitAttr(9, mirrored), 0x4000 | 0x380);
  assert.equal(c.unitAttr(10, mirrored), 0x4000 | (0x380 + 9));
  assert.equal(c.unitAttr(11, mirrored), 0x4000 | 0x380);
  // The front layer is a signed byte too.
  ram[FRONT_LAYER] = 0xff;
  putUnit(ram, 0, { layer: 0 });
  putUnit(ram, 1, { layer: 0x80 });
  const d = copyOf(ram, 0);
  assert.equal(d.unitAttr(0, () => false) & 0x8000, 0x8000);
  assert.equal(d.unitAttr(1, () => false) & 0x8000, 0);
});

test("unitAttr moves a unit's pose on by the frame count the copy was taken with", () => {
  const ram = unitRam(0, 0);
  putUnit(ram, 0, { slot: 1, anim: 0 });
  const none = () => false;
  assert.equal(copyOf(ram, 0).unitAttr(0, none), 0x4000 | (0x380 + 18));
  assert.equal(copyOf(ram, 20).unitAttr(0, none), 0x4000 | (0x380 + 18 + 9));
  assert.equal(copyOf(ram, 31).unitAttr(0, none), 0x4000 | (0x380 + 18), "the counter runs 0 to 30");
});

test("unitBlinkedOut follows the blink flag and the three blink bytes", () => {
  const ram = unitRam(0, 0);
  putUnit(ram, 0, { flags: 0x80 });
  putUnit(ram, 1, { flags: 0x00 });
  const blink = (count: number, reload: number, limit: number) => {
    ram[BLINK_COUNT] = count;
    ram[BLINK_RELOAD] = reload;
    ram[BLINK_LIMIT] = limit;
    const c = copyOf(ram);
    assert.equal(c.unitBlinkedOut(1), false, "no blink flag, never hidden");
    return c.unitBlinkedOut(0);
  };
  assert.equal(blink(5, 0, 3), true); // stepped to 4: 4 - 3 >= 0
  assert.equal(blink(4, 0, 3), true); // stepped to 3: 0
  assert.equal(blink(3, 0, 3), false); // stepped to 2: -1
  assert.equal(blink(0, 10, 3), true); // reloaded to 10, stepped to 9
  assert.equal(blink(0, 2, 3), false); // reloaded to 2, stepped to 1
});

test("UnitsShown remembers units the console's picture showed, and forgets them when the map or battle changes", () => {
  const ram = unitRam(300, 200);
  putUnit(ram, 0, { x: posFor(300, 100), y: posFor(200, 100) });
  putUnit(ram, 1, { x: posFor(300, 300), y: posFor(200, 100) });
  ram[BATTLE_INDEX] = 0xff;
  const shown = new UnitsShown();
  let c = copyOf(ram, 0, 3);
  shown.note(c);
  assert.equal(shown.has(c, 0), true);
  assert.equal(shown.has(c, 1), false);
  // The unit walks off the picture: still remembered.
  putUnit(ram, 0, { x: posFor(300, 400), y: posFor(200, 100) });
  c = copyOf(ram, 0, 3);
  shown.note(c);
  assert.equal(shown.has(c, 0), true);
  // Another map.
  c = copyOf(ram, 0, 4);
  assert.equal(shown.has(c, 0), false);
  shown.note(c);
  assert.equal(shown.has(c, 0), false);
  c = copyOf(ram, 0, 3);
  shown.note(c);
  assert.equal(shown.has(c, 0), false, "coming back to the first map does not bring it back");
  // A battle starting on the same map.
  putUnit(ram, 0, { x: posFor(300, 100), y: posFor(200, 100) });
  shown.note(copyOf(ram, 0, 3));
  assert.equal(shown.has(copyOf(ram, 0, 3), 0), true);
  ram[BATTLE_INDEX] = 2;
  putUnit(ram, 0, { x: posFor(300, 400), y: posFor(200, 100) });
  c = copyOf(ram, 0, 3);
  assert.equal(shown.has(c, 0), false);
  shown.note(c);
  assert.equal(shown.has(c, 0), false);
});

test("SizeChooser waits for a dark frame, or 45 frames, before it changes size", () => {
  const s = new SizeChooser();
  assert.equal(s.current, "console");
  for (let i = 0; i < 45; i++) assert.equal(s.step("exploring", false), "console", `lit frame ${i + 1}`);
  assert.equal(s.step("exploring", false), "wide", "the 46th frame");
  const t = new SizeChooser();
  assert.equal(t.step("exploring", false), "console");
  assert.equal(t.step("exploring", true), "wide", "a dark frame");
  assert.equal(t.step("other", true), "console");
});

test("SizeChooser: passing scenes keep the size, a short visit does not flip it, atOnce flips at once", () => {
  const s = new SizeChooser();
  for (const kind of ["transition", "unknown"]) assert.equal(s.step(kind, true), "console");
  assert.equal(s.step("exploring", true), "wide");
  for (const kind of ["transition", "unknown"]) assert.equal(s.step(kind, true), "wide");
  // A two-frame visit of a map scene name during a lit console scene.
  const t = new SizeChooser();
  t.step("other", false);
  t.step("exploring", false);
  t.step("exploring", false);
  assert.equal(t.step("other", false), "console");
  for (let i = 0; i < 45; i++) assert.equal(t.step("exploring", false), "console", "the wait starts again");
  assert.equal(t.step("exploring", false), "wide");
  const u = new SizeChooser();
  assert.equal(u.step("exploring", false, true), "wide");
  assert.equal(u.step("other", false, true), "console");
});

test("MapNumber takes a new number on a dark frame or a replaced layout, and the first time at once", () => {
  const ram = blank();
  for (let i = 0; i < 64 * 64; i++) put16(ram, LAYOUT + i * 2, i & 0x3ff);
  const last = ram.slice(LAYOUT, LAYOUT + 64 * 64 * 2);
  const m = new MapNumber();
  ram[MAP_INDEX] = 3;
  assert.equal(m.step(ram, false, last), 3, "the first call");
  ram[MAP_INDEX] = 4;
  assert.equal(m.step(ram, false, last), 3, "lit, same layout");
  assert.equal(m.step(ram, true, last), 4, "dark");
  ram[MAP_INDEX] = 5;
  for (let i = 0; i < 512; i++) put16(ram, LAYOUT + i * 2, 0x3ff);
  assert.equal(m.step(ram, false, last), 4, "512 words changed is an edit");
  put16(ram, LAYOUT + 512 * 2, 0x3ff);
  assert.equal(m.step(ram, false, last), 5, "513 words changed is a new layout");
  ram[MAP_INDEX] = 6;
  assert.equal(m.step(ram, false, null), 6, "no layout to compare with");
});

/** WideView needs only `machine.rom` for save and load (the constructor looks for the sprite routine in it). */
const fakeMachine = () => ({ rom: new Uint8Array(0x5000) }) as unknown as Genesis;

test("WideView save and load keep what was seen, and dirty says when there is something new", () => {
  const a = new WideView(fakeMachine());
  assert.equal(a.unitsKnown, false);
  assert.equal(a.dirty, false);
  a.seen.markRect(2, { x0: 1, y0: 2, x1: 3, y1: 4 });
  a.seen.markRect(40, { x0: 60, y0: 0, x1: 63, y1: 0 });
  assert.equal(a.dirty, true);
  const text = a.save();
  assert.equal(a.dirty, false);
  assert.match(text, /^[0-9a-z{}":,;-]*$/);
  const data = JSON.parse(text);
  assert.deepEqual(Object.keys(data).sort(), ["maps", "v"]);
  assert.deepEqual(Object.keys(data.maps).sort(), ["2", "40"]);
  const b = new WideView(fakeMachine());
  b.load(text);
  assert.equal(b.dirty, false);
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 64; x++) {
      assert.equal(b.seen.has(2, x, y), x >= 1 && x <= 3 && y >= 2 && y <= 4, `map 2 square (${x}, ${y})`);
      assert.equal(b.seen.has(40, x, y), x >= 60 && y === 0, `map 40 square (${x}, ${y})`);
    }
  assert.deepEqual(b.seen.mapsSeen(), [2, 40]);
  b.seen.markRect(2, { x0: 1, y0: 2, x1: 1, y1: 2 });
  assert.equal(b.dirty, false, "marking a square already seen is nothing new");
  b.seen.markRect(2, { x0: 10, y0: 10, x1: 10, y1: 10 });
  assert.equal(b.dirty, true);
  b.save();
  assert.equal(b.dirty, false);
});

test("WideView load of nothing or of unreadable text starts with nothing seen", () => {
  const v = new WideView(fakeMachine());
  v.seen.markRect(1, { x0: 0, y0: 0, x1: 0, y1: 0 });
  for (const text of [null, "", "not json", '{"v":2,"maps":{"1":"0:0"}}', "[]", "null"]) {
    assert.doesNotThrow(() => v.load(text));
    assert.deepEqual(v.seen.mapsSeen(), [], `after ${JSON.stringify(text)}`);
    assert.equal(v.dirty, false);
  }
});
