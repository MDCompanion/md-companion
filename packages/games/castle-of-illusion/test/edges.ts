// What crosses the edges of the console's picture, frame after frame, on one release at a time so
// that the two run side by side. Local ROMs; skipped without them. Spoilers: rooms are named and
// reached through the game's own room selector.

import { test } from "node:test";
import assert from "node:assert/strict";
import { wideRenderer } from "../../../wideview/render.ts";
import { Twins, objects, releases, table } from "./twin.ts";
import type { Piece } from "./twin.ts";

const key = (p: Piece) => p.join(",");
const wide = (p: Piece) => (((p[2] >> 2) & 3) + 1) * 8;

/** [room, name, frames going right, at least this many frames in a row with something over the left edge, over the right]. */
const ROOMS = [
  [3, "Stage 1, the webs", 200, 30, 30],
  [5, "Stage 2, the tower", 200, 0, 30],
  [6, "Stage 2, the blocks", 200, 30, 30],
  [7, "Stage 2, the soldiers", 230, 30, 30],
  [10, "Stage 3, the ruins", 230, 0, 30],
  [14, "Stage 4, the shelves", 160, 30, 0],
  [21, "Stage 4, the milk", 230, 0, 0],
  [23, "Stage 5, the armour", 200, 0, 0],
] as const;

export function edges(japan: boolean): void {
  const release = releases().find((r) => r.japan === japan);
  const name = japan ? "Japan" : "US/Europe";
  if (!release) {
    test(`${name}: what crosses the edges`, { skip: "no verified Castle of Illusion ROM found" }, () => {});
    return;
  }
  for (const [room, place, there, left, right] of ROOMS) {
    test(`${name}, ${place}: every piece past the console's edges is drawn, and nothing appears inside the picture`, () => {
      const twins = new Twins(release, room);
      const run = { left: 0, right: 0 };
      const longest = { left: 0, right: 0 };
      let drawn = 0;
      let before = new Set<number>();
      for (let f = 0; f < 50 + there * 2; f++) {
        // Right, then back left, with a jump now and then.
        twins.step(f < 50 ? "" : (f < 50 + there ? "Right" : "Left") + (f % 90 > 60 ? "+C" : ""));
        const now = objects(twins.all);
        const had = before;
        before = new Set(now.keys());
        if (!wideRenderer(twins.game)!.mapDrawn) continue;

        // 1. The second machine's list holds everything the game has loaded.
        const extras = twins.extras();
        const shown = new Set(extras.map(key));
        const list = table(twins.all).filter((p) => p[0] > -128 && twins.onPicture(p));
        for (const p of list) {
          // The console draws these itself, above the status bar.
          if (p[0] >= -32 && p[0] < 352 && p[1] >= -32 && p[1] + ((p[2] & 3) + 1) * 8 <= 192) continue;
          // Behind the milk, and beside the status bar of a room that scrolls by lines, nothing shows.
          if (room === 21 && (p[0] === -64 || p[1] > 100)) continue;
          assert.ok(shown.has(key(p)), `frame ${f}: ${key(p)} is missing`);
          drawn++;
        }
        run.left = list.some((p) => p[0] < 0) ? run.left + 1 : 0;
        run.right = list.some((p) => p[0] + wide(p) > 320) ? run.right + 1 : 0;
        longest.left = Math.max(longest.left, run.left);
        longest.right = Math.max(longest.right, run.right);

        // 2. A thing the game has just started stood there already, in the same pose.
        const picture = [...table(twins.game), ...extras].map((p) => key([p[0] + twins.cameraX, p[1] + twins.cameraY, p[2], p[3]]));
        for (const [slot, thing] of now) {
          // The flyer over the milk is brought in by the game itself, from just past the console's edge.
          if (had.has(slot) || !thing.entry || thing.fixed) continue;
          for (const p of thing.pieces) {
            const at: Piece = [p[0] - twins.cameraX, p[1] - twins.cameraY, p[2], p[3]];
            // Where the console shows its own picture the game itself has it appear.
            if (!twins.onPicture(at) || (at[0] < 320 && at[0] + wide(at) > 0) || at[0] > 392 || at[0] + wide(at) < -72) continue;
            assert.ok(picture.includes(key(p)), `frame ${f}: ${key(p)} appears out of nothing`);
          }
        }
      }
      assert.ok(drawn > 0, "nothing was compared");
      assert.ok(longest.left >= left && longest.right >= right, `in a row: ${longest.left} left, ${longest.right} right`);
    });
  }
}
