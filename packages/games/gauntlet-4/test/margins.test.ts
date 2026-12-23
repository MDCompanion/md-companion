// What the wide view shows round the console's picture against what the console shows once the
// view scrolls there: the floor, the walls and the things that stand still, pixel for pixel; and
// that every object in the bigger picture is drawn in every frame, by the game or from its record.
// From a saved state in the first maze (skipped without it). The walk goes down the left room,
// along the bottom row to the right-hand end of the maze, then up and back.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { isDark } from "../../shared/fog.ts";
import { localPath } from "../../shared/localdata.ts";
import { u16 as word } from "../../shared/bytes.ts";
import { CAMERA_ACTUAL_X, GRID, SPRITE_ANCHOR_X, SPRITE_ANCHOR_Y, drawnByGame, readSat } from "../objects.ts";
import { CAMERA_Y, PANEL_WIDTH, planeX } from "../wideview.ts";
import type { MapWideView } from "../wideview.ts";
import { drawWide } from "../../../wideview/render.ts";

const found = findGames().find((g) => g.known.game.id === "gauntlet-4");
const STATE = join(process.env.GAUNTLET4_STATES ?? localPath("states/gauntlet-4"), "maze-level1.state");

const WIDE = 640;
const HIGH = 360;
const LEFT = (WIDE - 320) >> 1;
const TOP = (HIGH - 224) >> 1;
/** The maze's part of the console's picture, and of the bigger one with the panel at its right edge. */
const MAZE_SHOWN = 320 - PANEL_WIDTH;
const MAZE_WIDE = WIDE - PANEL_WIDTH;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Stands still and its pattern is the one of the frame before (some things glint: the game rewrites their pattern). */
  still: boolean;
  /** From the far list, which is drawn round the console's picture only. */
  far: boolean;
}

const s16 = (v: number) => (v << 16) >> 16;
/** The shortest way from b to a round a 512-pixel maze. */
const round = (a: number, b: number) => (((a - b + 256) & 511) - 256) | 0;

