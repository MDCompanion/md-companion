// The maps panel's pure parts, on invented data (no DOM in Node).
import { test } from "node:test";
import assert from "node:assert/strict";
import type { MapRecord } from "../panels.ts";
import { encodeSquares } from "../seen.ts";
import { panel } from "../companion/panels/maps.ts";
import {
  FOLLOW_AFTER_MS,
  NO_SELECTION,
  SQUARE_PX,
  choose,
  clampView,
  cleanMaps,
  defaultMap,
  fitView,
  nextSelection,
  orderMaps,
  pictureUrl,
  seenCells,
  squareCentre,
  zoomAt,
} from "../companion/panels/mapview.ts";

function rec(map: number, lastAt: string | null, extra: Partial<MapRecord> = {}): MapRecord {
  return {
    map,
    squares: 4,
    seen: "",
    bounds: null,
    visits: 1,
    lastPosition: null,
    firstAt: lastAt,
    lastAt,
    picture: false,
    battles: [],
    ...extra,
  };
}

const T1 = "2026-01-01T10:00:00.000Z";
const T2 = "2026-01-01T11:00:00.000Z";
const T3 = "2026-01-01T12:00:00.000Z";

test("orderMaps: current first, then most recent, then by index", () => {
  const maps = [rec(5, T1), rec(2, T3), rec(9, T2), rec(7, null), rec(3, null)];
  assert.deepEqual(
    orderMaps(maps, 9).map((m) => m.map),
    [9, 2, 5, 3, 7],
  );
  assert.deepEqual(
    orderMaps(maps, null).map((m) => m.map),
    [2, 9, 5, 3, 7],
  );
  // A current map not in the list changes nothing.
  assert.deepEqual(
    orderMaps(maps, 40).map((m) => m.map),
    [2, 9, 5, 3, 7],
  );
  // The input is not reordered.
  assert.deepEqual(
    maps.map((m) => m.map),
    [5, 2, 9, 7, 3],
  );
});

test("defaultMap: the current map, else the most recent", () => {
  const maps = [rec(1, T1), rec(2, T3), rec(3, T2)];
  assert.equal(defaultMap(maps, 3), 3);
  assert.equal(defaultMap(maps, 99), 2);
  assert.equal(defaultMap(maps, null), 2);
  assert.equal(defaultMap([], 3), null);
});

test("nextSelection: starts on the current map and follows it", () => {
  const maps = [rec(1, T1), rec(2, T2), rec(3, T3)];
  let s = nextSelection(NO_SELECTION, maps, 1, 0);
  assert.equal(s.selected, 1);
  assert.equal(s.chosenAt, null);
  s = nextSelection(s, maps, 2, 1000);
  assert.equal(s.selected, 2);
  // The same current map again: nothing moves.
  s = nextSelection(s, maps, 2, 2000);
  assert.equal(s.selected, 2);
});

test("nextSelection: a recent choice holds; an older one gives way when the map changes", () => {
  const maps = [rec(1, T1), rec(2, T2), rec(3, T3)];
  let s = nextSelection(NO_SELECTION, maps, 1, 0);
  s = choose(s, 3, 1, 10_000);
  assert.equal(s.selected, 3);
  assert.equal(s.chosenAt, 10_000);
  // The game moves to map 2 within the minute: the choice holds.
  s = nextSelection(s, maps, 2, 10_000 + FOLLOW_AFTER_MS - 1);
  assert.equal(s.selected, 3);
  // Still map 2 later: no change of map, so still no follow.
  s = nextSelection(s, maps, 2, 10_000 + 5 * FOLLOW_AFTER_MS);
  assert.equal(s.selected, 3);
  // A new change after the minute is followed.
  s = nextSelection(s, maps, 1, 10_000 + 6 * FOLLOW_AFTER_MS);
  assert.equal(s.selected, 1);
  assert.equal(s.chosenAt, null);
});

test("nextSelection: choosing the current map keeps following", () => {
  const maps = [rec(1, T1), rec(2, T2)];
  let s = nextSelection(NO_SELECTION, maps, 1, 0);
  s = choose(s, 1, 1, 500);
  assert.equal(s.chosenAt, null);
  s = nextSelection(s, maps, 2, 600);
  assert.equal(s.selected, 2);
});

test("nextSelection: a vanished map falls back", () => {
  const maps = [rec(1, T1), rec(2, T2), rec(3, T3)];
  let s = choose(nextSelection(NO_SELECTION, maps, 1, 0), 3, 1, 100);
  assert.equal(s.selected, 3);
  assert.equal(s.chosenAt, 100);
  s = nextSelection(s, [rec(1, T1)], 1, 200);
  assert.equal(s.selected, 1);
  s = nextSelection(s, [], null, 300);
  assert.equal(s.selected, null);
});

test("nextSelection: a current map that reaches the list late is still followed", () => {
  const early = [rec(1, T1)];
  let s = nextSelection(NO_SELECTION, early, 1, 0);
  s = nextSelection(s, early, 2, 100); // map 2 not in the view yet
  assert.equal(s.selected, 1);
  s = nextSelection(s, [rec(1, T1), rec(2, T2)], 2, 200);
  assert.equal(s.selected, 2);
});

