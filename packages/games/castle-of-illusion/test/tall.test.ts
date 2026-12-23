// The console's own picture inside the wide one, on every line and with the status bar, at 60 Hz
// and in the taller picture the game asks for on a 50 Hz console. Local ROMs; skipped without
// them. Spoilers: rooms are named and reached through the game's own room selector.

import { test } from "node:test";
import assert from "node:assert/strict";
import { wideRenderer } from "../../../wideview/render.ts";
import { wideView } from "../wideview.ts";
import { inRoom, releases, run } from "./twin.ts";

const FIELD = 192;
const HALF = 160;
/** [room, name, whether the game scrolls it line by line]. */
const ROOMS = [
  [9, "Stage 3, the cliffs", true],
  [6, "Stage 2, the blocks", false],
  [26, "Stage 5, the fight in the clock", false],
] as const;
const SIZES = [
  [480, 270],
  [573, 240],
] as const;

const found = releases();
if (found.length === 0) test("the taller picture", { skip: "no verified Castle of Illusion ROM found" }, () => {});

for (const release of found)
  for (const pal of [false, true])
    for (const [room, place, byLine] of ROOMS)
      test(`${release.name}, ${pal ? 50 : 60} Hz, ${place}: every line of the console's picture is in the wide one`, () => {
        const lines = pal ? 240 : 224;
        const plain = inRoom(release, room, pal);
        const wides = SIZES.flatMap(([width, height]) =>
          [true, false].map((edges) => {
            const game = inRoom(release, room, pal);
            const view = wideView(game);
            view.viewWidth = width;
            view.viewHeight = height;
            view.panelsAtEdges = edges;
            return { game, view, width, height, edges, compared: 0 };
          }),
        );
        for (let f = 0; f < 130; f++) {
          const buttons = f < 50 ? "" : f < 100 ? "Right" : "Left";
          run(plain, 1, buttons);
          const own = wideRenderer(plain)!;
          assert.deepEqual([own.outWidth, own.outHeight], [320, lines]);
          for (const w of wides) {
            w.view.beforeFrame();
            run(w.game, 1, buttons);
            assert.equal(Buffer.compare(w.game.ram, plain.ram), 0, `frame ${f}: work RAM differs`);
            const r = wideRenderer(w.game)!;
            if (!r.mapDrawn) continue;
            w.compared++;
            const where = `${w.width}x${w.height}, bar ${w.edges ? "at the edges" : "in the middle"}, frame ${f}`;
            const same = (y: number, from: number, to: number, row: number, column: number) => {
              for (let x = from; x < to; x++)
                if (r.pixels[row * r.outWidth + column + x - from] !== own.pixels[y * 320 + x])
                  assert.fail(`${where}: line ${y}, column ${x}`);
            };
            for (let y = 0; y < lines; y++) {
              if (y < FIELD || !w.edges) {
                same(y, 0, 320, r.top + y, r.left);
                // Nothing has a true place beside the bar in a room the game scrolls line by line.
                if (byLine && y >= FIELD)
                  for (let x = 0; x < r.outWidth; x++)
                    if ((x < r.left || x >= r.left + 320) && r.pixels[(r.top + y) * r.outWidth + x] & 0xffffff)
                      assert.fail(`${where}: line ${y} beside the bar`);
                continue;
              }
              // The bar's lines moved: the left half in the left corner, the right half in the right one, every line
              // in its order and the console's last line on the picture's last.
              const row = r.outHeight - lines + y;
              same(y, 0, HALF, row, 0);
              same(y, HALF, 320, row, r.outWidth - HALF);
              if (!byLine) continue;
              // Nor between its halves.
              for (let x = HALF; x < r.outWidth - HALF; x++)
                assert.equal(r.pixels[row * r.outWidth + x] & 0xffffff, 0, `${where}: line ${y} between the halves`);
            }
            assert.deepEqual([r.outWidth, r.outHeight], [w.width, w.height], where);
          }
        }
        for (const w of wides) assert.ok(w.compared > 60, `${w.width}x${w.height}: ${w.compared} wide frames`);
      });
