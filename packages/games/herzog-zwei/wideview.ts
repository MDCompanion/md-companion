// Herzog Zwei's wide view: in a one-player battle, the battlefield drawn past the console's
// picture from the map's layout in work RAM (panels.ts mapCell), through the renderer's "map"
// source. The status strip (both sides' bars, the window plane's top 32 lines) goes to the top
// corners: yours top left, the other side's top right. Off everywhere else (title, menus,
// briefings, the split screen). Pure. Never writes the game's memory.
//
// Measured on the US/Europe cartridge:
//   In a one-player battle the chip is in H40 with planes of 64 by 32 cells, one scroll for the
//   whole screen, and the window plane over the top 4 cell rows (register 18 = 4): the status
//   strip, 20 columns a side. Plane A is the battlefield: every sampled cell under the strip was the
//   layout's. The world pixel at the picture's top-left is the camera (v_camera1,
//   read before the frame) less the strip's 32 lines down, and it keeps a fixed place against the
//   chip's scroll: camera x + plane A's horizontal scroll = 168 (mod 512), camera y - its vertical
//   scroll = 40 (mod 256), while flying in all four directions.
//   Units, shots, outposts' bars and both mechs are sprites; the game places only those near the screen.
//   The margins draw the rest from work RAM (sprites.ts) through the renderer's extra list. The
//   chip shows the list built on the frame before: the pieces are read a frame late and placed
//   from the current origin.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { isDark } from "../shared/fog.ts";
import { u16 } from "../shared/bytes.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";
import { CAMERA, SQUARES, inBattle, mapCell } from "./panels.ts";
import { farPieces, placeFar } from "./sprites.ts";
import type { FarPiece } from "./sprites.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The window plane's status strip: 4 cell rows from the top, each side's half 20 columns. */
export const STRIP_LINES = 32;
const STRIP_SPLIT = 160;
/** Measured: camera x + plane A's scroll, and camera y - its vertical scroll, at a fixed place. */
const PLANE_X = 168;
const PLANE_Y = 40;
/** The picture grows at a dark frame, or after this many frames of play in a row. */
const GROW_AFTER = 60;
/** Cells under the strip that may differ from the layout: a strip being drawn while the view scrolls. */
export const GRACE = 16;
const COVER_OUTSIDE = 1;

/** World pixel at the console picture's top-left from plane A's scroll and the camera read before the frame. */
export function screenOrigin(h: number, v: number, camX: number, camY: number): { x: number; y: number } {
  let x = (PLANE_X - h) & 511;
  x += Math.round((camX - x) / 512) * 512;
  let y = (v + PLANE_Y - STRIP_LINES) & 255;
  y += Math.round((camY - STRIP_LINES - y) / 256) * 256;
  return { x, y };
}

/** The one-player battle's layout: H40, no interlace, planes 64 by 32, one scroll, the window the strip at the top. */
export function battleLayout(machine: Genesis): boolean {
  const reg = machine.vdp.reg;
  if ((reg[12] & 1) === 0 || (reg[12] & 6) !== 0) return false;
  if ((reg[16] & 0x33) !== 0x01 || (reg[11] & 7) !== 0) return false;
  return reg[18] === STRIP_LINES >> 3 && inBattle(machine.ram);
}

/** Cells of plane A under the strip that are not the layout's (stops past `limit`). */
export function contradictions(machine: Genesis, x: number, y: number, h: number, v: number, limit = 0x7fffffff): number {
  const vdp = machine.vdp;
  const base = (vdp.reg[2] & 0x38) << 10;
  let bad = 0;
  for (let sy = STRIP_LINES; sy < SCREEN_HEIGHT; sy += 8)
    for (let sx = 0; sx < SCREEN_WIDTH; sx += 8) {
      const px = (sx - h) & 511,
        py = (sy + v) & 255;
      const w = u16(vdp.vram, base + (((py >> 3) * 64 + (px >> 3)) << 1)) & 0x19ff;
      if (w === mapCell(machine.ram, (x + sx) >> 3, (y + sy) >> 3)) continue;
      if (++bad > limit) return bad;
    }
  return bad;
}

