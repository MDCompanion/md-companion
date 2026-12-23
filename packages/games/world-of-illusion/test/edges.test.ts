// World of Illusion's objects at the edges of the wide picture, frame after frame, on the local
// ROMs (skipped without them): nothing the game would draw there is missing, and what the level
// holds next stands in its place before the game starts it. Spoilers: rooms are named by stage.

import { test } from "node:test";
import assert from "node:assert/strict";
import { u16 } from "../../shared/bytes.ts";
import { cellEntry, wideView } from "../wideview.ts";
import { Twins, inRoom, past, releases, run, table } from "./twin.ts";
import type { Piece } from "./twin.ts";

const found = releases();
if (found.length === 0) test("objects at the edges", { skip: "no verified World of Illusion ROM found" }, () => {});

/** Still, to the right with a jump now and then, and back. */
const walk = (frame: number, there: number) => (frame < 50 ? "" : (frame < 50 + there ? "Right" : "Left") + (frame % 90 > 60 ? "+C" : ""));

// Stage 1's second forest as Mickey, and Donald on the storm cliffs, where a bolt strikes him.
const SIZES = [
  [480, 224, 1, 3, 1, 170],
  [480, 270, 1, 3, 1, 170],
  [400, 300, 1, 3, 1, 170],
  [640, 360, 1, 3, 1, 170],
  [480, 270, 2, 1, 0, 400],
] as const;

for (const release of found) {
  for (const [viewWidth, viewHeight, stage, entry, player, there] of SIZES)
    test(`${release.name}, ${viewWidth}x${viewHeight}, room ${stage}.${entry}: every piece past the console's picture is in ours, once`, () => {
      const twins = new Twins(release, inRoom(release, stage, entry, player), viewWidth, viewHeight);
      let outside = 0;
      let below = 0;
      let run = 0;
      let longest = 0;
      for (let f = 0; f < 50 + there * 2; f++) {
        twins.step(walk(f, there));
        if (twins.view.scene !== "act" || !twins.finished) continue;
        const own = table(twins.game).map(String);
        const extras = twins.extras().map(String);
        const shown = new Set([...own, ...extras]);
        const all = table(twins.all).filter((p) => twins.onPicture(p));
        for (const p of all) assert.ok(shown.has(String(p)), `frame ${f}: ${p} is missing`);
        for (const p of extras) assert.ok(!own.includes(p), `frame ${f}: ${p} is there twice`);
        const far = all.filter(past);
        outside += far.length;
        const low = far.filter((p) => p[1] >= 224).length;
        below += low;
        run = far.length ? run + 1 : 0;
        longest = Math.max(longest, run);
      }
      assert.ok(outside > 100 && longest >= 30, `${outside} pieces past the edge, ${longest} frames in a row`);
      if (viewHeight > 224 && stage === 1) assert.ok(below > 20, `${below} pieces under line 223`);
    });

  // Walking left, the game starts a thing only as its square touches the console's left edge; walking right,
  // some start inside a picture wider than twice the console's, and some stand a little left of the
  // square that holds them.
  for (const [name, stage, entry, there, frames, viewWidth, left] of [
    ["back to the left", 1, 3, 400, 850, 480, true],
    ["to the right", 1, 0, 170, 390, 640, false],
    ["short of their square", 4, 12, 760, 810, 480, false],
  ] as const) {
    // The Japanese room's presents stop this walk before it gets there.
    if (stage === 4 && release.name === "Japan") continue;
    test(`${release.name}, ${name}: things stand in their places before the game starts them`, () => {
      const twins = new Twins(release, inRoom(release, stage, entry), viewWidth, 270);
      const { ram } = twins.game;
      const place = (p: Piece) => `${p[0] + twins.cameraX},${p[1] + twins.cameraY},${p[2]},${p[3]}`;
      const waited = new Map<number, number>();
      let before = new Set<string>();
      let known = new Set<number>();
      let seen = 0;
      for (let f = 0; f < frames; f++) {
        // The objects of the picture about to be shown, by their line of the level's list.
        const lines = new Map<number, number>();
        for (let a = 0x9000; a < 0x9c00; a += 64) if (u16(ram, a) && u16(ram, a + 0x2e)) lines.set(u16(ram, a + 0x2e), a);
        twins.step(walk(f, there));
        const everything = [...table(twins.game), ...twins.extras()];
        const now = new Set(everything.map(place));
        if (twins.view.scene === "act" && before.size && twins.finished) {
          const truth = new Set(table(twins.all).map(String));
          const waiting = twins.extras().filter((p) => !truth.has(String(p)));
          for (const p of waiting) {
            assert.ok(p[0] < 0 || p[0] > 304 || p[1] <= -32 || p[1] >= 224, `frame ${f}: ${p} waits in the console's own picture`);
            waited.set(p[2] * 65536 + p[3], (waited.get(p[2] * 65536 + p[3]) ?? 0) + 1);
          }
          if ([...lines.keys()].some((l) => !known.has(l))) {
            // Something has just started: all of it that shows was there in the last picture.
            const fresh = table(twins.all).filter((p) => twins.onPicture(p) && past(p) && (left ? p[0] < 0 : p[0] > 320));
            const inside = fresh.filter((p) => (left ? p[0] > 8 - (viewWidth - 320) / 2 : p[0] < 320 + (viewWidth - 320) / 2 - 24));
            for (const p of inside) assert.ok(before.has(place(p)) || moved(before, p, twins), `frame ${f}: ${p} appears out of nothing`);
            if (inside.length) seen++;
          }
        }
        known = new Set(lines.keys());
        before = twins.view.scene === "act" ? now : new Set();
      }
      assert.ok(seen > 0, "nothing started inside the wide picture");
      assert.ok(Math.max(0, ...waited.values()) >= 30, `waited ${Math.max(0, ...waited.values())} frames`);
    });
  }
}

