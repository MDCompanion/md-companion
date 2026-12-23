// Thunder Force II: ground the player has shot away stays away in the margins, and nothing else goes.
// The module notes the game's own instructions that empty a cell; the test reads the chip's plane.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { WideViewRules } from "../../../machine/src/game.ts";
import type { Genesis } from "../../../machine/src/genesis.ts";
import { cellEntry, wideView } from "../wideview.ts";
import { copies, demoAt } from "./uncut.ts";

const word = (mem: Uint8Array, at: number) => (mem[at] << 8) | mem[at + 1];
const found = copies();
const skip = found.length === 0 && "Thunder Force II ROM not present locally";

test("both releases are checked", { skip }, () => assert.equal(found.length, 2));

interface Inside {
  ready(): boolean;
  tile(layer: number, x: number, y: number): number;
  originX: Int32Array;
  originY: Int32Array;
}

/**
 * Runs the demo now on and checks every cell of a picture `wide` cells wider and `tall` taller on each
 * side. What is gone is read from the chip's plane inside the picture: 0 there, and not in the map.
 */
function check(m: Genesis, to: number, wide: number, tall: number, label: string) {
  const view = wideView(m) as WideViewRules & Inside;
  const side = tall === 0;
  const gone = new Set<string>();
  const seen = { cells: 0, inMargin: 0, onChip: 0, farther: 0 };
  while (m.frame < to) {
    m.runFrame();
    if (!view.ready()) continue;
    const x0 = view.originX[0] >> 3;
    const y0 = view.originY[0] >> 3;
    const stage = word(m.ram, 0x981a);
    const plane = (x: number, y: number) => word(m.vdp.vram, 0xc000 + (((y & 63) << 6) + (x & 63)) * 2);
    const name = (x: number, y: number) => (side ? `${x},${y}` : `${x & 511},${y & 511}`);
    // The picture, but for its edges, where the plane may still hold the ground of another place.
    for (let y = side ? Math.max(y0 + 3, 0) : y0 + 3; y < y0 + 27; y++) {
      for (let x = x0 + 1; x < x0 + 39; x++) {
        if (plane(x, y) !== 0) gone.delete(name(x, y));
        else if (cellEntry(m.ram, side ? 1 : 0, 0, x, y, stage) & 0x7ff) gone.add(name(x, y));
      }
    }
    seen.cells = Math.max(seen.cells, gone.size);
    for (let y = side ? Math.max(0, y0 + 3) : y0 - tall; y < (side ? y0 + 27 : y0 + 28 + tall); y++) {
      for (let x = Math.max(side ? 0 : x0 - wide, x0 - wide); x < x0 + 40 + wide; x++) {
        if (x >= x0 && x < x0 + 40 && y >= y0 && y < y0 + 28) continue;
        const where = `${label} frame ${m.frame}: cell ${x - x0},${y - y0} of the picture`;
        const got = view.tile(0, x, y);
        assert.equal(got, gone.has(name(x, y)) ? 0 : cellEntry(m.ram, side ? 1 : 0, 0, x, y, stage), where);
        if (gone.has(name(x, y))) {
          seen.inMargin++;
          if (x < x0 - 20) seen.farther++;
        }
      }
    }
    // A side view's columns just left of the picture are still in the chip's plane, as the game left them.
    if (side)
      for (let y = 0; y < 32; y++)
        for (let x = Math.max(0, x0 - 20); x < x0; x++) {
          assert.equal(view.tile(0, x, y), plane(x, y), `${label} frame ${m.frame}: cell ${x - x0} left of the picture, row ${y}`);
          seen.onChip++;
        }
  }
  return seen;
}

for (const { version, rom } of found) {
  test(`${version}: energy chains shot away in stage 1's side view`, () => {
    const seen = check(demoAt(rom, 7630), 9200, 32, 0, version);
    assert.ok(seen.cells > 10 && seen.inMargin > 1000 && seen.farther > 100, JSON.stringify(seen));
  });

  test(`${version}: blocks shot away in stage 2's top view`, () => {
    // Which of its four recordings the title shows next is written into the game's memory: an extra check
    // of the drawing, not evidence of play.
    const m = demoAt(rom, 1000);
    m.ram[0x9bb5] = 1;
    while (m.frame < 2200) m.runFrame();
    const seen = check(m, 3400, 20, 12, version);
    assert.ok(seen.inMargin > 500, JSON.stringify(seen));
  });
}
