// Layouts on one screen: the rectangles of the Quarter and Third columns to the pixel on
// 1920 x 1080 (and 3840 x 2160), a handheld (the Android app,
// the Duo, the Steam Deck) is offered only the game alone, and the panels are shared out over the
// places by one rule for every game.

import { test } from "node:test";
import assert from "node:assert/strict";
import { fillPlaces, isDocked, layoutRects, layoutsFor, layoutZoom, screenShape } from "../layouts.ts";
import { companionChoices } from "../menu.ts";

const rect = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });
const strip = <T extends { x: number; y: number; w: number; h: number }>(r: T) => rect(r.x, r.y, r.w, r.h);

test("1920 x 1080, Quarter column: the mock-up's rectangles, the game 360 x 270 at 4x (Auto)", () => {
  const l = layoutRects("quarter", 1920, 1080);
  assert.deepEqual(l.game, rect(0, 0, 1440, 1080));
  assert.deepEqual(l.places.map(strip), [rect(1440, 0, 480, 480), rect(1440, 480, 480, 600)]);
  assert.deepEqual(
    l.places.map((p) => p.role),
    ["pinned", "tabs"],
  );
  assert.equal(l.zoom, 0, "Auto");
  assert.equal(layoutZoom(l), 4);
  assert.deepEqual([Math.floor(l.game.w / 4), Math.floor(l.game.h / 4)], [360, 270]);
});

test("1920 x 1080, Third column: the mock-up's rectangles, the game 426 x 360 at its own 3x", () => {
  const l = layoutRects("third", 1920, 1080);
  assert.deepEqual(l.game, rect(0, 0, 1280, 1080));
  assert.deepEqual(l.places.map(strip), [rect(1280, 0, 640, 540), rect(1280, 540, 640, 540)]);
  assert.equal(l.zoom, 3);
  assert.deepEqual([Math.floor(l.game.w / 3), Math.floor(l.game.h / 3)], [426, 360]);
});

test("3840 x 2160: the plan's figures, Quarter 360 x 270 at 8x, Third 426 x 360 at 6x", () => {
  const q = layoutRects("quarter", 3840, 2160);
  assert.equal(layoutZoom(q), 8);
  assert.deepEqual([q.game.w / 8, q.game.h / 8], [360, 270]);
  const t = layoutRects("third", 3840, 2160);
  assert.equal(layoutZoom(t), 6);
  assert.deepEqual([Math.floor(t.game.w / 6), t.game.h / 6], [426, 360]);
});

test("the column can stand at the left: the game moves right, the places keep their sizes", () => {
  const l = layoutRects("quarter", 1920, 1080, "left");
  assert.deepEqual(l.game, rect(480, 0, 1440, 1080));
  assert.deepEqual(l.places.map(strip), [rect(0, 0, 480, 480), rect(0, 480, 480, 600)]);
});

test("Game alone is the whole screen, Auto zoom, no places", () => {
  assert.deepEqual(layoutRects("alone", 1280, 800), { id: "alone", game: rect(0, 0, 1280, 800), zoom: 0, places: [] });
});

test("a monitor offers both columns; a handheld (Android, the Duo, the Deck) only the game alone", () => {
  assert.deepEqual(layoutsFor(screenShape(1920, 1080, false), 1920, 1080), ["alone", "quarter", "third"]);
  assert.deepEqual(layoutsFor(screenShape(3840, 2160, false), 3840, 2160), ["alone", "quarter", "third"]);
  // The Steam Deck test window and the Deck itself: 1280 x 800 marked as a handheld.
  assert.equal(screenShape(1280, 800, true), "handheld");
  assert.deepEqual(layoutsFor("handheld", 1280, 800), ["alone"]);
  // The Duo's top screen is 1920 x 1080 too, but the Android app is a handheld.
  assert.deepEqual(layoutsFor(screenShape(1920, 1080, true), 1920, 1080), ["alone"]);
  // Ultra-wide screens are offered neither of these two.
  assert.equal(screenShape(3440, 1440, false), "ultrawide");
  assert.deepEqual(layoutsFor("ultrawide", 3440, 1440), ["alone"]);
});

test("a column is offered only where the game keeps the console's 320 pixels of width", () => {
  // 1280 x 1080: a third leaves 854 at its own 3x (284 wide): not offered; a quarter leaves 960 at Auto 3x (320).
  assert.deepEqual(layoutsFor("monitor", 1280, 1080), ["alone", "quarter"]);
  // A window 400 wide: a quarter leaves 300 real pixels, less than the console's picture at 1x.
  assert.deepEqual(layoutsFor("monitor", 400, 300), ["alone"]);
  // A normal window on 1920 x 1080 at 100% (about 1600 x 900 inside): both still fit.
  assert.deepEqual(layoutsFor("monitor", 1600, 900), ["alone", "quarter", "third"]);
});

test("the Panels row is unchanged where the Third column is not offered (Android, the Deck)", () => {
  assert.deepEqual(
    companionChoices(false).map((c) => c.value),
    ["hidden", "beside"],
  );
  assert.deepEqual(
    companionChoices(true).map((c) => c.value),
    ["hidden", "beside", "window"],
  );
  assert.deepEqual(
    companionChoices(true, true).map((c) => c.value),
    ["hidden", "beside", "third", "window"],
  );
});

test("panels shared out: the one-press panel pinned at the top, the rest in the tabs place", () => {
  const places = layoutRects("quarter", 1920, 1080).places;
  // A map named for the one-press view, not first in the list.
  assert.deepEqual(fillPlaces(["party", "map", "shop"], "map", places), [{ pinned: "map" }, { tabs: ["party", "shop"] }]);
  // No one-press panel: the first panel is pinned.
  assert.deepEqual(fillPlaces(["status", "items"], undefined, places), [{ pinned: "status" }, { tabs: ["items"] }]);
  // One panel: it goes to the tabs place, the pinned place is left out (no empty place).
  assert.deepEqual(fillPlaces(["figures"], undefined, places), [null, { tabs: ["figures"] }]);
});

test("both places beside the game count as docked, so a box beside a row stays away under Auto", () => {
  // The page's "panels shown elsewhere" check (packages/standalone/boot.ts) reads this.
  assert.equal(isDocked("beside"), true, "a quarter of the width");
  assert.equal(isDocked("third"), true, "a third of the width");
  for (const mode of ["hidden", "window", "", undefined]) assert.equal(isDocked(mode), false, `${mode}: the game alone or another window`);
});
