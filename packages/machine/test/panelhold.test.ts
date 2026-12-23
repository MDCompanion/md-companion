// Panel places in a bigger picture through frames where the game is part-way through a box
// (src/panelhold.ts), on invented scenes. The real-game half is in
// packages/games/starflight/test/wideview.test.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import { HOLD_LIMIT, NO_PLACE, PanelHold, placeDx, placeDy, placeKey } from "../src/panelhold.ts";

/** A scene of 8 by 4 cells drawn as text: a digit is a group (1-9), "." no panel. */
function scene(rows: string[]): Uint8Array {
  return new Uint8Array(
    rows
      .join("")
      .split("")
      .map((ch) => (ch === "." ? 0 : Number(ch))),
  );
}
const LEFT = placeKey(-50, 0);
const RIGHT = placeKey(60, 0);
const MIDDLE = placeKey(0, 0);
const BOTTOM = placeKey(0, 40);

/** One frame: the groups and each group's place; returns the place per cell as letters (L, R, M, B, "." none). */
function frame(hold: PanelHold, rows: string[], places: number[]): string {
  const keys = [NO_PLACE, ...places];
  const out = hold.settle(scene(rows), places.length, keys);
  const name = (k: number) => (k === NO_PLACE ? "." : k === LEFT ? "L" : k === RIGHT ? "R" : k === MIDDLE ? "M" : k === BOTTOM ? "B" : "?");
  const s = Array.from(out, name).join("");
  return [s.slice(0, 8), s.slice(8, 16), s.slice(16, 24), s.slice(24, 32)].join("|");
}

/** A list at the left, a picture at the right, a box across the bottom. */
const SETTLED = ["11...22.", "11...22.", "........", "33333333"];
const SETTLED_PLACES = [LEFT, RIGHT, BOTTOM];
const SETTLED_SHOWN = "LL...RR.|LL...RR.|........|BBBBBBBB";

test("a place key holds a move of up to 4095 pixels either way", () => {
  for (const [dx, dy] of [
    [0, 0],
    [-88, -49],
    [163, 40],
    [-4095, 4095],
    [4095, -4095],
  ]) {
    const k = placeKey(dx, dy);
    assert.ok(k >= 0);
    assert.deepEqual([placeDx(k), placeDy(k)], [dx, dy]);
  }
});

test("the first decision is taken as it is", () => {
  const hold = new PanelHold(32);
  assert.equal(frame(hold, SETTLED, SETTLED_PLACES), SETTLED_SHOWN);
});

test("a half-erased box that joins two panels for one frame moves nothing", () => {
  const hold = new PanelHold(32);
  const settled = ["11...22.", "11...22.", "33333333", "33333333"];
  assert.equal(frame(hold, settled, SETTLED_PLACES), "LL...RR.|LL...RR.|BBBBBBBB|BBBBBBBB");
  // The box's top row is half gone; what is left of it joins the list and the picture into one
  // group, which on its own belongs in the middle.
  assert.equal(frame(hold, ["11...11.", "11...11.", "...11111", "22222222"], [MIDDLE, BOTTOM]), "LL...RR.|LL...RR.|BBBBBBBB|BBBBBBBB");
  // Then the box is gone: its cells keep their place one frame more (what the game still draws
  // there lands where it belongs), and are let go after two frames without the box.
  assert.equal(frame(hold, ["11...22.", "11...22.", "........", "........"], [LEFT, RIGHT]), "LL...RR.|LL...RR.|...BBBBB|BBBBBBBB");
  assert.equal(frame(hold, ["11...22.", "11...22.", "........", "........"], [LEFT, RIGHT]), "LL...RR.|LL...RR.|........|........");
});

test("a panel cleared at the top of a frame and drawn again later in it keeps its place", () => {
  const hold = new PanelHold(32);
  frame(hold, SETTLED, SETTLED_PLACES);
  assert.equal(frame(hold, ["......2.", ".....22.", "........", "11111111"], [RIGHT, BOTTOM]), SETTLED_SHOWN);
  assert.equal(frame(hold, SETTLED, SETTLED_PLACES), SETTLED_SHOWN);
});

test("a panel that grows keeps its place and takes its new cells at once", () => {
  const hold = new PanelHold(32);
  frame(hold, SETTLED, SETTLED_PLACES);
  assert.equal(frame(hold, ["111..22.", "111..22.", "111.....", "33333333"], SETTLED_PLACES), "LLL..RR.|LLL..RR.|LLL.....|BBBBBBBB");
});

test("a real move is followed one frame later", () => {
  const hold = new PanelHold(32);
  frame(hold, SETTLED, SETTLED_PLACES);
  const moved = [LEFT, MIDDLE, BOTTOM];
  assert.equal(frame(hold, SETTLED, moved), SETTLED_SHOWN);
  assert.equal(frame(hold, SETTLED, moved), "LL...MM.|LL...MM.|........|BBBBBBBB");
});

test("a new panel is not drawn in its first frame rather than drawn in a wrong place", () => {
  const hold = new PanelHold(32);
  frame(hold, ["11......", "11......", "........", "........"], [LEFT]);
  // Its first row only, which on its own would go to the middle; then the whole box, at the bottom.
  assert.equal(frame(hold, ["11......", "11......", "22222222", "........"], [LEFT, MIDDLE]), "LL......|LL......|........|........");
  assert.equal(frame(hold, ["11......", "11......", "22222222", "22222222"], [LEFT, BOTTOM]), "LL......|LL......|........|........");
  assert.equal(frame(hold, ["11......", "11......", "22222222", "22222222"], [LEFT, BOTTOM]), "LL......|LL......|BBBBBBBB|BBBBBBBB");
});

test("a screen that keeps changing is not held back for more than a few frames", () => {
  const hold = new PanelHold(32);
  frame(hold, SETTLED, SETTLED_PLACES);
  let shown = "";
  for (let f = 0; f <= HOLD_LIMIT; f++) shown = frame(hold, SETTLED, [f % 2 ? LEFT : MIDDLE, RIGHT, BOTTOM]);
  assert.equal(shown.slice(0, 2), HOLD_LIMIT % 2 ? "LL" : "MM", "after the limit the decision of the frame is taken");
});

test("after a reset the next decision is taken as it is", () => {
  const hold = new PanelHold(32);
  frame(hold, SETTLED, SETTLED_PLACES);
  hold.reset();
  assert.equal(frame(hold, SETTLED, [MIDDLE, MIDDLE, MIDDLE]), "MM...MM.|MM...MM.|........|MMMMMMMM");
});