export class HzWideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = true;
  readonly movesPanels = true;
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 0;
  readonly coverRgb = new Uint8Array(6);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  topPanel = 0;
  readonly topPanelSplit = STRIP_SPLIT;
  extraCount = 0;
  readonly extraEntry = new Int16Array(512 * 4);
  /** The pieces read before the last frame: what the chip shows this frame. */
  private shown: FarPiece[] = [];
  /** Cells that differed on the last check (for tests). */
  mismatches = 0;
  private on = false;
  private waited = 0;
  private wasDark = false;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
  }

  /** Outside the 64 by 64 squares: black (the camera stops 320 pixels short of the right edge). */
  cover(cellX: number, cellY: number): number {
    return cellX < 0 || cellY < 0 || cellX >= SQUARES * 4 || cellY >= SQUARES * 4 ? COVER_OUTSIDE : 0;
  }

  ready(_renderer: WideRenderer): boolean {
    return this.on && !isDark(this.machine);
  }

  /** Plane A is the battlefield; plane B shows nothing in a one-player battle's margins. */
  tile(layer: number, cellX: number, cellY: number): number {
    return layer === 0 && cellX >= 0 && cellY >= 0 ? mapCell(this.machine.ram, cellX, cellY) : 0;
  }

  /** In play: the battle's layout, and plane A under the strip is the layout (the order menu draws over it). */
  inPlay(): boolean {
    const m = this.machine;
    if (!wideRenderer(m) || !battleLayout(m)) return false;
    const table = (m.vdp.reg[13] & 0x3f) << 10;
    const h = u16(m.vdp.vram, table) & 0x3ff,
      v = m.vdp.vsram[0] & 0x3ff;
    const o = screenOrigin(h, v, u16(m.ram, CAMERA), u16(m.ram, CAMERA + 2));
    for (let layer = 0; layer < 2; layer++) {
      this.originX[layer] = o.x;
      this.originY[layer] = o.y;
      this.scrollX[layer] = h;
      this.scrollY[layer] = v;
    }
    this.mismatches = contradictions(m, o.x, o.y, h, v, GRACE);
    return this.mismatches <= GRACE;
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const want = !this.forceConsole && (this.viewWidth > SCREEN_WIDTH || this.viewHeight > SCREEN_HEIGHT);
    const good = want && this.inPlay();
    const dark = isDark(this.machine);
    renderer.map = this;
    this.extraCount = 0;
    const read = this.shown;
    this.shown = good ? farPieces(this.machine.ram) : [];
    if (!good) {
      // The order menu draws over the battlefield: keep the size with black margins;
      // anything else (the battle over, the split screen, the console's size chosen) shrinks.
      const menu = want && this.on && !dark && battleLayout(this.machine);
      this.waited = 0;
      this.wasDark = dark;
      if (menu) {
        this.scene = "battlefield";
        renderer.around = "none";
        this.topPanel = 0;
        return false;
      }
      this.on = false;
    } else if (!this.on && (dark || this.wasDark || ++this.waited > GROW_AFTER)) {
      this.on = true;
      this.waited = 0;
    }
    this.wasDark = dark;
    this.scene = this.on ? "battlefield" : "console";
    renderer.around = this.on ? "map" : "none";
    if (!this.on) return renderer.setView(0, 0, 0, 0);
    this.topPanel = this.panelsAtEdges ? STRIP_LINES : 0;
    const w = Math.max(0, this.viewWidth - SCREEN_WIDTH);
    const h = Math.max(0, this.viewHeight - SCREEN_HEIGHT);
    const left = w >> 1,
      top = h >> 1;
    const view = [-left, -top, SCREEN_WIDTH + w - left, SCREEN_HEIGHT + h - top] as const;
    this.extraCount = placeFar(read, this.originX[0], this.originY[0], view, this.extraEntry);
    return renderer.setView(left, w - left, top, h - top);
  }
}

export function wideView(machine: Genesis): HzWideView {
  return new HzWideView(machine);
}
