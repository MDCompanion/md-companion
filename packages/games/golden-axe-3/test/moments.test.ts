// Golden Axe III's sides at moments of their own: a state loaded, or time taken back, in the middle
// of a spell; the wagon's wheels and cloth; 6A before and after a spell; and pictures taller than the
// console's. Played by buttons from power-on, or by the game's own stage select, one player, on the
// verified copy (skipped without it). Spoilers.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import { decodeState, encodeState } from "../../../machine/src/state.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { drawWide, wideRenderer } from "../../../wideview/render.ts";
import { findGames } from "../../library.ts";
import { cartridgeImage } from "../../romfile.ts";
import { u16 } from "../../shared/bytes.ts";
import { wideView } from "../wideview.ts";

/** Frames, then the buttons held: S Start, R L U D the pad, A B C. Stage 1 until the wagon is in the picture. */
const TO_WAGON = `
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
4 4RB 4 4RB 4 4RB 4 4RB 4 4RB 4 23D
`;
const NAMES: Record<string, string> = { S: "Start", R: "Right", L: "Left", U: "Up", D: "Down", A: "A", B: "B", C: "C" };
/** The game's spell step, and plane B's record. */
const SPELL_STEP = 0xdc4a;
const copy = findGames().find((g) => g.known.game.id === "golden-axe-3" && g.identity.support === "supported");
const skip = copy ? false : "no verified Golden Axe III ROM found";
const rom = copy ? cartridgeImage(new Uint8Array(readFileSync(copy.path))) : new Uint8Array(0);

/** Buttons for every frame of a list. */
function frames(list: string): string[] {
  return list
    .trim()
    .split(/\s+/)
    .flatMap((step) => {
      const [, count, held] = /^(\d+)(\w*)$/.exec(step)!;
      return Array<string>(Number(count)).fill([...held].map((c) => NAMES[c]).join("+"));
    });
}

/** One player and the hero `right` places along, in Stage 1; then a spell. */
const spellBy = (right: number) =>
  "240 10S 90 10S 90 10S 90 10S 90 " + "4R 30 ".repeat(right) + "10S 90 10S 90 120 " + "4C 30 ".repeat(12) + "200R 6A 420";

/** The game's own stage select: how far down the list, then into the stage. */
const stage = (down: number) =>
  "240 " + "2S 98 ".repeat(4) + "60 " + "1A 1 ".repeat(4) + "1S 1 " + "1C 1 ".repeat(6) + "160 " + "2D 4 ".repeat(down) + "2S 420 ";

function session(width: number, height: number) {
  const g = new Genesis(rom, { sound: true, version: 0x20, render: drawWide });
  const view = wideView(g);
  view.viewWidth = width;
  view.viewHeight = height;
  const renderer = wideRenderer(g)!;
  const step = (buttons: string) => {
    g.setButtons(0, buttonMask(buttons));
    view.beforeFrame();
    g.runFrame();
  };
  const load = (state: Uint8Array) => g.restore(decodeState(state) as MachineState);
  return { g, view, renderer, step, load, save: () => encodeState(g.snapshot()) };
}

/** Cells of the visible rows, counted from the screen's left, where the view's backdrop is not what plane B holds. */
function backdropWrong(s: ReturnType<typeof session>, from: number, to: number): number {
  const { vdp } = s.g;
  // The place nearest to the view's that fits the chip's scroll. The view last drew the bottom line, and a spell gives each line its own.
  const near = (at: number, scroll: number, page: number) => at + ((((scroll - at) % page) + 1.5 * page) % page) - page / 2;
  const left = near(s.view.originX[1], -u16(vdp.vram, ((vdp.reg[13] & 0x3f) << 10) + 4 * 223 + 2), 512) >> 3;
  const top = near(s.view.originY[1], vdp.vsram[1], 256) >> 3;
  let wrong = 0;
  for (let y = top; y < top + 28; y++)
    for (let x = left + from; x < left + to; x++)
      if (s.view.tile(1, x, y) !== u16(vdp.vram, 0xe000 + 128 * (y & 31) + 2 * (x & 63))) wrong++;
  return wrong;
}

test("a state loaded, or time taken back, during a spell shows the sides as they were", { skip }, () => {
  const keys = frames(spellBy(0));
  const END = 1960;
  const s = session(480, 270);
  const seen = new Map<number, Uint32Array>();
  const states = new Map<number, Uint8Array>();
  for (let f = 0; f <= END; f++) {
    s.step(keys[f]);
    if (f < 1600) continue;
    seen.set(f, s.renderer.pixels.slice(0, 480 * 270));
    if (f <= 1660 || f === 1780 || f === 1824 || f === 1829) states.set(f, s.save());
  }
  const same = (r: typeof s.renderer, f: number) => {
    const was = seen.get(f)!;
    return was.every((p, i) => ((p ^ r.pixels[i]) & 0xffffff) === 0);
  };
  for (let f = 1660; f > 1610; f--) {
    s.load(states.get(f - 1)!);
    s.step(keys[f]);
    assert.ok(same(s.renderer, f), "taken back to frame " + f);
  }
  const elsewhere = session(480, 270);
  for (const k of frames(stage(1))) elsewhere.step(k);
  assert.equal(elsewhere.renderer.outWidth, 480);
  const away = elsewhere.save();
  // While the game is redrawing the planes a load may show black sides, a few frames at most; after that nothing differs.
  for (const [name, at] of [
    ["new", 1780],
    ["used", 1605],
    ["used", 1824],
    ["used", 1829],
  ] as const) {
    const m = name === "new" ? session(480, 270) : elsewhere;
    if (m === elsewhere) {
      m.load(away);
      for (let i = 0; i < 60; i++) m.step("");
      assert.equal(m.renderer.mapDrawn, true);
    }
    m.load(states.get(at)!);
    const wrong: number[] = [];
    for (let f = at + 1; f <= END; f++) {
      m.step(keys[f]);
      if (m.renderer.outWidth === 480 && !same(m.renderer, f)) wrong.push(f);
    }
    assert.equal(m.renderer.outWidth, 480);
    assert.ok(wrong.length <= 8, `${name} view, loaded at ${at}: ${wrong.length} frames differ, ${wrong[0]} to ${wrong.at(-1)}`);
  }
});

