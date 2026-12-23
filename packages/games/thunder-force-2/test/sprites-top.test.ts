// Thunder Force II, top view: enemies of several pieces stay whole past the console's edges.

import { test } from "node:test";
import assert from "node:assert/strict";
import { codeShift, pieceOffset } from "../sprites.ts";
import { compare, copies, demoAt } from "./uncut.ts";

test("pieces are laid out from the corner, and from the far side when the object is mirrored", () => {
  // 7 cells = 56 pixels: a piece of 4 cells and one of 3. `left` counts down as the game's loop does.
  assert.deepEqual([pieceOffset(0, 1, 56, false), pieceOffset(1, 0, 56, false)], [0, 32]);
  assert.deepEqual([pieceOffset(0, 1, 56, true), pieceOffset(1, 0, 56, true)], [24, 0]);
});

test("a ROM without the sprite builders is left alone", () => {
  assert.equal(codeShift(new Uint8Array(0x80000)), null);
});

const found = copies();
const skip = found.length === 0 && "Thunder Force II ROM not present locally";

test("both releases are checked", { skip }, () => assert.equal(found.length, 2));

for (const { version, rom } of found) {
  test(`${version}: a core crossing the right edge in the demo's top view is whole on every frame`, () => {
    const m = demoAt(rom, 3530);
    const first = compare(rom, m.snapshot(), 120, 640, 360, version);
    assert.ok(first.pastRight > 10 && first.compared > 100, JSON.stringify(first));
    while (m.frame < 5070) m.runFrame();
    const second = compare(rom, m.snapshot(), 100, 480, 270, version);
    assert.ok(second.pastRight > 10 && second.compared > 80, JSON.stringify(second));
  });
}
