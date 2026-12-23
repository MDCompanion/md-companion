// Golden Axe III's sides where the stage map alone does not say what is there: a backdrop that moves
// by itself, the wagon in Stage 1 and the place it leaves, and a spell. Played by buttons from
// power-on, one player, on the verified copy (skipped without it). Spoilers: it plays Stage 1.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16 } from "../../shared/bytes.ts";
import { wideView } from "../wideview.ts";

/** Frames, then the buttons held: S Start, R L U D the pad, A B C. Stage 1 to just after the wagon. */
const WAGON = `
240 10S 90 10S 90 10S 90 10S 90 10S 90 10S 91 8R 3C 3 48R 3C 3 48R 3C 3 48R 3C 3 48R 3C 3 48R 3C 3 48R 3C 3 36UR 8LB
13 4LC 10D 8L 16R 4LB 9L 4B 20U 12UR 4U 4R 4RB 4 6L 6 4R 3 14R 4RB 16 4R 3 14R 4RB 16 4BC 20 4BC 20 4BC 26 16UR 8U 4UR
16U 12R 4RB 4 4RB 4 4RB 4 4RB 4 4RB 4 4RB 4 4RB 4 6L 12 8DL 40L 4LB 4 4LB 4 4LB 4 4LB 4 16UR 76R 4RB 4 4RB 4 24R 60D
50R 68U 4B 4 4B 4 4B 4 4RB 4 4RB 4 4RB 4 4RC 12R 4DB 16 4LC 12L 4DB 16 28D 4LB 4 4LB 4 4LB 4 4LB 4 56D 24U 4L 3 14L
4LB 16 4L 3 14L 4LB 16 4R 3 14R 4RB 16 60D 50R 60U 74R 3C 3 48R 3C 3 48R 3C 3 48R 3C 3 48R 3C 3 48R 3C 3 48R 3C 3 24R
56L 4R 3 16R 4RC 36R 4C 20 4C 20 4C 20 4C 20 4C 20 4C 20 60U 50R 12U 4RB 4 20U 4RB 4 4RB 4 4RB 4 4RB 4 4B 4 4B 4 4B 4
4RB 4 4RB 4 8R 4RC 48R 4RC 88R 4RB 4 32DL 4D 12DL 4D 4DL 8D 8L 4LB 4 4LB 4 4LB 4 4LB 4 4LB 4 4LB 4 4LB 4 6R 18 18R 13D
17L 19U 4RB 16L 4BC 20 4BC 20 4BC 20 12D 4LB 4 4LB 4 4LB 4 4LB 4 4LB 4 4LB 4 4LB 4 4LB 4 4LB 4 4LB 4 4LB 4 4LB 4 4LB
20 4R 3 14R 4RB 16 60U 50R 60D 74R 3C 3 48R 3C 3 8R 24UR 12R 4RB 4 4RB 4 4RB 4 4RB 4 4RB 4 4RB 4 4R 3 14R 4RB 16 4R 3
14R 4RB 16 56U 12D 8R 4RB 4 4RB 4 4RB 4 4RB 4 4RB 4 4RB 4 4RB 4 4B 4 4B 4 4RB 4 4RB 4 48R 8DL 8L 56D 4L 4LB 4 4LB 4
4LB 4 4LB 4 4LB 4 4LB 4 4LB 4 56U 8UR 4U 4R 4RB 4 32R 4BC 20 4BC 20 4BC 20 4R 3 14R 4RB 16 4R 3 14R 4RB 16 40R 4RB 4
12R 3 16R 4RC 36R 4RC 12R 4DB 16 4RC 12R 4DB 16 56L 8R 4RC 48R 4RC 72R 3C 3 48R 3C 3 48R 3C 3 48R 3C 3 48R 3C 3 48R 3C
3 8R 60U 90R 3C 3 48R 3C 3 24R 12RB 9R 4LB 4B 4LB 8D 12L 24U 4RB 8L 4RC 4R 3 14R 4RB 16 4R 3 14R 4RB 16 4UR 12U 8R 4RB
4 4RB 4 4RB 4 4RB 4 4RB 4 4RB 4 32D 4LB 4 4LB 4 4LB 4 4LB 4 4LB 4 4LB 4 4LB 4 4LB 4 4LB 4 4L 4LB 4 4LB 4 4LB 4 4LB 4
4LB 4 4LB 4 9D 24L 15 18R 4B 5 4B 5 4B 5 4B 5 4B 5 4B 5 4B 5 32U 4RC 14R 4RB 20 4B 4 4LB 4 4LB 4 4LB 4 24L 8R 4RC 48R
4RC 40R 4LC 14L 4LB 20 32U 4RC 14R 4RB 20 56UR 8R 4RB 4 4RB 4 4RB 4 4RB 4 16R 62U 8R 3C 3 40R 48D 4B 4 4B 4 4B 4 4B 4
4B 4 4B 4 4B 4 48L 4LB 4 4LB 4 4LB 20 4L 3 14L 4LB 16 4A 56 4L 3 14L 4LB 16 4L 3 14L 4LB 16 4L 3 14L 4LB 16 4L 3 14L
4LB 16 4L 3 14L 4LB 16 4L 3 14L 4LB 76 56R 60D 58R 4RC 48R 4RC 44R 3 14R 4RB 16 4R 3 14R 4RB 16 44R 4RB 4 4RB 4 4RB 4
4RB 4 4RB 4 4RB 4 4RB 4 4B 4 4B 4 4B 5 4B 5 4B 5 4B 5 4B 5 4B 5 4B 5 4RC 14R 4RB 20 4RC 14R 4RB 20 4RB 4 4RB 4 4RB 4
28R 4RB 4 17U 4RC 17L 9R 4RC 18U 4LC 8RC 4LB 20L 8R 3C 3 48R 3C 3 40R 4RC 48R 4RC 40R 60D 66R 3C 3 48R 3C 3 48R 3C 3
40R 16DR 12D 4R 3 14R 4RB 16 12D 4R 3 14R 4RB 16 8R 3C 3 16DR 56R 4RB 4 4RB 4 4RB 4 4RB 4 4RB 4 4RB 4 4RB 4 4B 4 4B 4
4RB 4 4RB 4 1R
`;
const NAMES: Record<string, string> = { S: "Start", R: "Right", L: "Left", U: "Up", D: "Down", A: "A", B: "B", C: "C" };
/** The game's spell step, and plane B's record. */
const SPELL_STEP = 0xdc4a;
const REC_B = 0xdcba;

