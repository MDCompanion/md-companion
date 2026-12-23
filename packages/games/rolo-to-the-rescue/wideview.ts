// Rolo to the Rescue's wide view: in play, the level drawn past the console's picture from the
// layout in work RAM, through the renderer's "map" source. Off everywhere else (the title, the
// story, the island map, a death). Pure. Never writes the game's memory.
//
// Measured with buttons only:
//   in a level the chip is in the 320-wide mode, planes 64 by 32 cells, plane A at $C000 (the
//   level), plane B at $E000 (a far layer that does not scroll vertically), whole-screen scroll;
//   camera x and y at $FFF31C and $FFF31E (a frame ahead of the scroll while moving);
//   layout at $FF0000, 64 words a row, 64 rows, one word a 16x16 block, held as a ring: block
//   (bx, by) of the level is at row by & 63, column bx & 63. The game writes the column coming in
//   at camera + 41 (walking right) or camera - 22 (walking left), in blocks, then finishes it over
//   the next frames (a few rows at a time at camera + 26 to + 37, or - 11 to - 21). So only camera
//   - 10 to camera + 28 is drawn: 160 pixels left of the picture, 128 right; past that the level is
//   left clear (the far layer shows). Tile 0 is a solid green here, so clear is `emptyEntry`, not 0.
//   A level is wider than 64 blocks (the first one runs past x = 1,664).
//   Low 9 bits select a block, bit 12 flips vertically and bit 15 raises priority. The four name-table
//   words of block n are at $FFB2EC + 8n (top-left, top-right,
//   bottom-left, bottom-right).
// Plane A matched that reading in the first level, and the margin cells matched what scrolled in.
// The game builds the sprites; sprites.ts captures the clipped pieces and moves the five counters.
//
// The far layer (plane B): in play the game never rewrites plane B's 64 by 32 cells (it changes
// only at deaths, when the whole plane is loaded again); it scrolls at half the camera's speed
// (scroll B = -camera x / 2) and not at all vertically (its vertical scroll stays 0). So the plane
// as the chip holds it is the whole far layer, a 512-pixel ring, and the margins left and right are
// drawn from it at its own scroll, exactly what will scroll in. Up and down the layer is fixed to
// the screen: above and below the rows the console shows, the edge row is repeated only when it is
// one plain tile across (sky at the top, earth at the bottom in level 1); otherwise nothing is
// drawn there. Should the game rewrite plane B while the view is on (a level that streams its far
// layer), plane B is left out of the margins until the view next turns off.

import { Outside, moveCounters } from "./sprites.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { isDark } from "../shared/fog.ts";
import { u16 as word, u32 } from "../shared/bytes.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The picture grows at a dark frame, or after this many frames of play in a row. */
const GROW_AFTER = 60;

export const CAMERA_X = 0xf31c;
export const CAMERA_Y = 0xf31e;
export const LAYOUT = 0x0000;
export const LAYOUT_COLUMNS = 64;
export const LAYOUT_ROWS = 64;
export const BLOCKS = 0xb2ec;
const BLOCK_MASK = 0x1ff;
/** Columns of the ring that are complete, from the camera's block column (see the head of this file). */
export const LOADED_LEFT = 10;
export const LOADED_RIGHT = 28;
/** Plane B: 64 by 32 cells (the level layout, `levelLayout`). */
const B_COLUMNS = 64;
const B_ROWS = 32;

/** Plane A's horizontal scroll. One value when every line agrees; -1 when they do not. */
function planeAScroll(machine: Genesis): number {
  const v = machine.vdp;
  const mode = v.reg[11] & 3;
  const table = (v.reg[13] & 0x3f) << 10;
  const lines = mode === 3 ? 224 : mode === 2 ? 28 : 1;
  const step = mode === 3 ? 4 : mode === 2 ? 32 : 0;
  let scroll = -1;
  const vram = v.vram;
  for (let i = 0; i < lines; i++) {
    const at = table + i * step;
    const value = ((vram[at] << 8) | vram[at + 1]) & 0x3ff;
    if (scroll < 0) scroll = value;
    else if (value !== scroll) return -1;
  }
  return scroll;
}

