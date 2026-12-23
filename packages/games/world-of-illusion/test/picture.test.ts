// World of Illusion's wide picture against the same play without it, on the local ROMs (skipped
// without them): the console's own part is the same on every line, on every console the cartridge
// runs on, the game's memory is the same, and a message window does not end the wide view.
// Spoilers: rooms are named by stage.

import { test } from "node:test";
import assert from "node:assert/strict";
import { wideRenderer } from "../../../wideview/render.ts";
import { wideView } from "../wideview.ts";
import { inRoom, releases, run } from "./twin.ts";

const found = releases();
if (found.length === 0) test("the console's part of the wide picture", { skip: "no verified World of Illusion ROM found" }, () => {});

/** The lines the status display may stand on, in the console's picture and where it has been moved to. */
const inDisplay = (y: number) => y < 28;

for (const release of found)
  for (const [hz, version] of release.consoles)
    test(`${release.name}, ${hz} Hz: the console's own picture is the middle of the wide one, on every line`, () => {
      const plain = inRoom(release, 1, 2, 1, version);
      const wides = [
        { size: [480, 224], edges: true },
        { size: [480, 270], edges: true },
        { size: [480, 270], edges: false },
        { size: [640, 360], edges: false },
      ].map(({ size, edges }) => {
        const game = inRoom(release, 1, 2, 1, version);
        const view = wideView(game);
        [view.viewWidth, view.viewHeight] = size;
        view.panelsAtEdges = edges;
        return { game, view, edges, compared: 0 };
      });
      for (let f = 0; f < 200; f++) {
        const buttons = f < 50 ? "" : (f < 130 ? "Right" : "Left") + (f % 60 > 40 ? "+C" : "");
        run(plain, 1, buttons);
        const own = wideRenderer(plain)!;
        assert.deepEqual([own.outWidth, own.outHeight], [320, 224]);
        for (const w of wides) {
          w.view.beforeFrame();
          run(w.game, 1, buttons);
          assert.equal(Buffer.compare(w.game.ram, plain.ram), 0, `frame ${f}: work RAM differs`);
          const r = wideRenderer(w.game)!;
          if (!r.mapDrawn) continue;
          assert.deepEqual(
            [r.outWidth, r.outHeight, r.top, r.bottom],
            [w.view.viewWidth, w.view.viewHeight, (w.view.viewHeight - 224) / 2, (w.view.viewHeight - 224) / 2],
          );
          w.compared++;
          for (let y = 0; y < 224; y++)
            for (let x = 0; x < 320; x++)
              if (r.pixels[(r.top + y) * r.outWidth + r.left + x] !== own.pixels[y * 320 + x] && !(w.edges && inDisplay(y)))
                assert.fail(`${r.outWidth}x${r.outHeight}, frame ${f}: line ${y}, column ${x}`);
        }
      }
      for (const w of wides) assert.ok(w.compared > 100, `${w.compared} wide frames`);
    });

for (const release of found)
  test(`${release.name}: a message in a window leaves the wide picture its size`, () => {
    const g = inRoom(release, 5, 0);
    const view = wideView(g);
    view.viewWidth = 480;
    view.viewHeight = 270;
    let message = 0;
    for (let f = 0; f < 440; f++) {
      view.beforeFrame();
      run(g, 1, f < 50 ? "" : `Right${f % 90 > 60 ? "+C" : ""}`);
      // The window's upper left corner, anywhere on plane A.
      let open = false;
      for (let at = 0xc000; at < 0xd000; at += 2) open ||= g.vdp.vram[at] === 0x80 && g.vdp.vram[at + 1] === 0x30;
      if (open) message++;
      if (f > 100) assert.equal(view.scene, "act", `frame ${f}`);
    }
    assert.ok(message > 10, `the message was open on ${message} frames`);
  });

for (const release of found)
  test(`${release.name}: a sea bed of one screen keeps the console's size, and the wide sea next to it does not`, () => {
    for (const [entry, scene] of [
      [6, "console"],
      [9, "console"],
      [10, "console"],
      [7, "act"],
    ] as const) {
      const g = inRoom(release, 3, entry);
      const view = wideView(g);
      view.viewWidth = 480;
      view.viewHeight = 270;
      for (let f = 0; f < 80; f++) {
        view.beforeFrame();
        run(g, 1);
      }
      assert.equal(view.scene, scene, `room ${entry}`);
    }
  });
