// Thunder Force II: stage 4's side view flies backwards for a while. The chip's plane then holds other
// ground beside the picture. Buttons only, from power-on. The margins are checked against what the
// game itself last showed in the picture at each place, and its map where the picture has not been yet.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { WideViewRules } from "../../../machine/src/game.ts";
import { Genesis } from "../../../machine/src/genesis.ts";
import { buttons, STAGE_4_SIDE } from "../bot/routes.ts";
import { cellEntry, wideView } from "../wideview.ts";
import { copies } from "./uncut.ts";

const word = (mem: Uint8Array, at: number) => (mem[at] << 8) | mem[at + 1];
const found = copies();
const skip = found.length === 0 && "Thunder Force II ROM not present locally";
/** Cells beside the picture on each side: a picture 960 wide. */
const BESIDE = 40;

test("both releases are checked", { skip }, () => assert.equal(found.length, 2));

for (const { version, rom } of found) {
  test(`${version}: the ground beside the picture while the camera flies back, and before and after`, () => {
    const m = new Genesis(rom, { sound: true });
    const view = wideView(m) as WideViewRules & {
      ready(): boolean;
      tile(layer: number, x: number, y: number): number;
      originX: Int32Array;
      originY: Int32Array;
    };
    const shown = [new Map<number, number>(), new Map<number, number>()];
    const seen = { wide: 0, left: 0, right: 0, notYet: 0, shotAway: 0, back: 0, far: 0 };
    let before = 0;
    for (const pad of buttons(STAGE_4_SIDE)) {
      m.setButtons(0, pad);
      m.runFrame();
      if (m.frame < 22_640 || word(m.ram, 0x981a) !== 4) continue;
      const ready = view.ready();
      if (seen.wide) assert.ok(ready, `${version} frame ${m.frame}: wide`);
      if (!ready) continue;
      seen.wide++;
      if (view.originX[0] < before) seen.back++;
      before = view.originX[0];
      for (const layer of [0, 1]) {
        const x0 = view.originX[layer] >> 3;
        const y0 = view.originY[layer] >> 3;
        const plane = layer === 0 ? 0xc000 : 0xe000;
        // The first and the last column may be on their way in.
        for (let y = Math.max(0, y0 + 3); y < Math.min(32, y0 + 28); y++)
          for (let x = x0 + 1; x < x0 + 39; x++) shown[layer].set((x << 5) | y, word(m.vdp.vram, plane + (((y & 63) << 6) + (x & 63)) * 2));
        // Every frame where it flies back, now and then elsewhere.
        if (m.frame < 27_200 && m.frame % 16) continue;
        for (let y = Math.max(0, y0 + 3); y < Math.min(32, y0 + 28); y++)
          for (let x = Math.max(0, x0 - BESIDE); x < x0 + 40 + BESIDE; x++) {
            if (x >= x0 - 1 && x < x0 + 41) continue;
            const last = shown[layer].get((x << 5) | y);
            const map = cellEntry(m.ram, 1, layer, x, y, 4);
            const where = `${version} frame ${m.frame}: layer ${layer}, ${x < x0 ? `${x0 - x} left` : `${x - x0 - 39} right`} of the picture, row ${y}`;
            assert.equal(view.tile(layer, x, y), last ?? map, where);
            if (x < x0) seen.left++;
            else seen.right++;
            if (last === undefined) seen.notYet++;
            else if (last === 0 && (map & 0x7ff) !== 0) seen.shotAway++;
            if (x < x0 - 20) seen.far++;
          }
      }
    }
    assert.ok(seen.wide > 4000 && seen.back > 150, JSON.stringify(seen));
    assert.ok(seen.left > 500_000 && seen.right > 500_000 && seen.far > 200_000 && seen.shotAway > 1000, JSON.stringify(seen));
  });
}