/** World pixel at screen pixel `px`: the 512-pixel plane page nearest the camera. */
function worldX(cam: number, scroll: number, px: number): number {
  let x = (cam & ~511) + ((px - scroll) & 511);
  const want = cam + px;
  if (x - want > 256) x -= 512;
  if (want - x > 256) x += 512;
  return x;
}

/** World pixel at screen pixel `py`: the 256-pixel plane page nearest the camera. */
function worldY(cam: number, scroll: number, py: number): number {
  let y = (cam & ~255) + ((py + scroll) & 255);
  const want = cam + py;
  if (y - want > 128) y -= 256;
  if (want - y > 128) y += 256;
  return y;
}

/**
 * The name-table entry of world cell (cellX, cellY) from the ring, or `empty` left of or above
 * the level, and outside the columns the game keeps loaded round `cameraX` (world pixels).
 */
export function layoutEntry(ram: Uint8Array, cellX: number, cellY: number, cameraX: number, empty = 0): number {
  if (cellX < 0 || cellY < 0) return empty;
  const bx = cellX >> 1;
  const by = cellY >> 1;
  const camBx = cameraX >> 4;
  if (bx < camBx - LOADED_LEFT || bx > camBx + LOADED_RIGHT) return empty;
  // The row builder masks the byte offset with the plane record at +8.
  const entry = word(ram, LAYOUT + ((by & (LAYOUT_ROWS - 1)) * LAYOUT_COLUMNS + (bx & (LAYOUT_COLUMNS - 1))) * 2);
  // ROM $74A2..$74D8 swaps the rows for vertical flip, then ORs both flags into every name.
  const sub = (((cellY ^ (entry >> 12)) & 1) << 1) | (cellX & 1);
  return word(ram, BLOCKS + (entry & BLOCK_MASK) * 8 + sub * 2) | (entry & 0x9000);
}

function planeEntry(machine: Genesis, sx: number, sy: number, scroll: number, vs: number): number {
  const v = machine.vdp;
  const col = ((sx * 8 - scroll) & 511) >> 3;
  const row = ((sy * 8 + vs) & 255) >> 3;
  const base = (v.reg[2] & 0x38) << 10;
  const at = base + (row * 64 + col) * 2;
  return (v.vram[at] << 8) | v.vram[at + 1];
}

function blankTile(vram: Uint8Array, tile: number): boolean {
  const at = (tile & 0x7ff) << 5;
  for (let k = 0; k < 32; k++) if (vram[at + k] !== 0) return false;
  return true;
}

/**
 * An entry that draws nothing, for level cells the view does not draw (so the far layer shows
 * through). Tile 0 is a solid green in this game, so not 0: the layout's own empty block (block 0,
 * a clear tile in level 1), else the first clear tile in video memory, else 0.
 */
export function emptyEntry(ram: Uint8Array, vram: Uint8Array): number {
  const block0 = word(ram, BLOCKS) & 0x7ff;
  if (blankTile(vram, block0)) return block0;
  for (let tile = 1; tile < 2048; tile++) if (blankTile(vram, tile)) return tile;
  return 0;
}

/** Plane B's name table and its whole-screen horizontal scroll. */
function planeB(machine: Genesis): { base: number; scroll: number } {
  const v = machine.vdp;
  const table = (v.reg[13] & 0x3f) << 10;
  return { base: (v.reg[4] & 0x07) << 13, scroll: ((v.vram[table + 2] << 8) | v.vram[table + 3]) & 0x3ff };
}

/** The entry plane B holds at (column, row), wrapped to the plane. */
export function planeBEntry(vram: Uint8Array, base: number, column: number, row: number): number {
  const at = base + (((row & (B_ROWS - 1)) * B_COLUMNS + (column & (B_COLUMNS - 1))) << 1);
  return (vram[at] << 8) | vram[at + 1];
}

