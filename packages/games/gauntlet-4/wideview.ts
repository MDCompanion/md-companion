// Gauntlet IV's wide view: the console's picture, and around it the rest of the maze (the
// renderer's "map" source), while a maze is in play. Pure. Never writes the game's memory.
//
// In play the chip is in the 320-wide mode with one 64 x 64 cell table at $E000 for both planes,
// and the window covers the screen from its own table. The status panel is that window's
// rightmost 13 columns (104 pixels).
//
// The table is the whole maze, 32 by 32 squares of two cells, painted when the maze is made and
// repainted square by square as it changes. A world pixel is a table pixel, so the surroundings
// are the game's own name words: the floor's pattern, the walls, palette lines and priority are
// what the console shows when it scrolls there. (The floor's pattern is chosen by a word the game
// steps as it paints, so it cannot be rebuilt from the layout for a square not yet seen.)
//
// The maze has no edge on the screen: the table wraps at 512 pixels, and the game itself shows
// the first column again past the last one. With the wrap flags clear (bytes $FFE7B6 across,
// $FFE7B7 down; ROM $3E6A and $3E8C) the camera stops at 5 to 308 across and 1 to 295 down; with
// one set it goes round. The surroundings wrap the same way, objects included (objects.ts).
//
// A maze the player is in is told from the title, the menus and the attract maze by the mode
// byte at $FFF004 (0 until a caller of ROM $1F664 stores something else; see MODE) together
// with the chip's layout. Anything else keeps the console's size.
// The script byte at $FFF1B6 is not this test: the interpreter stores the low 3 bits of a
// script operand there (ROM $FE768), and that value is 2, 3, 4 or 5 during play depending
// on the button list.
// The picture's place in the maze is the chip's own scroll, which is the camera words
// $FFE740 and $FFE742 of the frame before, exactly.
//
// "Status panel: At the right edge" (`panelAtRight`, the default): in a wider picture the
// renderer draws the panel's 104 columns at the right edge, as the console drew them, and the
// maze where they were (`rightPanel`). Objects behind the old panel are then far.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { isDark } from "../shared/fog.ts";
import { planeName } from "./maze.ts";
import { CAMERA_ACTUAL_X, drawnByGame, farSprites } from "./objects.ts";
import type { Reach } from "./objects.ts";
import { exits, keys } from "./targets.ts";
import { u16 as ramWord } from "../shared/bytes.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The plane's width in pixels in play (64 cells). */
export const PLANE_WIDTH = 512;
/** Pixels kept back at each end of the plane, for a camera that moves before the frame is drawn. */
export const SAFETY = 4;
/** The two margins together: the plane's width less the console's picture and the safety strips. */
export const MARGINS = PLANE_WIDTH - SCREEN_WIDTH - 2 * SAFETY;
/** The status panel's width at the right of the console's picture, in pixels. */
export const PANEL_WIDTH = 104;

/**
 * Work RAM offset of the mode byte. `move.b d0, $FFF004` at ROM $FF524 (the same store at
 * $3B324) writes it. The routine at $1F664 copies d1 into d0 and calls that store when $E82A
 * is not zero, $E820 is zero and d1 is not $14. Callers pass 0 to clear it (`move.w #0, d1`
 * at $2B7E and $22A2C). It stays 0 from boot through the title, the menus and the attract
 * maze. Measured non-zero values once a maze is showing: 6, 7 and 9, and each one holds.
 */
export const MODE = 0xf004;
/** Work RAM offset of the camera's x in the maze (a word). */
export const CAMERA_X = 0xe73c;
/** The size grows at a dark frame, or after this many frames of play in a row. */
export const GROW_AFTER = 60;

/** True when the chip has the layout of play: 320 wide, 64 x 64 planes, one scroll value, A and B at $E000. */
export function playLayout(machine: Genesis): boolean {
  const r = machine.vdp.reg;
  return (r[12] & 0x81) === 0x81 && r[16] === 0x11 && (r[11] & 7) === 0 && (r[2] & 0x38) === 0x38 && (r[4] & 7) === 7;
}