function start() {
  const copy = findGames().find((g) => g.known.game.id === "golden-axe-3" && g.identity.support === "supported");
  if (!copy) return null;
  const g = new Genesis(cartridgeImage(new Uint8Array(readFileSync(copy.path))), { sound: true, version: 0x20, render: drawWide });
  const view = wideView(g);
  view.viewWidth = 480;
  let frame = 0;
  const play = (buttons: string, each: (frame: number) => void) => {
    for (const step of buttons.trim().split(/\s+/)) {
      const [, count, held] = /^(\d+)(\w*)$/.exec(step)!;
      g.setButtons(0, buttonMask([...held].map((c) => NAMES[c]).join("+")));
      for (let i = 0; i < Number(count); i++) {
        view.beforeFrame();
        g.runFrame();
        each(frame++);
      }
    }
  };
  return { g, view, renderer: wideRenderer(g)!, play };
}

/** Plane B's entry at a cell of the world, straight from video memory. */
const planeB = (g: Genesis, x: number, y: number) => u16(g.vdp.vram, 0xe000 + 128 * (y & 31) + 2 * (x & 63));

test("Stage 1: the sides stay lit past the wagon, and its backdrop goes on over them", (t) => {
  const s = start();
  if (!s) return t.skip("no verified Golden Axe III ROM found");
  const { g, view, renderer, play } = s;
  let looked = 0;
  play(WAGON, (frame) => {
    // The wagon rolls from here; about frame 9220 the game moves the ground on to another part of its map.
    if (frame < 5760) return;
    assert.equal(renderer.outWidth, 480, "wide at frame " + frame);
    assert.equal(renderer.mapDrawn, true, "sides drawn at frame " + frame);
    if (frame % 500) return;
    // The game never redraws this backdrop, so the plane is all of it, however far it has rolled.
    const left = (u16(g.ram, REC_B + 10) - 256) >> 3;
    for (let y = 0; y < 28; y++)
      for (let x = left - 10; x < left + 50; x++)
        assert.equal(view.tile(1, x, y), planeB(g, x, y), `cell ${x - left}, ${y} at frame ${frame}`);
    looked++;
  });
  assert.ok(looked >= 7);
  assert.ok(u16(g.ram, REC_B + 10) > 16 * 160 + 256, "the backdrop has rolled past the width of its map");
});

for (const [hero, pick] of [
  ["first", ""],
  ["second", "4R 30 "],
])
  test(`A spell of the ${hero} hero: the sides go dark with the backdrop, and the ground stays`, (t) => {
    const s = start();
    if (!s) return t.skip("no verified Golden Axe III ROM found");
    const { g, renderer, play } = s;
    const title = "240 10S 90 10S 90 10S 90 10S 90 " + pick + "10S 90 10S 90 120 " + "4C 30 ".repeat(12);
    let spell = 0;
    play(title + "200R 6A 420", () => {
      const step = g.ram[SPELL_STEP];
      if (step) assert.equal(renderer.mapDrawn, true, "sides drawn at step " + step);
      if (step !== 6) return;
      spell++;
      const lit = (y0: number, y1: number) => {
        let n = 0;
        for (let y = y0; y < y1; y++)
          for (let x = 0; x < 480; x++) if ((x < 80 || x >= 400) && renderer.pixels[y * 480 + x] & 0xffffff) n++;
        return n;
      };
      // Above the ground there is the backdrop, which the game has emptied, and at most a fighter or a piece of the spell.
      assert.ok(lit(48, 80) < 1500);
      assert.ok(lit(144, 216) > 9000);
    });
    assert.ok(spell > 60, "frames of the spell: " + spell);
  });
