// Aladdin's wide view: in play, the scenery drawn past the console's picture through the
// renderer's "map" source. Plane A (the level) comes from the level's whole layout, which the game
// keeps in work RAM; plane B (the far background) is a repeating plane the game never rewrites while
// walking, so it is continued from video memory. The console's size everywhere else. Pure. Never
// writes the game's memory.
//
// Measured with buttons only:
//   - the layout: from $FF0000, one word per 16 x 16 block, `$FF7DB4` bytes a row; the word is a
//     byte offset into the level's block table in the ROM (the long at $FF7DBE), 8 bytes a block:
//     the name-table entries of the top-left, top-right, bottom-left and bottom-right cells. The
//     level header beside it gives the size: $FF7DB6 blocks a row, $FF7DB8 the width in pixels,
//     $FF7DBA rows, $FF7DBC the height in pixels. Plane A's cells are the layout's cells;
//   - the camera: $FF7DF6 (x) and $FF7DF8 (y); the picture's top-left shows world pixel
//     (camera x + 16, camera y + 16). The camera words run a frame ahead of the scroll the chip
//     shows; the renderer moves the map by that difference.
//   - plane B: per 8-line strip horizontal scroll (parallax), no cell rewritten while walking.
//   - Level 4 ($91F2) draws the level on plane B instead and keeps a still foreground on plane A,
//     never rewritten while walking, so there the two planes swap parts.
//
// The wide view only where the camera is known to be free. Objects are made 4 to 22 pixels
// past the right edge and removed about 90 pixels past the left (the game's spawner); the margins
// show the ones not made yet as they wait (sleeping.ts). The on-foot levels, reached by the level
// skip, were each walked by buttons: the camera followed Aladdin, never moving by itself, and the
// layout matched the level's plane. The carpet ride (the camera runs by itself; its header does not
// read as a layout), the bonus stages and every screen between levels keep the console's size. Boss
// fights inside a level were not reached: there the margins show the level's own scenery.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { isDark } from "../shared/fog.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";
import { frameTiles, placeCulled, placeSleeping } from "./sleeping.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The picture grows at a dark frame, or after this many frames in play in a row. */
const GROW_AFTER = 45;
/** The repeating plane (B, or A in Level 4) must have stayed unchanged this many frames before it is continued. */
const STEADY_B = 30;
/** Cells of plane A on the picture that may differ from the layout (none differed in the walks). */
export const MISMATCH_LIMIT = 24;

/** The game state word: the low word of the running handler's address. */
export const GAME_STATE = 0x7264;
/** The level header the game fills at level start. */
export const ROW_BYTES = 0x7db4;
export const ROW_BLOCKS = 0x7db6;
export const WIDTH_PIXELS = 0x7db8;
export const ROWS = 0x7dba;
export const HEIGHT_PIXELS = 0x7dbc;
export const BLOCK_TABLE = 0x7dbe;
export const CAMERA_X = 0x7df6;
export const CAMERA_Y = 0x7df8;
/** The picture's top-left is the camera plus this, in both directions. */
export const VIEW_OFFSET = 16;
/** The layout ends below this work-RAM offset (the Desert's, the largest seen, ends at $FF7080; the game's variables are above $FF7200). */
const LAYOUT_END = 0x7200;

/** The game states whose camera was watched to follow Aladdin freely: every level on foot. */
export const FREE_CAMERA: Record<number, string> = {
  0x90d2: "market",
  0x9172: "desert",
  0x9052: "rooftops",
  0x91f2: "level 4",
  0x9272: "level 5",
  0x9332: "escape",
  0x9432: "lamp",
  0x94b2: "palace",
  0x9632: "level 9",
  0x9552: "level 10",
};
/** The levels drawn on plane B, with a still plane A over them. */
const LEVEL_ON_B = new Set([0x91f2]);

/** The plane that shows the level (0 is A, 1 is B). */
export function levelLayer(machine: Genesis): number {
  return LEVEL_ON_B.has(word(machine.ram, GAME_STATE)) ? 1 : 0;
}

