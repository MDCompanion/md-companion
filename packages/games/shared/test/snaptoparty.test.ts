import assert from "node:assert/strict";
import { test } from "node:test";
import { createViewport, syncViewport } from "../artmappanel.ts";
import { type PlanOf, pinCentre } from "../mapzoom.ts";

test("art map: the party moving brings a panned view back only while Track is on", () => {
  const start = createViewport("a", 800, 800, 200, 200, { x: 100, y: 100 }, "one");
  const panned = { ...start, cx: 500, cy: 500, scale: 2, following: false };
  const kept = syncViewport(panned, "a", 800, 800, 200, 200, { x: 110, y: 100 }, 0, 0, true);
  assert.equal(kept.following, false);
  assert.deepEqual([kept.cx, kept.cy, kept.scale], [500, 500, 2]);
  const snapped = syncViewport(panned, "a", 800, 800, 200, 200, { x: 110, y: 100 }, 0, 0, false);
  assert.equal(snapped.following, true);
  assert.notEqual(snapped.scale, 2);
});

test("cell map: without Track a zoom is pinned where it is, so it stops following the party", () => {
  const plan: PlanOf = (z) => ({ cell: z?.cell ?? 8, centre: z?.centre ?? { x: 12, y: 7 }, zoomed: !!z });
  assert.deepEqual(pinCentre(plan, { cell: 16, centre: null }), { cell: 16, centre: { x: 12, y: 7 } });
  assert.deepEqual(pinCentre(plan, { cell: 16, centre: { x: 3, y: 4 } }), { cell: 16, centre: { x: 3, y: 4 } });
  assert.equal(pinCentre(plan, null), null);
});
