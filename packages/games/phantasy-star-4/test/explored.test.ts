// explored.ts with invented maps and cameras: no ROM.

import { test } from "node:test";
import assert from "node:assert/strict";
import { Explored, viewCells } from "../../shared/explored.ts";

/** An invented map of 12 x 8 chunks: 48 x 32 cells. */
const W = 48;
const H = 32;

test("the console's picture at a camera on the cell grid covers 40 x 28 cells", () => {
  const e = new Explored();
  const r = viewCells(16, 8, W, H)!;
  assert.deepEqual(r, { x0: 2, y0: 1, x1: 41, y1: 28 });
  assert.equal(e.mark(5, W, H, r), 40 * 28);
  assert.equal(e.count(5), 40 * 28);
  assert.equal(e.count(), 40 * 28);
  assert.equal(e.has(5, 2, 1), true);
  assert.equal(e.has(5, 41, 28), true);
  assert.equal(e.has(5, 1, 1), false);
  assert.equal(e.has(5, 42, 28), false);
  assert.equal(e.has(5, 2, 29), false);
});

test("a camera off the cell grid touches one more column and row", () => {
  const r = viewCells(20, 3, W, H)!;
  // Pixels 20 to 339 are cells 2 to 42; lines 3 to 226 are cells 0 to 28.
  assert.deepEqual(r, { x0: 2, y0: 0, x1: 42, y1: 28 });
  const e = new Explored();
  assert.equal(e.mark(1, W, H, r), 41 * 29);
});

test("the picture is clipped at the map's edges", () => {
  const e = new Explored();
  // Left of and above the map.
  const r = viewCells(-40, -16, W, H)!;
  assert.deepEqual(r, { x0: 0, y0: 0, x1: 34, y1: 25 });
  assert.equal(e.mark(2, W, H, r), 35 * 26);
  // Right of and below it: cells 40 to 47 and 24 to 31 only.
  const s = viewCells(320, 192, W, H)!;
  assert.deepEqual(s, { x0: 40, y0: 24, x1: 47, y1: 31 });
  assert.equal(viewCells(400, 0, W, H), null, "wholly beyond the map");
  // A rectangle given beyond the map is cut to it.
  const f = new Explored();
  assert.equal(f.mark(2, W, H, { x0: 45, y0: 30, x1: 60, y1: 50 }), 3 * 2);
});

test("each map has its own record", () => {
  const e = new Explored();
  e.mark(1, W, H, viewCells(0, 0, W, H)!);
  const before = e.count(1);
  e.mark(2, 16, 16, { x0: 0, y0: 0, x1: 15, y1: 15 });
  assert.equal(e.count(1), before);
  assert.equal(e.count(2), 256);
  assert.equal(e.has(1, 45, 30), false);
  assert.deepEqual(e.mapNumbers(), [1, 2]);
});

test("the version rises only when a cell is new", () => {
  const e = new Explored();
  const r = viewCells(0, 0, W, H)!;
  const v0 = e.version;
  e.mark(1, W, H, r);
  const v1 = e.version;
  assert.ok(v1 > v0);
  assert.equal(e.mark(1, W, H, r), 0);
  assert.equal(e.version, v1, "the same picture again: nothing new");
  e.mark(1, W, H, viewCells(8, 0, W, H)!);
  assert.ok(e.version > v1, "one column further: new cells");
});

test("encode and decode give the same record, and the text holds numbers only", () => {
  const e = new Explored();
  e.mark(0, 512, 512, viewCells(1000, 2000, 512, 512)!);
  e.mark(0, 512, 512, viewCells(1300, 2100, 512, 512)!);
  e.mark(7, W, H, { x0: 0, y0: 0, x1: 0, y1: 0 });
  e.mark(9, W, H, { x0: 0, y0: 0, x1: W - 1, y1: H - 1 });
  const text = e.encode();
  assert.match(text, /^[0-9a-z:;,]+$/);
  const back = Explored.decode(text);
  assert.ok(back.equals(e));
  assert.equal(back.count(0), e.count(0));
  assert.equal(back.count(9), W * H);
  assert.equal(back.encode(), text);
  const c = e.copy();
  assert.ok(c.equals(e));
  c.mark(7, W, H, { x0: 1, y0: 0, x1: 1, y1: 0 });
  assert.ok(!c.equals(e));
  assert.equal(e.count(7), 1);
});

test("an unreadable record is an empty one, and clear forgets everything", () => {
  for (const bad of [null, "", "2;1:4:4:0,3", "1;x:4:4:0", "1;1:4:4:zz", "1;1:4:4:0,99"])
    assert.equal(Explored.decode(bad).count(), 0, String(bad));
  const e = new Explored();
  e.mark(1, W, H, { x0: 0, y0: 0, x1: 3, y1: 3 });
  const v = e.version;
  e.clear();
  assert.equal(e.count(), 0);
  assert.ok(e.version > v);
  assert.equal(Explored.decode(new Explored().encode()).count(), 0);
});