test("the wagon's wheels and cloth move in the sides as the game moves them", { skip }, () => {
  const s = session(480, 224);
  let looked = 0;
  let wrongFrames = 0;
  let moving = 0;
  frames(TO_WAGON).forEach((k, f) => {
    s.step(k);
    if (f < 6100) return;
    looked++;
    const left = s.view.originX[0] >> 3;
    let wrong = 0;
    for (let y = 1; y < 28; y++)
      for (let x = left + 41; x < left + 50; x++) {
        const plane = u16(s.g.vdp.vram, 0xc000 + 128 * y + 2 * (x & 63));
        if (s.view.tile(0, x, y) !== plane) wrong++;
        // The second picture of a wheel.
        if ((plane & 0x7ff) >= 0xc7 && (plane & 0x7ff) <= 0xe0) moving++;
      }
    if (wrong) wrongFrames++;
  });
  assert.ok(moving > 500, "cells of a turned wheel seen in the side: " + moving);
  // The game now and then redraws a wheel after the picture has begun: the side shows that one frame later.
  assert.ok(wrongFrames * 20 < looked, `${wrongFrames} of ${looked} frames differ`);
});

test("6A: no stray tiles past the backdrop, and it goes on right after a spell has moved it", { skip }, () => {
  const s = session(640, 360);
  for (const k of frames(stage(9))) s.step(k);
  assert.equal(s.renderer.mapDrawn, true);
  const left = s.view.originX[1] >> 3;
  for (let y = 22; y < 28; y++)
    for (let x = left - 20; x < left + 60; x++) assert.equal(s.view.tile(1, x, y) >> 15, 0, `cell ${x - left}, ${y}`);
  for (const k of frames("330R")) s.step(k);
  const scrolled = s.view.originX[1];
  assert.ok(scrolled >= 16, "the backdrop has scrolled " + scrolled);
  let steps = 0;
  // A fighter near by may knock the hero out of it, so the button is pressed until a spell has begun.
  for (let i = 0; i < 1500 && !(steps >= 9 && s.g.ram[SPELL_STEP] === 0); i++) {
    s.step(steps === 0 && i % 24 < 6 ? "A" : "");
    steps = Math.max(steps, s.g.ram[SPELL_STEP] === 10 ? 0 : s.g.ram[SPELL_STEP]);
  }
  assert.ok(steps >= 9 && s.g.ram[SPELL_STEP] === 0, "a spell was cast and is over");
  assert.equal(s.renderer.mapDrawn, true);
  assert.equal(backdropWrong(s, -6, 50), 0);
});

test("a taller picture: black under the ground of 2B", { skip }, () => {
  const s = session(400, 300);
  for (const k of frames(stage(2))) s.step(k);
  assert.equal(s.renderer.outHeight, 300);
  assert.equal(s.renderer.mapDrawn, true);
  let lit = 0;
  for (let y = 272; y < 300; y++) for (let x = 0; x < 400; x++) if (s.renderer.pixels[y * 400 + x] & 0xffffff) lit++;
  assert.equal(lit, 0);
});

test("a taller picture: a spell keeps the console's height, and dark above it", { skip }, () => {
  const s = session(640, 360);
  let spell = 0;
  for (const k of frames(spellBy(0))) {
    s.step(k);
    if (s.g.ram[SPELL_STEP] !== 6) continue;
    spell++;
    assert.equal(s.renderer.mapDrawn, true);
    let lit = 0;
    for (let y = 0; y < 68; y++) for (let x = 0; x < 640; x++) if (s.renderer.pixels[y * 640 + x] & 0xffffff) lit++;
    assert.equal(lit, 0);
  }
  assert.ok(spell > 60);
});

for (const [hero, right] of [
  ["third", 2],
  ["fourth", 3],
] as const)
  test(`a spell of the ${hero} hero: the sides show what the game keeps on the backdrop's plane`, { skip }, () => {
    const s = session(480, 224);
    let spell = 0;
    for (const k of frames(spellBy(right))) {
      s.step(k);
      const step = s.g.ram[SPELL_STEP];
      if (step) assert.equal(s.renderer.mapDrawn, true, "sides drawn at step " + step);
      if (step !== 6) continue;
      spell++;
      assert.equal(backdropWrong(s, -10, 50), 0);
    }
    assert.ok(spell > 60, "frames of the spell: " + spell);
  });