/** True when every cell of a plane B row shows the same tile in the same palette (flips aside): a plain fill. */
export function plainRow(vram: Uint8Array, base: number, row: number): boolean {
  const first = planeBEntry(vram, base, 0, row) & 0x67ff;
  for (let c = 1; c < B_COLUMNS; c++) if ((planeBEntry(vram, base, c, row) & 0x67ff) !== first) return false;
  return true;
}

/**
 * The far layer's entry for cell (cellX, cellY) of its own world, where world pixels are plane B's
 * pixels unwrapped (the console's top row is plane row `topRow`): the plane wrapped left and right;
 * above `topRow` and below `bottomRow` the edge row repeated when it is plain (`topPlain`,
 * `bottomPlain`), else 0.
 */
export function farEntry(
  vram: Uint8Array,
  base: number,
  cellX: number,
  cellY: number,
  topRow: number,
  bottomRow: number,
  topPlain: boolean,
  bottomPlain: boolean,
): number {
  let row = cellY;
  if (row < topRow) {
    if (!topPlain) return 0;
    row = topRow;
  } else if (row > bottomRow) {
    if (!bottomPlain) return 0;
    row = bottomRow;
  }
  return planeBEntry(vram, base, cellX, row);
}

/** A cheap fingerprint of plane B's cells, to notice the game rewriting it. */
function planeBSum(machine: Genesis): number {
  const vram = machine.vdp.vram;
  const base = planeB(machine).base;
  let sum = 0;
  for (let at = base; at < base + B_COLUMNS * B_ROWS * 2; at += 2) sum = (Math.imul(sum, 31) + ((vram[at] << 8) | vram[at + 1])) | 0;
  return sum;
}

/** The world pixel at the console picture's top-left, or null when the lines' scroll differs. */
function origin(machine: Genesis): [number, number, number, number] | null {
  const scroll = planeAScroll(machine);
  if (scroll < 0) return null;
  const vs = machine.vdp.vsram[0] & 0x3ff;
  const camX = word(machine.ram, CAMERA_X);
  const camY = word(machine.ram, CAMERA_Y);
  return [worldX(camX, scroll, 0), worldY(camY, vs, 0), scroll, vs];
}

/** How many plane A cells wholly on the console's picture (40 by 28) differ from the layout. */
export function contradictions(machine: Genesis): number {
  const o = origin(machine);
  if (!o) return 40 * 28;
  const [originX, originY, scroll, vs] = o;
  const camX = word(machine.ram, CAMERA_X);
  let bad = 0;
  for (let sy = 0; sy < 28; sy++) {
    for (let sx = 0; sx < 40; sx++) {
      const built = layoutEntry(machine.ram, (originX + sx * 8) >> 3, (originY + sy * 8) >> 3, camX);
      if (built !== planeEntry(machine, sx, sy, scroll, vs)) bad++;
    }
  }
  return bad;
}

/** The chip has the level's layout: picture on, 320 wide, no interlace, 64 by 32 planes, plane A at $C000, whole-screen vertical scroll. */
export function levelLayout(machine: Genesis): boolean {
  const reg = machine.vdp.reg;
  return (
    (reg[1] & 0x40) !== 0 &&
    (reg[12] & 0x81) === 0x81 &&
    (reg[12] & 6) === 0 &&
    (reg[16] & 0x33) === 0x01 &&
    (reg[2] & 0x38) === 0x30 &&
    (reg[11] & 4) === 0
  );
}

/** Play, and the layout is what plane A is showing. */
export function inPlay(machine: Genesis): boolean {
  return (
    u32(machine.ram, 0xc444) === 0x1c6c && u32(machine.ram, 0xc466) === 0x1c6c && levelLayout(machine) && contradictions(machine) === 0
  );
}