// The first room up to the seesaw, which throws Mickey high: frames and what is held.
const CLIMB =
  "312 Right,4 B,30,4 B,30,57 Right,4 B,30,4 B,30,29 Right,4 B,26,4 B,26,4 B,26,636 Right,4 B,26,64 Right," +
  "8 Down,40 Down+C,60,387 Right,26 Right+C,18 Right,130";

for (const release of found)
  test(`${release.name}: the leaves in front stay whole below the picture while the camera climbs`, () => {
    const game = inRoom(release, 1, 0);
    const view = wideView(game);
    view.viewWidth = 480;
    view.viewHeight = 270;
    const { map } = view;
    let climbed = 0;
    let y = 0;
    for (const [frames, held = ""] of CLIMB.split(",").map((move) => move.split(" ")))
      for (let f = 0; f < Number(frames); f++) {
        view.beforeFrame();
        run(game, 1, held);
        const camera = map.originY[1];
        if (view.scene === "act" && camera < y) {
          climbed++;
          // A row of the background holds only cells of that row of the game's own layout.
          for (let row = (camera + 231) >> 3; row <= (camera + 246) >> 3 && row < map.backgroundRows; row++) {
            const cells = new Set(Array.from({ length: map.backgroundColumns }, (_, x) => cellEntry(game.ram, 1, x, row)));
            for (let x = 0; x < 60; x++) {
              const cell = map.tile(1, (map.originX[1] >> 3) - 10 + x, row);
              assert.ok(cells.has(cell), `camera at ${camera}: row ${row} shows ${cell.toString(16)}, another row's`);
            }
          }
        }
        y = camera;
      }
    assert.ok(climbed >= 30, `the camera climbed for ${climbed} frames`);
  });

/** Whether a piece of this shape was within a few pixels: a walker's step between two pictures. */
function moved(before: ReadonlySet<string>, p: Piece, twins: Twins): boolean {
  return [...before].some((s) => {
    const [x, y, size] = s.split(",").map(Number);
    return size === p[2] && Math.abs(x - p[0] - twins.cameraX) <= 8 && Math.abs(y - p[1] - twins.cameraY) <= 8;
  });
}