test("squareCentre: centre of a square in picture pixels from the bounds' corner", () => {
  assert.deepEqual(squareCentre({ x: 0, y: 0 }, { x0: 0, y0: 0 }), { x: 12, y: 12 });
  assert.deepEqual(squareCentre({ x: 10, y: 7 }, { x0: 8, y0: 5 }), { x: 2.5 * SQUARE_PX, y: 2.5 * SQUARE_PX });
  assert.deepEqual(squareCentre({ x: 10.5, y: 7.25 }, { x0: 10, y0: 7 }), { x: 24, y: 18 });
  assert.equal(squareCentre(null, { x0: 0, y0: 0 }), null);
  assert.equal(squareCentre({ x: Number.NaN, y: 1 }, { x0: 0, y0: 0 }), null);
});

test("seenCells: cells relative to the bounds", () => {
  const seen = encodeSquares([5 * 64 + 3, 5 * 64 + 4, 6 * 64 + 4]);
  const g = seenCells(seen, { x0: 3, y0: 5, x1: 4, y1: 6 });
  assert.ok(g);
  assert.deepEqual(g.frame, { x0: 3, y0: 5, w: 2, h: 2 });
  assert.deepEqual(g.cells, [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
  ]);
});

test("seenCells: without bounds, the cells make their own frame; nothing gives null", () => {
  const seen = encodeSquares([10 * 64 + 20, 12 * 64 + 22]);
  const g = seenCells(seen, null);
  assert.ok(g);
  assert.deepEqual(g.frame, { x0: 20, y0: 10, w: 3, h: 3 });
  assert.deepEqual(g.cells, [
    { x: 0, y: 0 },
    { x: 2, y: 2 },
  ]);
  assert.equal(seenCells("", null), null);
  assert.equal(seenCells("garbage;;:", null), null);
  // Cells outside the given bounds are left out, never drawn off the picture.
  const clipped = seenCells(encodeSquares([0, 64 * 3 + 3]), { x0: 3, y0: 3, x1: 3, y1: 3 });
  assert.deepEqual(clipped?.cells, [{ x: 0, y: 0 }]);
});

test("fitView centres the picture and fits the smaller ratio", () => {
  const v = fitView(240, 120, 500, 500, 10);
  assert.equal(v.z, 2);
  assert.equal(v.tx, 10);
  assert.equal(v.ty, 130);
  assert.deepEqual(fitView(0, 10, 100, 100), { z: 1, tx: 0, ty: 0 });
});

test("zoomAt keeps the point under the finger still and stays in range", () => {
  const v = { z: 1, tx: 0, ty: 0 };
  const z = zoomAt(v, 2, 100, 50);
  assert.equal(z.z, 2);
  // Content point (100, 50) stays at view point (100, 50).
  assert.equal((100 - z.tx) / z.z, 100);
  assert.equal((50 - z.ty) / z.z, 50);
  assert.equal(zoomAt(v, 100, 0, 0, 0.1, 4).z, 4);
  assert.equal(zoomAt(v, 0.001, 0, 0, 0.1, 4).z, 0.1);
  assert.deepEqual(zoomAt(v, Number.NaN, 0, 0), v);
});

test("clampView keeps part of the picture in sight", () => {
  const c = clampView({ z: 1, tx: -10_000, ty: 10_000 }, 200, 200, 400, 300, 48);
  assert.equal(c.tx, 48 - 200);
  assert.equal(c.ty, 300 - 48);
  const ok = clampView({ z: 1, tx: 20, ty: 30 }, 200, 200, 400, 300, 48);
  assert.deepEqual(ok, { z: 1, tx: 20, ty: 30 });
});

test("cleanMaps drops malformed records and makes the rest safe", () => {
  const out = cleanMaps([
    null,
    { map: "x" },
    { map: 4, squares: "many", battles: [1, "b", 2.5, 3], bounds: { x0: 2, y0: 2, x1: 1, y1: 5 }, lastPosition: { x: 1 } },
    { map: 4 },
    {
      map: 6,
      squares: 9,
      seen: "0:0",
      visits: 2,
      picture: true,
      bounds: { x0: 0, y0: 0, x1: 0, y1: 0 },
      lastPosition: { x: 0.5, y: 0 },
      lastAt: T1,
    },
  ]);
  assert.equal(out.length, 2);
  assert.deepEqual(out[0], {
    map: 4,
    squares: 0,
    seen: "",
    bounds: null,
    visits: 0,
    lastPosition: null,
    firstAt: null,
    lastAt: null,
    picture: false,
    battles: [1, 3],
    chests: [],
  });
  assert.equal(out[1].picture, true);
  assert.deepEqual(out[1].lastPosition, { x: 0.5, y: 0 });
  assert.deepEqual(cleanMaps(undefined), []);
  assert.deepEqual(cleanMaps({}), []);
});

test("a map's picture has a new address whenever more of it was seen", () => {
  assert.equal(pictureUrl(12, 340), "/companion/map/12.png?v=340");
});

test("the panel's shape", () => {
  assert.equal(panel.id, "maps");
  assert.equal(panel.title, "Map");
});