function word(mem: Uint8Array, at: number): number {
  return (mem[at & 0xffff] << 8) | mem[(at + 1) & 0xffff];
}

/** A plane's name table in video memory (0 is A, 1 is B). */
function planeBase(machine: Genesis, layer: number): number {
  const reg = machine.vdp.reg;
  return layer === 0 ? (reg[2] & 0x38) << 10 : (reg[4] & 0x07) << 13;
}

export interface Layout {
  stride: number;
  columns: number;
  rows: number;
  table: number;
}

/** The level's layout from its header, or null when the header does not read as one. */
export function layoutOf(ram: Uint8Array, romLength: number): Layout | null {
  const stride = word(ram, ROW_BYTES);
  const blocks = word(ram, ROW_BLOCKS);
  const rows = word(ram, ROWS);
  const table = ((word(ram, BLOCK_TABLE) << 16) | word(ram, BLOCK_TABLE + 2)) >>> 0;
  if (blocks === 0 || rows === 0 || stride !== blocks * 2) return null;
  if (word(ram, WIDTH_PIXELS) !== blocks * 16 || word(ram, HEIGHT_PIXELS) !== rows * 16) return null;
  if (stride * rows > LAYOUT_END || table < 0x200 || table >= romLength) return null;
  return { stride, columns: blocks * 2, rows: rows * 2, table };
}

/** The name-table entry of world cell (cellX, cellY) of the level, or 0 outside it. */
export function cellEntry(ram: Uint8Array, rom: Uint8Array, layout: Layout, cellX: number, cellY: number): number {
  if (cellX < 0 || cellY < 0 || cellX >= layout.columns || cellY >= layout.rows) return 0;
  const block = word(ram, (cellY >> 1) * layout.stride + (cellX >> 1) * 2);
  const at = layout.table + block + ((cellY & 1) * 2 + (cellX & 1)) * 2;
  return at + 1 < rom.length ? (rom[at] << 8) | rom[at + 1] : 0;
}

/** The level's name when the game is in a level whose camera is free and the screen is laid out as play leaves it; null otherwise. */
export function freeLevel(machine: Genesis): string | null {
  const level = FREE_CAMERA[word(machine.ram, GAME_STATE)];
  if (!level) return null;
  const reg = machine.vdp.reg;
  // 320 wide, planes 64 x 32 cells, whole-screen vertical scroll, display on.
  if ((reg[12] & 0x81) !== 0x81 || (reg[16] & 0x33) !== 0x01 || (reg[11] & 4) !== 0 || (reg[1] & 0x40) === 0) return null;
  return layoutOf(machine.ram, machine.rom.length) ? level : null;
}

/** A plane's horizontal scroll for picture line `line`, as the chip will use it. */
function hScroll(machine: Genesis, layer: number, line: number): number {
  const v = machine.vdp;
  const mode = v.reg[11] & 3;
  const at = ((v.reg[13] & 0x3f) << 10) + (mode === 0 ? 0 : mode === 3 ? line : line & ~7) * 4 + layer * 2;
  return ((v.vram[at] << 8) | v.vram[at + 1]) & 0x3ff;
}

/** The world pixel congruent to `plane` (mod `page`) nearest to `want`. */
function nearest(want: number, plane: number, page: number): number {
  let x = (want & ~(page - 1)) + (plane & (page - 1));
  if (x - want > page >> 1) x -= page;
  if (want - x > page >> 1) x += page;
  return x;
}

/**
 * Cells of the level's plane (A, or B in a level that draws on B) wholly on the console's picture
 * that differ from the layout, with the scroll now in video memory. Stops counting past `limit`;
 * "no match" when the plane is empty.
 */