/** The plane's x shown at the console picture's left edge (plane B's full-screen scroll). */
export function planeX(machine: Genesis): number {
  const vdp = machine.vdp;
  const at = ((vdp.reg[13] & 0x3f) << 10) + 2;
  return -(((vdp.vram[at & 0xffff] << 8) | vdp.vram[(at + 1) & 0xffff]) & 0x3ff) & (PLANE_WIDTH - 1);
}

/** The maze x at the console picture's left edge while a maze is in play; else -1. */
export function mazeCamera(machine: Genesis): number {
  if (machine.ram[MODE] === 0 || !playLayout(machine)) return -1;
  return planeX(machine);
}

export function inMaze(machine: Genesis): boolean {
  return mazeCamera(machine) >= 0;
}

/**
 * The margins [left, right] for a camera at plane x `x` and `total` pixels of margin in all (at
 * most MARGINS): the left one as far as the plane's left edge less the safety strip, the right one
 * the rest. Neither then reaches past an end of the plane.
 */
export function margins(x: number, total: number): [number, number] {
  total = Math.max(0, Math.min(MARGINS, total));
  const left = Math.max(0, Math.min(total, x - SAFETY));
  return [left, total - left];
}

/** Work RAM offset of the camera's y in the maze (a word). */
export const CAMERA_Y = 0xe742;

function hScroll(machine: Genesis, layer: number): number {
  const vdp = machine.vdp;
  const at = ((vdp.reg[13] & 0x3f) << 10) + layer * 2;
  return ((vdp.vram[at & 0xffff] << 8) | vdp.vram[(at + 1) & 0xffff]) & 0x3ff;
}