test("the margins are what the console shows after a scroll, and no object is missing from the bigger picture", {
  skip: found && existsSync(STATE) ? false : "no Gauntlet IV ROM or no saved state",
}, () => {
  const rom = new Uint8Array(readFileSync(found!.path));
  const state = decodeState(new Uint8Array(readFileSync(STATE))) as MachineState;
  const plain = new Genesis(rom, { render: drawWide });
  const wide = new Genesis(rom, { render: drawWide });
  plain.restore(state);
  wide.restore(state);
  const view = game.wideView!(wide) as MapWideView;
  view.viewWidth = WIDE;
  view.viewHeight = HIGH;
  const script: [string, number][] = [
    ["", 70],
    ["Left", 90],
    ["Down", 400],
    ["Left", 110],
    ["Right", 600],
    ["Up", 200],
    ["Left", 200],
  ];
  /** Attribute words of the things that stand still (generators, things on the floor). */
  const stillLooks = new Set<number>();
  let vramThen = wide.vdp.vram.slice();
  const still = (attr: number, size: number): boolean => {
    if (!stillLooks.has(attr)) return false;
    const vram = wide.vdp.vram;
    const from = (attr & 0x7ff) * 32;
    const to = from + (((size >> 2) & 3) + 1) * ((size & 3) + 1) * 32;
    for (let a = from; a < to; a++) if (vram[a] !== vramThen[a]) return false;
    return true;
  };
  let last: { pixels: Uint32Array; x: number; y: number; boxes: Box[] } | null = null;
  let on = 0,
    off = 0,
    compared = 0,
    stillPixels = 0,
    differ = 0,
    expected = 0,
    absent = 0,
    furthest = 0;
  for (const [button, frames] of script) {
    for (let i = 0; i < frames; i++) {
      const before = wide.ram.slice();
      view.beforeFrame();
      const showing = view.scene === "maze";
      const mask = button ? buttonMask(button) : 0;
      plain.setButtons(0, mask);
      wide.setButtons(0, mask);
      plain.runFrame();
      wide.runFrame();
      assert.deepEqual(wide.ram, plain.ram, "work RAM is a plain machine's");
      // What the frame drew: a frame starts at the vertical interrupt, where the game sends the scroll
      // and the sprite table it built from the work RAM of before the frame; then the far list.
      const x = planeX(wide);
      const y = wide.vdp.vsram[0] & 511;
      const boxes: Box[] = [];
      const drawn: { x: number; y: number; attr: number }[] = [];
      for (const s of readSat(wide)) {
        boxes.push({
          x: s.x + LEFT,
          y: s.y + TOP,
          w: (((s.size >> 2) & 3) + 1) * 8,
          h: ((s.size & 3) + 1) * 8,
          still: still(s.attr, s.size),
          far: false,
        });
        drawn.push(s);
      }
      for (let e = 0; e < view.extraCount; e++) {
        const sx = view.extraEntry[e * 4];
        const sy = view.extraEntry[e * 4 + 1];
        const size = view.extraEntry[e * 4 + 2];
        const attr = view.extraEntry[e * 4 + 3] & 0xffff;
        boxes.push({
          x: sx + LEFT,
          y: sy + TOP,
          w: (((size >> 2) & 3) + 1) * 8,
          h: ((size & 3) + 1) * 8,
          still: still(attr, size),
          far: true,
        });
        drawn.push({ x: sx, y: sy, attr });
      }
      // Every record on the game's grid before the frame belongs in this picture where it reaches it.
      if (showing && on > 2) {
        const camX = word(before, CAMERA_ACTUAL_X);
        const camY = word(before, CAMERA_Y);
        const listed = drawnByGame(before);
        for (let sq = 0; sq < 32 * 32; sq++) {
          if (word(before, GRID + sq * 4) !== 0xff) continue;
          const at = word(before, GRID + sq * 4 + 2);
          const kind = word(before, at);
          const attr = word(before, at + 10);
          if (kind === 0 || (attr & 0x7ff) === 0) continue;
          if (kind === 0x8004 || kind === 0x0020) stillLooks.add(attr);
          const w = (((before[at + 8] >> 2) & 3) + 1) * 8;
          const h = ((before[at + 8] & 3) + 1) * 8;
          const sx = round(s16(word(before, at + 2)) + s16(word(before, at + 0x0e)) - SPRITE_ANCHOR_X, camX);
          const sy = round(s16(word(before, at + 4)) + s16(word(before, at + 0x10)) - SPRITE_ANCHOR_Y, camY);
          for (const cx of [sx - 512, sx, sx + 512]) {
            for (const cy of [sy - 512, sy, sy + 512]) {
              if (cx + w <= -LEFT || cx >= MAZE_WIDE - LEFT || cy + h <= -TOP || cy >= HIGH - TOP) continue;
              let wantX = cx;
              let wantY = cy;
              if (listed.has(at) && cx >= -128 && cx < 384 && cy >= -128 && cy < 384) {
                // In the game's own sprite list: where its entry says (the record may have stepped a
                // pixel since). An entry the game has moved off the picture is the game's choice.
                wantX = (word(before, at + 12) & 511) - 128;
                wantY = (word(before, at + 6) & 511) - 128;
                if (Math.abs(wantX - cx) > 2 || Math.abs(wantY - cy) > 2) continue;
              } else if (cx >= 0 && cy >= 0 && cx + w <= MAZE_SHOWN && cy + h <= 224) continue; // inside the console's picture and not in its list: the game leaves it out
              expected++;
              if (!drawn.some((d) => d.attr === attr && d.x === wantX && d.y === wantY)) absent++;
            }
          }
        }
      }
      if (!showing) {
        if (on > 0) off++;
        last = null;
        continue;
      }
      on++;
      furthest = Math.max(furthest, x);
      const r = wide.renderer!;
      assert.equal(r.outWidth, WIDE);
      assert.equal(r.outHeight, HIGH);
      if (isDark(wide)) {
        last = null;
        continue;
      }
      // A scroll, not a jump to another place or another maze.
      if (last && (last.x !== x || last.y !== y) && Math.abs(round(x, last.x)) <= 8 && Math.abs(round(y, last.y)) <= 8) {
        const dx = round(x, last.x) + LEFT;
        const dy = round(y, last.y) + TOP;
        for (let py = 0; py < 224; py++) {
          for (let px = 0; px < MAZE_SHOWN; px++) {
            // Where this pixel of the console's picture was in the picture before: only its surroundings count.
            const wasX = px + dx;
            const wasY = py + dy;
            if (wasX < 0 || wasY < 0 || wasX >= MAZE_WIDE || wasY >= HIGH) continue;
            if (wasX >= LEFT && wasX < LEFT + MAZE_SHOWN && wasY >= TOP && wasY < TOP + 224) continue;
            // Whatever moves is not what the scroll proves; what stands still is. A thing the game has
            // not put in its own list yet (it does so a little after the thing reaches the edge) is
            // not in the console's picture, which stays the console's.
            const nowX = px + LEFT;
            const nowY = py + TOP;
            if (boxes.some((b) => (b.far || !b.still) && nowX >= b.x && nowY >= b.y && nowX < b.x + b.w && nowY < b.y + b.h)) continue;
            let onStill = false;
            let moving = false;
            for (const b of last.boxes) {
              if (wasX < b.x || wasY < b.y || wasX >= b.x + b.w || wasY >= b.y + b.h) continue;
              if (b.still) onStill = true;
              else moving = true;
            }
            if (moving) continue;
            compared++;
            if (onStill) stillPixels++;
            if (last.pixels[wasY * WIDE + wasX] !== r.pixels[nowY * WIDE + nowX]) differ++;
          }
        }
      }
      last = { pixels: r.pixels.slice(0, WIDE * HIGH), x, y, boxes };
      vramThen = wide.vdp.vram.slice();
    }
  }
  console.log(
    "on",
    on,
    "off",
    off,
    "compared",
    compared,
    "still",
    stillPixels,
    "differ",
    differ,
    "expected",
    expected,
    "absent",
    absent,
    "furthest",
    furthest,
  );
  assert.ok(on > 1500, `on for ${on} frames`);
  assert.equal(off, 0, "the bigger picture never fell back to the console's size");
  assert.ok(furthest > 300, `the camera reached ${furthest}, past where the first column shows again`);
  assert.ok(compared > 100000, `${compared} pixels compared`);
  assert.ok(stillPixels > 500, `${stillPixels} of them on a generator or a thing on the floor`);
  assert.equal(differ, 0, "the margins scrolled into the console's picture unchanged");
  assert.ok(expected > 50000, `${expected} objects expected in the bigger picture`);
  assert.equal(absent, 0, "every one of them was drawn");
});