export function planeMismatches(machine: Genesis, layout: Layout, limit = 0x7fffffff, layer = 0): number {
  const ram = machine.ram;
  const vdp = machine.vdp;
  const vram = vdp.vram;
  const base = planeBase(machine, layer);
  const top = nearest(word(ram, CAMERA_Y) + VIEW_OFFSET, vdp.vsram[layer] & 0xff, 256);
  let bad = 0;
  let drawn = 0;
  for (let cy = (top + 7) >> 3; cy < (top + SCREEN_HEIGHT) >> 3; cy++) {
    const line = cy * 8 - top;
    const h = hScroll(machine, layer, line);
    if (hScroll(machine, layer, line + 7) !== h) continue;
    const left = nearest(word(ram, CAMERA_X) + VIEW_OFFSET, -h, 512);
    for (let cx = (left + 7) >> 3; cx < (left + SCREEN_WIDTH) >> 3; cx++) {
      const at = base + ((cy & 31) * 64 + (cx & 63)) * 2;
      const entry = (vram[at] << 8) | vram[at + 1];
      if (entry !== 0) drawn++;
      if (entry !== cellEntry(ram, machine.rom, layout, cx, cy) && ++bad > limit) return bad;
    }
  }
  return drawn === 0 ? 0x7fffffff : bad;
}

/** The whole test for "this frame may be wide": a free-camera level, and plane A shows the layout. */
export function layoutShown(machine: Genesis): boolean {
  if (!freeLevel(machine)) return false;
  const layout = layoutOf(machine.ram, machine.rom.length)!;
  return planeMismatches(machine, layout, MISMATCH_LIMIT, levelLayer(machine)) <= MISMATCH_LIMIT;
}

/** The status display's tiles: its sprites have the priority bit and tiles $680 to $6FF. */
const HUD_TILES = [0x680, 0x700];

/**
 * The status display (the lamp and its smoke for health top-left, lives bottom-left, apples
 * bottom-right) moved into a `viewW` by `viewH` picture: each corner's block keeps the fraction of
 * the picture it has from its nearest edges on the console's (x 16 of 320 from the left is 20 of
 * 398). In every level on foot, walked by buttons, the display was the head of the sprite list and
 * no other sprite used its tiles. Marks the moved sprites 2 in `set` and writes their entries to
 * `out` (as MapSource.spriteSet and spriteEntry); returns how many moved.
 */
export function hudPlaces(vram: Uint8Array, table: number, viewW: number, viewH: number, set: Uint8Array, out: Int16Array): number {
  set.fill(0);
  const left = (viewW - SCREEN_WIDTH) >> 1;
  const top = (viewH - SCREEN_HEIGHT) >> 1;
  const at = (i: number) => (table + i * 8) & 0xffff;
  const pos = (i: number) => {
    const size = vram[at(i) + 2];
    const x = (word(vram, at(i) + 6) & 0x1ff) - 128;
    const y = (word(vram, at(i)) & 0x1ff) - 128;
    return { x, y, x1: x + (((size >> 2) & 3) + 1) * 8, y1: y + ((size & 3) + 1) * 8 };
  };
  /** Per corner (1 right, 2 bottom): the block's box. */
  const box = [0, 1, 2, 3].map(() => [0x7fff, 0x7fff, -0x8000, -0x8000]);
  const hud: number[] = [];
  for (let i = 0, n = 0; n < 80; n++) {
    const attr = word(vram, at(i) + 4);
    if ((attr & 0x8000) === 0 || (attr & 0x7ff) < HUD_TILES[0] || (attr & 0x7ff) >= HUD_TILES[1]) break;
    const p = pos(i);
    const b = box[(p.x + p.x1 < SCREEN_WIDTH ? 0 : 1) + (p.y + p.y1 < SCREEN_HEIGHT ? 0 : 2)];
    b[0] = Math.min(b[0], p.x);
    b[1] = Math.min(b[1], p.y);
    b[2] = Math.max(b[2], p.x1);
    b[3] = Math.max(b[3], p.y1);
    hud.push(i);
    i = vram[at(i) + 3] & 0x7f;
    if (i === 0) break;
  }
  const scaled = (gap: number, from: number, to: number) => Math.round((gap * to) / from);
  for (const i of hud) {
    const p = pos(i);
    const c = (p.x + p.x1 < SCREEN_WIDTH ? 0 : 1) + (p.y + p.y1 < SCREEN_HEIGHT ? 0 : 2);
    const [x0, y0, x1, y1] = box[c];
    const dx = c & 1 ? viewW - scaled(SCREEN_WIDTH - x1, SCREEN_WIDTH, viewW) - left - x1 : scaled(x0, SCREEN_WIDTH, viewW) - left - x0;
    const dy = c & 2 ? viewH - scaled(SCREEN_HEIGHT - y1, SCREEN_HEIGHT, viewH) - top - y1 : scaled(y0, SCREEN_HEIGHT, viewH) - top - y0;
    out[i * 4] = p.x + dx;
    out[i * 4 + 1] = p.y + dy;
    out[i * 4 + 2] = vram[at(i) + 2];
    out[i * 4 + 3] = word(vram, at(i) + 4);
    set[i] = 2;
  }
  return hud.length;
}

