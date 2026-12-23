// What of each map the player has been shown (seen.ts), on invented cameras and squares.

import { test } from "node:test";
import assert from "node:assert/strict";
import { SEEN_SCENES, SeenArea, decodeSquares, encodeSquares, viewSquares } from "../seen.ts";

const sq = (x: number, y: number) => y * 64 + x;

test("the view is the squares any of whose pixels is on screen, clipped to the map", () => {
  // Corner at (0, 0): 256 x 224 pixels cover squares 0-10 across and 0-9 down.
  assert.deepEqual(viewSquares({ x: 0, y: 0 }), { x0: 0, y0: 0, x1: 10, y1: 9 });
  // A camera partly inside a square counts it, except under the 8 hidden columns on the left.
  assert.deepEqual(viewSquares({ x: 23, y: 25 }), { x0: 1, y0: 1, x1: 11, y1: 10 });
  assert.deepEqual(viewSquares({ x: 16, y: 0 }), { x0: 1, y0: 0, x1: 11, y1: 9 });
  assert.deepEqual(viewSquares({ x: 15, y: 0 }), { x0: 0, y0: 0, x1: 11, y1: 9 });
  // Left of and above the map: clipped at 0.
  assert.deepEqual(viewSquares({ x: -100, y: -50 }), { x0: 0, y0: 0, x1: 6, y1: 7 });
  // Near the right and bottom edges: clipped at 63.
  assert.deepEqual(viewSquares({ x: 63 * 24 - 10, y: 62 * 24 }), { x0: 62, y0: 62, x1: 63, y1: 63 });
  // Entirely off the map.
  assert.equal(viewSquares({ x: 64 * 24, y: 0 }), null);
  assert.equal(viewSquares({ x: 0, y: -1000 }), null);
  // Between two cameras: every view the camera passed through.
  assert.deepEqual(viewSquares({ x: 48, y: 0 }, { x: 0, y: 48 }), { x0: 0, y0: 0, x1: 12, y1: 11 });
});

test("squares survive encoding, come back sorted, and equal sets give equal text", () => {
  const list = [sq(5, 3), sq(1, 0), sq(2, 0), sq(3, 0), sq(63, 63), sq(0, 3), sq(7, 3), sq(6, 3), sq(2, 0)];
  const text = encodeSquares(list);
  const back = decodeSquares(text);
  const want = Array.from(new Set(list)).sort((a, b) => a - b);
  assert.deepEqual(back, want);
  assert.equal(encodeSquares(want.slice().reverse()), text);
  // Runs in base 36 per row.
  assert.equal(encodeSquares([sq(1, 0), sq(2, 0), sq(3, 0)]), "0:1-3");
  assert.equal(encodeSquares([sq(10, 35), sq(12, 35)]), "z:a,c");
  // A run never crosses into the next row.
  assert.equal(encodeSquares([sq(63, 0), sq(0, 1)]), "0:1r;1:0");
  // Out-of-range squares are left out.
  assert.equal(encodeSquares([-1, 4096, sq(0, 0)]), "0:0");
  assert.equal(encodeSquares([]), "");
});

test("malformed stored text never throws and its bad parts are skipped", () => {
  const bad = ["", ";;;", ":", "0", "0:", "zz:1", "-1:2", "0:3-1", "0:1-1z", "0:a-", "x:y", "1:0-63", "0:,,2,", "q:0;0:5"];
  for (const t of bad) assert.doesNotThrow(() => decodeSquares(t), t);
  assert.deepEqual(decodeSquares("0:3-1"), [], "a backwards run");
  assert.deepEqual(decodeSquares("1:0-63"), [], "63 in base 36 is beyond the map's width");
  assert.deepEqual(decodeSquares("zz:1;0:2"), [sq(2, 0)], "the good row is kept");
  assert.deepEqual(decodeSquares("0:,,2,"), [sq(2, 0)]);
  assert.deepEqual(decodeSquares(undefined as unknown as string), []);
  assert.deepEqual(decodeSquares(42 as unknown as string), []);
});

test("marking counts only new squares; fresh squares are handed out once; merged ones are not fresh", () => {
  const s = new SeenArea();
  const v0 = s.version;
  const mark = (x: number) => {
    const r = viewSquares({ x, y: 0 });
    return r ? s.markRect(4, r) : 0;
  };
  assert.equal(mark(0), 110);
  assert.ok(s.version > v0);
  const v1 = s.version;
  assert.equal(mark(0), 0, "the same view again adds nothing");
  assert.equal(s.version, v1, "nothing new: the version stays");
  assert.equal(mark(24), 10, "one column more");
  assert.equal(s.count(4), 120);
  assert.equal(mark(5000), 0, "off the map");

  const fresh = s.takeNew();
  assert.equal(fresh.length, 1);
  assert.equal(fresh[0].map, 4);
  assert.equal(fresh[0].count, 120);
  assert.equal(decodeSquares(fresh[0].squares).length, 120);
  assert.deepEqual(s.takeNew(), [], "handed out once");

  assert.equal(s.merge(9, [sq(1, 1), sq(2, 1), sq(1, 1), -5, 4096]), 2);
  assert.equal(s.merge(9, [sq(1, 1)]), 0);
  assert.deepEqual(s.takeNew(), [], "squares read back from the log are not fresh");
  assert.ok(s.has(9, 1, 1));
  assert.ok(!s.has(9, 3, 1));
  assert.ok(!s.has(9, -1, 1));
  assert.ok(!s.has(9, 64, 1));
  assert.ok(!s.has(10, 1, 1));
  assert.deepEqual(s.mapsSeen(), [4, 9]);
  assert.equal(s.encode(9), "1:1-2");
  assert.equal(s.encode(55), "");
});

test("a mask is a copy; clearing forgets everything", () => {
  const s = new SeenArea();
  assert.equal(s.mask(2), null);
  s.markRect(2, { x0: 62, y0: 62, x1: 70, y1: 70 });
  assert.equal(s.count(2), 4, "the rectangle is clipped to the map");
  const m = s.mask(2)!;
  assert.equal(m.length, 4096);
  assert.equal(m[sq(63, 63)], 1);
  m[sq(0, 0)] = 1;
  assert.ok(!s.has(2, 0, 0), "changing the copy changes nothing");
  const v = s.version;
  s.clear();
  assert.ok(s.version > v);
  assert.equal(s.count(2), 0);
  assert.equal(s.mask(2), null);
  assert.deepEqual(s.mapsSeen(), []);
  assert.deepEqual(s.takeNew(), []);
});

test("the scenes in which the map is on screen exclude loads and the side-view scene", () => {
  assert.ok(SEEN_SCENES.includes("exploring"));
  assert.ok(SEEN_SCENES.includes("battle-map"));
  assert.ok(!SEEN_SCENES.includes("transition"));
  assert.ok(!SEEN_SCENES.includes("battle-scene"));
});
