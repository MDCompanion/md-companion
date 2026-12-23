import assert from "node:assert/strict";
import test from "node:test";
import { besideChoice, besideShown, helperBox, type ListPlace, sizeMm } from "../rowhelper.ts";

// A shop's five-row list with the cursor on its third row, in the console's 320 x 224 picture.
const list = { x: 112, y: 48, width: 168, height: 96 };
const rowAt = (r: number): ListPlace => ({ row: { x: 120, y: 56 + 16 * r, width: 152, height: 8 }, list });

/** The console's picture stretched to the screen's height ("Fit"), or at a whole zoom, centred. */
function fit(width: number, height: number, zoom?: number) {
  const g = zoom ?? Math.min(width / 320, height / 224);
  return { left: (width - 320 * g) / 2, top: (height - 224 * g) / 2, width: 320 * g, height: 224 * g, gamePx: g };
}
const box = (width: number, height: number, r = 2, zoom?: number) =>
  helperBox({ picture: fit(width, height, zoom), place: rowAt(r), screen: { width, height }, dpr: 1 });

test("in the side bar where it is wide enough, at the biggest Size that fits", () => {
  for (const [w, h, size] of [
    [1920, 1080, 2],
    [2560, 1440, 2],
    [3840, 2160, 4],
    [3440, 1440, 6],
  ]) {
    const b = box(w, h)!;
    assert.equal(b.form, "tall", `${w}x${h}`);
    assert.equal(b.size, size, `${w}x${h}`);
    assert.equal(b.width, 86 * size);
    // The list is right of the middle: the bar at the right, 8 pixels from the picture.
    const p = fit(w, h);
    assert.equal(b.left, p.left + p.width + 8);
    // Level with the highlighted row.
    assert.equal(b.top + b.height / 2, p.top + (56 + 32 + 4) * p.gamePx);
  }
  // Whole pixels on 1920x1080 leave a 320-pixel bar: Size 3.
  assert.equal(box(1920, 1080, 2, 4)!.size, 3);
});

test("over the picture as a short wide box where no bar is wide enough: under the row in the list's upper half, above it in the lower", () => {
  const upper = box(1280, 800, 1)!;
  const p = fit(1280, 800);
  assert.deepEqual([upper.form, upper.size, upper.width, upper.height], ["wide", 2, 396, 96]);
  assert.equal(upper.top, p.top + (72 + 8 + 2) * p.gamePx);
  const lower = box(1280, 800, 4)!;
  assert.equal(lower.top + lower.height, p.top + (120 - 2) * p.gamePx);
  // Never off the picture's right edge.
  assert.ok(upper.left + upper.width <= p.left + p.width);
});

test("stays on the screen at the ends and never under Size 2", () => {
  const p = fit(1920, 1080);
  const top = helperBox({ picture: p, place: rowAt(0), screen: { width: 1920, height: 1080 }, dpr: 1, height: 900 })!;
  assert.equal(top.top, 0);
  const bottom = helperBox({ picture: p, place: rowAt(4), screen: { width: 1920, height: 1080 }, dpr: 1, height: 1000 })!;
  assert.equal(bottom.top, 80);
  // A picture at under two device pixels a game pixel: the game's own letters are smaller than Size 2.
  assert.equal(helperBox({ picture: fit(500, 350), place: rowAt(2), screen: { width: 500, height: 350 }, dpr: 1 }), null);
});

test("Auto keeps away while the panels show elsewhere; nothing shows under Off or while the game is covered", () => {
  assert.equal(besideChoice(null), "auto");
  assert.equal(besideShown(null, false, false), true);
  assert.equal(besideShown("auto", true, false), false);
  assert.equal(besideShown("always", true, false), true);
  assert.equal(besideShown("always", false, true), false);
  assert.equal(besideShown("off", false, false), false);
});

test("the unit gives letters of exactly the Size chosen (the theme's floor of unit x body x ratio / 10)", () => {
  for (const dpr of [1, 1.25, 1.5, 2]) for (let k = 2; k <= 9; k++) assert.equal(Math.floor((sizeMm(k, 4, dpr) * 4 * dpr) / 10), k);
});
