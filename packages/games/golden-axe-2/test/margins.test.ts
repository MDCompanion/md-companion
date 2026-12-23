// Spoilers: the stage select. Golden Axe II's margins at the moments where they once went wrong,
// reached by buttons from power-on on every supported copy (skipped without one). A second machine
// plays the same buttons with the console's own picture.

import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { game } from "../module.ts";
import { WORLD_X, inPlay, wideView } from "../wideview.ts";

function start(rom: Uint8Array) {
  const g = new Genesis(rom, { sound: true, render: drawWide });
  const plain = new Genesis(rom, { sound: true, render: true });
  const view = wideView(g);
  view.viewWidth = 480;
  const renderer = wideRenderer(g)!;
  const run = (n: number, buttons = "", each?: (frame: number) => void) => {
    for (const m of [g, plain]) m.setButtons(0, buttonMask(buttons));
    for (let i = 0; i < n; i++) {
      view.beforeFrame();
      g.runFrame();
      plain.runFrame();
      assert.ok(Buffer.compare(g.ram, plain.ram) === 0, "the game's memory is the console's");
      each?.(i);
    }
  };
  /** Pixels that are not black in columns `from` to `to` of a line. */
  const lit = (y: number, from: number, to: number) => {
    let n = 0;
    for (let x = from; x < to; x++) if (renderer.pixels[y * 480 + x] & 0xffffff) n++;
    return n;
  };
  return { g, view, renderer, run, lit };
}

function onEveryCopy(t: TestContext, play: (rom: Uint8Array) => void) {
  const entries = findGames().filter((e) => e.known.game.id === game.id);
  const copies = entries.flatMap((e) => e.copies ?? []).filter((c) => c.identity.support === "supported");
  if (copies.length === 0) return t.skip("no verified Golden Axe II ROM found");
  for (const copy of copies) play(cartridgeImage(new Uint8Array(readFileSync(copy.path))));
}

test("verified ROM: the sides stay lit while the dwarf's spell shakes Stage 1", (t) =>
  onEveryCopy(t, (rom) => {
    const { g, renderer, run, lit } = start(rom);
    run(360);
    for (let i = 0; i < 5; i++) {
      run(10, "Start");
      run(80);
    }
    run(6, "Right");
    run(24);
    run(10, "Start");
    run(330);
    run(6, "Start");
    run(350); // he walks in first
    assert.equal(g.ram[0x882], 1, "one magic book in hand");
    assert.ok(renderer.mapDrawn, "the sides are drawn before the spell");
    let above = 0;
    let below = 0;
    let dark = 0;
    let blackLines = 0;
    const spell = () => {
      if (!inPlay(g) || !renderer.mapDrawn) dark++;
      // Shaken a pixel up or down, the first or last line lies past the map's own rows.
      const y = g.vdp.vsram[0] & 0x3ff;
      if (y === 0x3ff) {
        above++;
        if (!lit(0, 400, 480)) blackLines++;
      } else if (y === 1) {
        below++;
        if (!lit(223, 400, 480)) blackLines++;
      }
    };
    run(6, "A", spell);
    run(400, "", spell);
    assert.equal(g.ram[0x882], 0, "the spell was cast");
    assert.ok(above > 50 && below > 50, `the picture shook both ways (${above}, ${below})`);
    assert.equal(dark, 0, "frames with black sides");
    assert.equal(blackLines, 0, "black lines at the top or bottom of a side");
  }));

/** The options' own stage select, then one-player Normal mode. */
function selectStage(run: (n: number, buttons?: string) => void, stage: number) {
  const tap = (buttons: string, n = 22) => {
    run(5, "A+" + buttons);
    run(n, "A");
  };
  run(360);
  run(6, "A+B+C+Start");
  run(320, "A");
  tap("Start+B+C", 90);
  tap("Up");
  tap("B+C", 100);
  tap("Up");
  tap("B", 120);
  tap("B+C", 120);
  tap("B+C", 100);
  tap("Up+B+C+Start", 180);
  run(10);
  for (let i = 1; i < stage; i++) {
    run(4, "A");
    run(5);
  }
  run(5, "Start");
  run(350);
}

test("verified ROM: Stage 4's lava goes on past the console's picture", (t) =>
  onEveryCopy(t, (rom) => {
    const { g, renderer, run } = start(rom);
    selectStage(run, 4);
    run(380, "Right");
    assert.ok(renderer.mapDrawn, "the sides are drawn");
    assert.ok(((g.ram[WORLD_X] << 8) | g.ram[WORLD_X + 1]) - 160 >= 40, "the first opening in the cave wall is beside the picture");
    // The rock is dark red. Only the lava behind it is yellow.
    let lava = 0;
    for (let y = 40; y < 180; y++)
      for (let x = 400; x < 480; x++) {
        const p = renderer.pixels[y * 480 + x];
        if ((p & 0xff) > 200 && ((p >> 8) & 0xff) > 90) lava++;
      }
    assert.ok(lava > 300, `lava in the right side (${lava} px)`);
  }));

test("verified ROM: the continue prompt's credits stay in one piece at the edges", (t) =>
  onEveryCopy(t, (rom) => {
    // Two players stand about until the second has lost every life. Played without a picture, then shown wide.
    const pads = new Genesis(rom, { sound: true });
    const press = (n: number, one = "", two = "") => {
      pads.setButtons(0, buttonMask(one));
      pads.setButtons(1, buttonMask(two));
      for (let i = 0; i < n; i++) pads.runFrame();
    };
    press(360);
    for (let i = 0; i < 3; i++) {
      press(10, "Start");
      press(80);
    }
    press(6, "Down");
    press(20);
    for (let i = 0; i < 2; i++) {
      press(10, "Start");
      press(80);
    }
    press(10, "Start", "Start");
    press(80);
    press(6, "", "Right");
    press(240);
    press(10, "Start", "Start");
    press(400);
    const second = () => pads.ram[0x924] + pads.ram[0x8e2];
    assert.equal(second(), 6, "the second player has three lives and three bars");
    for (let i = 0; i < 200 && second() > 0; i++) press(50, i % 12 < 3 ? "Right" : "", i % 12 < 3 ? "Right" : "");
    press(200);
    assert.ok(pads.ram[0x880] > 0 && second() === 0, "only the second player is asked to go on");

    const g = new Genesis(rom, { sound: true, render: drawWide });
    g.restore(pads.snapshot());
    const view = wideView(g);
    view.viewWidth = 480;
    const picture = (edges: boolean) => {
      const before = g.snapshot();
      view.panelsAtEdges = edges;
      view.beforeFrame();
      g.runFrame();
      const pixels = wideRenderer(g)!.pixels.slice();
      g.restore(before);
      return pixels;
    };
    for (let i = 0; i < 60; i++) {
      view.beforeFrame();
      g.runFrame();
    }
    const middle = picture(false);
    const edges = picture(true);
    // The credits line is in cells 15 to 23 of the console's picture, which starts at column 80.
    const white = (pixels: Uint32Array, x: number, y: number) => (pixels[y * 480 + x] & 0xffffff) === 0xeeeeee;
    let letters = 0;
    let moved = 0;
    for (let y = 192; y < 200; y++)
      for (let x = 120; x < 192; x++) {
        if (!white(middle, x + 80, y)) continue;
        letters++;
        if (white(edges, x, y)) moved++;
      }
    assert.ok(letters > 60, `the credits line is up (${letters} px)`);
    assert.equal(moved, letters, "all of it went to the left edge");
  }));