export class RoloWideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = true;
  readonly movesPanels = true;
  readonly extraEntry = new Int16Array(320);
  extraCount = 0;
  private readonly outside: Outside;
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 0;
  readonly coverRgb = new Uint8Array([0, 0, 0]);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  private on = false;
  private waited = 0;
  private cameraX = 0;
  /** Plane B: drawn in the margins, its rows shown by the console, and whether those edge rows are plain. */
  private far = false;
  private farBase = 0;
  private farTop = 0;
  private farBottom = 0;
  private farTopPlain = false;
  private farBottomPlain = false;
  private farSum = 0;
  /** What a level cell the view does not draw is drawn as (`emptyEntry`). */
  private empty = 0;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.outside = new Outside(machine);
  }

  cover(): number {
    return 0;
  }

  ready(): boolean {
    this.spriteSet.fill(0);
    if (this.on && this.panelsAtEdges)
      moveCounters(this.machine, Math.max(320, this.viewWidth), Math.max(224, this.viewHeight), this.spriteSet, this.spriteEntry);
    return this.on;
  }

  /** Layer 0 is the level, from the layout. Layer 1 is the far layer, from plane B as the chip holds it. */
  tile(layer: number, cellX: number, cellY: number): number {
    if (layer === 0) return layoutEntry(this.machine.ram, cellX, cellY, this.cameraX, this.empty);
    if (!this.far) return 0;
    return farEntry(this.machine.vdp.vram, this.farBase, cellX, cellY, this.farTop, this.farBottom, this.farTopPlain, this.farBottomPlain);
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const want = !this.forceConsole && (this.viewWidth > SCREEN_WIDTH || this.viewHeight > SCREEN_HEIGHT);
    const good = want && inPlay(this.machine);
    const sum = good ? planeBSum(this.machine) : 0;
    if (!good) {
      this.on = false;
      this.waited = 0;
    } else if (!this.on && (isDark(this.machine) || ++this.waited > GROW_AFTER)) {
      this.on = true;
      this.waited = 0;
      this.far = true;
    } else if (this.on && sum !== this.farSum) {
      this.far = false; // the game is rewriting plane B: not a fixed ring (see the head of this file)
    }
    this.extraCount = this.on ? this.outside.take(this.machine.frame, this.extraEntry) : 0;
    this.farSum = sum;
    this.scene = this.on ? "level" : "console";
    renderer.map = this;
    renderer.around = this.on ? "map" : "none";
    if (!this.on) return renderer.setView(0, 0, 0, 0);
    this.place();
    const w = Math.max(0, this.viewWidth - SCREEN_WIDTH);
    const h = Math.max(0, this.viewHeight - SCREEN_HEIGHT);
    return renderer.setView(w >> 1, w - (w >> 1), h >> 1, h - (h >> 1));
  }

  /** The world pixel at the console picture's top-left, and the scroll the chip has with it. */
  private place(): void {
    const o = origin(this.machine);
    this.cameraX = word(this.machine.ram, CAMERA_X);
    if (!o) return;
    this.originX[0] = o[0];
    this.originY[0] = o[1];
    this.scrollX[0] = o[2];
    this.scrollY[0] = o[3];
    // Plane B's world is the plane itself: the pixel at the console's top-left is the one the chip shows there.
    const b = planeB(this.machine);
    const vs = this.machine.vdp.vsram[1] & 0x3ff;
    this.farBase = b.base;
    this.originX[1] = -b.scroll & (B_COLUMNS * 8 - 1);
    this.scrollX[1] = b.scroll;
    this.originY[1] = vs;
    this.scrollY[1] = vs;
    this.farTop = vs >> 3;
    this.farBottom = (vs + SCREEN_HEIGHT - 1) >> 3;
    const vram = this.machine.vdp.vram;
    this.empty = emptyEntry(this.machine.ram, vram);
    this.farTopPlain = plainRow(vram, b.base, this.farTop);
    this.farBottomPlain = plainRow(vram, b.base, this.farBottom);
  }
}

export function wideView(machine: Genesis): RoloWideView {
  return new RoloWideView(machine);
}