export class AladdinWideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  /** The Display row "Status bars": the status display at its place towards the edges of a bigger picture (the default), or where the console has it. */
  panelsAtEdges = true;
  readonly movesPanels = true;
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 0;
  /** Colour 1: black, past the level's ends. */
  readonly coverRgb = new Uint8Array([0, 0, 0, 0, 0, 0]);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  /** The things the game has not woken yet, drawn in the margins (sleeping.ts), and their tiles. */
  extraCount = 0;
  readonly extraEntry = new Int16Array(512 * 4);
  readonly mapTiles = new Uint8Array(0x10000);
  private readonly banked = new Map<number, number>();
  private bankUsed = 0;
  private on = false;
  private waited = 0;
  private layout: Layout | null = null;
  /** The plane that shows the level; the other one repeats. */
  private level = 0;
  /** The repeating plane's rows on the picture (world rows of the plane, from its vertical scroll). */
  private bTop = 0;
  private bBottom = 0;
  /** The repeating plane's name table as last seen, and the frames since it last changed. */
  private readonly planeB = new Uint8Array(64 * 32 * 2);
  private steady = 0;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
  }

  cover(cellX: number, cellY: number): number {
    const l = this.layout;
    return !l || cellX < 0 || cellY < 0 || cellX >= l.columns || cellY >= l.rows ? 1 : 0;
  }

  /** Read when the frame's first line is drawn, from the sprite table the frame shows. */
  ready(_renderer: WideRenderer): boolean {
    const shown = this.on && !isDark(this.machine) && layoutShown(this.machine);
    const vdp = this.machine.vdp;
    if (shown && this.panelsAtEdges)
      hudPlaces(vdp.vram, (vdp.reg[5] & 0x7e) << 9, this.viewWidth, this.viewHeight, this.spriteSet, this.spriteEntry);
    else this.spriteSet.fill(0);
    return shown;
  }

  tile(layer: number, cellX: number, cellY: number): number {
    if (layer === this.level) return this.layout ? cellEntry(this.machine.ram, this.machine.rom, this.layout, cellX, cellY) : 0;
    // The other plane repeats every 64 cells sideways; only its rows on the picture are continued.
    if (cellY < this.bTop || cellY >= this.bBottom) return 0;
    const vdp = this.machine.vdp;
    const at = planeBase(this.machine, layer) + ((cellY & 31) * 64 + (cellX & 63)) * 2;
    return (vdp.vram[at] << 8) | vdp.vram[at + 1];
  }

  /** Counts the frames the repeating plane has stayed as it is. */
  private watchPlaneB(): void {
    const vdp = this.machine.vdp;
    const base = planeBase(this.machine, 1 - levelLayer(this.machine));
    const now = vdp.vram.subarray(base, base + this.planeB.length);
    let same = true;
    for (let i = 0; i < now.length; i++) {
      if (now[i] !== this.planeB[i]) {
        same = false;
        break;
      }
    }
    if (same) this.steady++;
    else {
      this.planeB.set(now);
      this.steady = 0;
    }
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    this.watchPlaneB();
    const want = !this.forceConsole && (this.viewWidth > SCREEN_WIDTH || this.viewHeight > SCREEN_HEIGHT);
    const good = want && this.steady >= STEADY_B && layoutShown(this.machine);
    if (!good) {
      this.on = false;
      this.waited = 0;
    } else if (!this.on && (isDark(this.machine) || ++this.waited > GROW_AFTER)) {
      this.on = true;
      this.waited = 0;
    }
    this.scene = this.on ? (freeLevel(this.machine) ?? "level") : "console";
    renderer.map = this;
    renderer.around = this.on ? "map" : "none";
    this.extraCount = 0;
    if (!this.on) return renderer.setView(0, 0, 0, 0);
    this.place();
    const w = Math.max(0, this.viewWidth - SCREEN_WIDTH);
    const h = Math.max(0, this.viewHeight - SCREEN_HEIGHT);
    const m = this.machine;
    const bank = (frame: number) => this.toBank(frame);
    this.extraCount = placeCulled(m.rom, m.ram, word(m.ram, CAMERA_X), word(m.ram, CAMERA_Y), this.extraEntry, 0, bank);
    if (this.layout)
      this.extraCount = placeSleeping(
        m.rom,
        m.ram,
        this.layout.stride,
        this.layout.rows >> 1,
        word(m.ram, CAMERA_X),
        word(m.ram, CAMERA_Y),
        this.extraEntry,
        this.extraCount,
        bank,
        [-(w >> 1), -(h >> 1), SCREEN_WIDTH + w - (w >> 1), SCREEN_HEIGHT + h - (h >> 1)],
      );
    return renderer.setView(w >> 1, w - (w >> 1), h >> 1, h - (h >> 1));
  }

  /** Where a frame's tiles (copied from the ROM on first use) start in `mapTiles`, or -1. */
  private toBank(frame: number): number {
    const had = this.banked.get(frame);
    if (had !== undefined) return had;
    const tiles = frameTiles(this.machine.rom, frame);
    const count = tiles.length >> 5;
    if (count === 0) return -1;
    // A full bank starts again; a frame placed earlier this picture may show the wrong tiles once.
    if (this.bankUsed + count > 2048) {
      this.banked.clear();
      this.bankUsed = 0;
    }
    const at = this.bankUsed;
    this.mapTiles.set(tiles, at * 32);
    this.bankUsed += count;
    this.banked.set(frame, at);
    return at;
  }

  /** Each layer's world at the picture's top-left, with the scroll that goes with it (the renderer follows the chip's own scroll from there). */
  private place(): void {
    const machine = this.machine;
    const ram = machine.ram;
    this.layout = layoutOf(ram, machine.rom.length);
    const x = word(ram, CAMERA_X) + VIEW_OFFSET;
    const y = word(ram, CAMERA_Y) + VIEW_OFFSET;
    const lv = (this.level = this.primary = levelLayer(machine));
    const other = 1 - lv;
    this.originX[lv] = x;
    this.originY[lv] = y;
    this.scrollX[lv] = -x & 0x3ff;
    this.scrollY[lv] = y & 0x3ff;
    // The repeating plane in its own coordinates: the renderer places it from the chip's scroll, strip by strip.
    this.originX[other] = 0;
    this.originY[other] = 0;
    this.scrollX[other] = 0;
    this.scrollY[other] = 0;
    const top = ((machine.vdp.vsram[other] + 128) & 0xff) - 128;
    this.bTop = top >> 3;
    this.bBottom = (top + SCREEN_HEIGHT + 7) >> 3;
  }
}

export function wideView(machine: Genesis): AladdinWideView {
  return new AladdinWideView(machine);
}
