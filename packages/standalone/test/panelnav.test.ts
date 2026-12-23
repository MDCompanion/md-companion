// Moving between a surface's panels (panelnav.ts): the swipe rule, the order going round, the
// compact row's dots, and a pick by hand holding off following the game.

import { test } from "node:test";
import assert from "node:assert/strict";
import { SWIPE_MM, SWIPE_SLOPE, compactRow, steppedPanel, swipeStep } from "../panelnav.ts";
import { FOLLOW_HOLD_MS, PANEL_MIN_MM, PANEL_TYPE_SCALE, followedPanel, panelUiMm } from "../panelpage.ts";

const MM = 14 / 1.5; // the Duo's bottom screen at `mm=14`, 1.5 device pixels per CSS pixel

test("a swipe is horizontal travel past the threshold: left is the next panel, right the previous", () => {
  const far = SWIPE_MM * MM + 1;
  assert.equal(swipeStep(-far, 0, MM), 1);
  assert.equal(swipeStep(far, 0, MM), -1);
  assert.equal(swipeStep(-(SWIPE_MM * MM - 1), 0, MM), 0, "short of the threshold");
  assert.equal(swipeStep(0, 0, MM), 0, "a tap");
});

test("a swipe with much vertical travel is a scroll, not a swipe", () => {
  const far = 30 * MM;
  assert.equal(swipeStep(-far, SWIPE_SLOPE * far, MM), 1, "at the slope");
  assert.equal(swipeStep(-far, SWIPE_SLOPE * far + 2, MM), 0, "past the slope");
  assert.equal(swipeStep(0, -far, MM), 0, "straight up");
  assert.equal(swipeStep(-far, far, MM), 0, "diagonal");
});

test("a drag begun on an element that takes horizontal drags (a map) never changes panel", () => {
  assert.equal(swipeStep(-40 * MM, 0, MM, true), 0);
  assert.equal(swipeStep(40 * MM, 0, MM, true), 0);
});

test("the threshold is in millimetres, whatever the pixels per millimetre", () => {
  assert.equal(swipeStep(-(SWIPE_MM * 3.6 + 1), 0, 3.6), 1, "the PC column");
  assert.equal(swipeStep(-(SWIPE_MM * 3.6 + 1), 0, MM), 0, "the same pixels on the Duo are too short");
  assert.equal(swipeStep(-500, 0, 0), 0, "no size yet");
});

test("next and previous follow the panels' order and go round at both ends", () => {
  const ids = ["map", "status", "shops", "saves"];
  assert.equal(steppedPanel(ids, "map", 1), "status");
  assert.equal(steppedPanel(ids, "shops", -1), "status");
  assert.equal(steppedPanel(ids, "map", -1), "saves", "round from the first to the last");
  assert.equal(steppedPanel(ids, "saves", 1), "map", "round from the last to the first");
  assert.equal(steppedPanel(ids, "gone", 1), null);
  assert.equal(steppedPanel(ids, null, 1), null);
  assert.equal(steppedPanel(["map"], "map", 1), null);
});

const named = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, title: `Panel ${i}` }));

test("the compact row: one panel has no dots and no chevrons", () => {
  assert.deepEqual(compactRow(named(1), "p0"), { name: "Panel 0", dots: [], prev: false, next: false });
});

test("the compact row: three panels, a dot each, the shown one lit, both chevrons, as the panels go round", () => {
  assert.deepEqual(compactRow(named(3), "p0"), { name: "Panel 0", dots: [true, false, false], prev: true, next: true });
  assert.deepEqual(compactRow(named(3), "p1"), { name: "Panel 1", dots: [false, true, false], prev: true, next: true });
  assert.deepEqual(compactRow(named(3), "p2"), { name: "Panel 2", dots: [false, false, true], prev: true, next: true });
});

test("the compact row: nine panels (Shadowrun's six, Saves, Tweaks and one more), one line of nine dots", () => {
  const row = compactRow(named(9), "p4");
  assert.equal(row.name, "Panel 4");
  assert.equal(row.dots.length, 9);
  assert.deepEqual(
    row.dots.map((on, i) => (on ? i : -1)).filter((i) => i >= 0),
    [4],
  );
  assert.equal(row.prev && row.next, true);
  assert.equal(compactRow(named(9), "gone").name, "Panel 0", "an unknown panel shows the first");
});

test("a swipe or chevron is a pick by hand: following the game waits, then takes over again", () => {
  const ids = ["map", "party", "saves"];
  const pickedAt = 1_000_000;
  const shown = steppedPanel(ids, "map", swipeStep(-20 * MM, 0, MM)) ?? "map";
  assert.equal(shown, "party");
  assert.equal(followedPanel("map", shown, pickedAt, pickedAt + 5_000), null, "held just after the swipe");
  assert.equal(followedPanel("map", shown, pickedAt, pickedAt + FOLLOW_HOLD_MS), "map", "the game's wish once the hold is over");
});

test("panelUiMm scales handheld surfaces to match the top screen menu and floors narrow PC columns", () => {
  // Duo bottom screen: 14.02 device px/mm at dpr 2.25 => 6.231 CSS px/mm.
  const duoPhys = 14.02 / 2.25;
  const duoUi = panelUiMm(duoPhys);
  assert.ok(Math.abs(duoUi - duoPhys * PANEL_TYPE_SCALE) < 1e-9);
  // Body text (4.5 units) is ~2.6 mm physically, matching the top screen menu (~2.53 mm).
  const bodyMm = (duoUi * 4.5) / duoPhys;
  assert.ok(bodyMm >= 2.4 && bodyMm <= 2.9, `expected ~2.6 mm physical body text, got ${bodyMm.toFixed(2)} mm`);
  // Narrow PC column (280px wide => ~3.08 CSS px/mm): kept at PANEL_MIN_MM floor so text stays readable.
  assert.equal(panelUiMm(280 / 91), PANEL_MIN_MM);
  // Very tiny surface (< PANEL_MIN_MM): never grows larger than physical mm.
  assert.equal(panelUiMm(2.0), 2.0);
  assert.equal(panelUiMm(0), 0);
});