export class MapWideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = false;
  /** The Display row "Status panel": at the right edge of a bigger picture unless the player says otherwise. */
  panelAtRight = true;
  readonly panelAtRightByDefault = true;
  /** For the renderer: the panel's width while it is drawn at the right edge, else 0. */
  rightPanel = 0;
  forceConsole = false;
  scene = "console";
  /** The Exit pointer's row on the Tweaks page. Off until the player sets `aidOn` before a frame. */
  aid = {
    id: "exitpointer",
    label: "Exit pointer",
    normal: "Off",
    changed: "On",
    hint: "An arrow at the edge of the picture points to the nearest exit and key.",
  };
  aidOn = false;
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 0;
  readonly coverRgb = new Uint8Array(3);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  extraCount = 0;
  readonly extraEntry = new Int16Array(400 * 4);
  private readonly reach: Reach = { left: 0, top: 0, right: 0, bottom: 0 };
  private on = false;
  private waited = 0;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
  }

  cover(): number {
    return 0;
  }

  ready(_renderer: WideRenderer): boolean {
    return this.on;
  }

  tile(_layer: number, cellX: number, cellY: number): number {
    return planeName(this.machine, cellX, cellY);
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const want = this.viewWidth > SCREEN_WIDTH || this.viewHeight > SCREEN_HEIGHT;
    const camera = this.forceConsole || !want ? -1 : mazeCamera(this.machine);
    if (camera < 0) {
      this.on = false;
      this.waited = 0;
      this.extraCount = 0;
    } else if (!this.on && (isDark(this.machine) || ++this.waited > GROW_AFTER)) {
      this.on = true;
      this.waited = 0;
    }
    this.scene = this.on ? "maze" : "console";
    renderer.around = this.on ? "map" : "none";
    renderer.map = this.on ? this : null;
    this.rightPanel = this.on && this.panelAtRight ? PANEL_WIDTH : 0;
    if (!this.on) return renderer.setView(0, 0, 0, 0);
    this.place();
    const wide = Math.max(SCREEN_WIDTH, this.viewWidth | 0);
    const high = Math.max(SCREEN_HEIGHT, this.viewHeight | 0);
    const left = (wide - SCREEN_WIDTH) >> 1;
    const top = (high - SCREEN_HEIGHT) >> 1;
    this.reach.left = left;
    this.reach.top = top;
    this.reach.right = wide - SCREEN_WIDTH - left;
    this.reach.bottom = high - SCREEN_HEIGHT - top;
    this.fillExtra(SCREEN_WIDTH - this.rightPanel);
    return renderer.setView(left, wide - SCREEN_WIDTH - left, top, high - SCREEN_HEIGHT - top);
  }

  /**
   * Fills `extraEntry` for the frame about to run. That frame starts at the vertical interrupt,
   * where the game sends the chip the scroll (ROM $01B830) and the sprite list (built at $01BA06)
   * that work RAM holds now: so the far list is read from work RAM now, at the camera words
   * $FFE740 and $FFE742, less the records already in that sprite list.
   */
  private fillExtra(shown: number): void {
    const ram = this.machine.ram;
    const far = farSprites(
      this.machine,
      ramWord(ram, CAMERA_ACTUAL_X),
      ramWord(ram, CAMERA_Y),
      this.extraEntry,
      shown,
      drawnByGame(ram),
      this.reach,
    );
    this.extraCount = far.count;
  }

  /** The maze pixel at the console picture's top-left is the chip's scroll: the table is the maze. */
  private place(): void {
    for (let layer = 0; layer < 2; layer++) {
      this.scrollX[layer] = hScroll(this.machine, layer);
      this.scrollY[layer] = this.machine.vdp.vsram[layer] & 0x3ff;
      this.originX[layer] = -this.scrollX[layer] & (PLANE_WIDTH - 1);
      this.originY[layer] = this.scrollY[layer] & (PLANE_WIDTH - 1);
    }
  }

  /**
   * The nearest exit and the nearest key, in pixels from the top-left of the picture now shown.
   * Empty unless a maze is in play. Reads work RAM only.
   */
  pointer(): { x: number; y: number; kind: "exit" | "key" }[] {
    const camera = mazeCamera(this.machine);
    if (camera < 0) return [];
    const ram = this.machine.ram;
    const showing = this.on;
    const wide = showing ? Math.max(SCREEN_WIDTH, this.viewWidth | 0) : SCREEN_WIDTH;
    const high = showing ? Math.max(SCREEN_HEIGHT, this.viewHeight | 0) : SCREEN_HEIGHT;
    const originX = camera - (showing ? (wide - SCREEN_WIDTH) >> 1 : 0);
    const originY = ramWord(ram, CAMERA_Y) - (showing ? (high - SCREEN_HEIGHT) >> 1 : 0);
    const ptr = ((ramWord(ram, 0x0b50) << 16) | ramWord(ram, 0x0b52)) >>> 0;
    if (ptr >>> 16 !== 0xff) return [];
    const at = ptr & 0xffff;
    const px = ramWord(ram, at + 2);
    const py = ramWord(ram, at + 4);
    const closest = (points: { x: number; y: number }[]): { x: number; y: number } | null => {
      let best: { x: number; y: number } | null = null;
      let bestD = Number.POSITIVE_INFINITY;
      for (const point of points) {
        const d = (point.x - px) ** 2 + (point.y - py) ** 2;
        if (d < bestD) {
          bestD = d;
          best = point;
        }
      }
      return best;
    };
    const out: { x: number; y: number; kind: "exit" | "key" }[] = [];
    const exitAt = closest(exits(ram).map((cell) => ({ x: cell.col * 16, y: cell.row * 16 })));
    const keyAt = closest(keys(ram));
    if (exitAt) out.push({ x: exitAt.x - originX, y: exitAt.y - originY, kind: "exit" });
    if (keyAt) out.push({ x: keyAt.x - originX, y: keyAt.y - originY, kind: "key" });
    return out;
  }
}

export function wideView(machine: Genesis): MapWideView {
  return new MapWideView(machine);
}
