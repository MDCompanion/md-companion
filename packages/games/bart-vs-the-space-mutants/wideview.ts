// The Simpsons: Bart vs. the Space Mutants' wide view: in a level that scrolls sideways, the street
// drawn past the console's picture from the level's own column tables in the ROM, through the
// renderer's "map" source. The console's size everywhere else.
//
// How the game draws a level: its column
// streamer (ROM $25B98-$25C40) draws plane A one column at a time from two ROM tables whose
// addresses it keeps in work RAM:
//   layout  longword $FF032C: one word per two columns (16 pixels), a byte offset into the columns;
//   columns longword $FF0330: 22 words per column (44 bytes), the second column of a pair 44 bytes on;
// each word plus the tile base (word $FF0304, a video-memory address, divided by 32) is the
// name-table entry. Rows drawn: 21 (lines 0-167), or 22 when word $FF019E is not zero.
// Camera: word $FF01CA (the x the chip shows; $FF01C8 is the next one). Right end: word $FF01D2
// is the furthest camera x, so the level is ($FF01D2 + 321) pixels wide (level 1: 12,800).
// Plane B is a fixed 512-pixel picture (sky, clouds, houses, fence) scrolled per 8-line row at
// its own speeds: it is repeated sideways. Below the street both planes hold the status bar with
// no scroll. Its boxes can move independently out to the edges of the new width.

import { watchPieces } from "./objects.ts";
import { placeStatusLine } from "./hud.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { isDark } from "../shared/fog.ts";
import { u16 as word, u32 as long } from "../shared/bytes.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The picture grows at a dark frame, or after this many frames in a level in a row. */
const GROW_AFTER = 60;
/** Cells of plane A on the picture that may differ from the map (a column being streamed in, things the game paints). */
export const MISMATCH_LIMIT = 48;

export const LAYOUT_POINTER = 0x032c;
export const COLUMNS_POINTER = 0x0330;
export const TILE_BASE = 0x0304;
export const TALL_COLUMNS = 0x019e;
// $25EB6 advances the ring and the world by the same delta. After a door
// or a level start their zero points can differ (power plant: 0 vs 1008).
const NEXT_X = 0x1c8;
const RING_X = 0x1cc;
export const CAMERA_X = 0x01ca;
export const CAMERA_LAST = 0x01d2;
/** Bytes per column in the column table (22 words). */
export const COLUMN_BYTES = 0x2c;

/** Cell rows of the street the streamer draws: 21, or 22. */
export function streetRows(ram: Uint8Array): number {
  return word(ram, TALL_COLUMNS) !== 0 ? 22 : 21;
}

/** Columns (8 pixels) in the level: from the furthest camera x. */
export function levelColumns(ram: Uint8Array): number {
  const end = (word(ram, CAMERA_LAST) + SCREEN_WIDTH + 1) >> 3;
  // The opening clamps in the museum and plant extend beyond the ROM layout.
  // One byte per column on average. Never read the column data as offsets.
  const span = long(ram, COLUMNS_POINTER) - long(ram, LAYOUT_POINTER);
  return span > 0 ? Math.min(end, span) : end;
}

/** The name-table entry of world cell (cellX, cellY) of the level, or 0 outside it. */
export function streetEntry(rom: Uint8Array, ram: Uint8Array, cellX: number, cellY: number): number {
  if (cellX < 0 || cellY < 0 || cellY >= streetRows(ram) || cellX >= levelColumns(ram)) return 0;
  const layout = long(ram, LAYOUT_POINTER) + (cellX & ~1);
  if (layout + 2 > rom.length) return 0;
  const at = long(ram, COLUMNS_POINTER) + word(rom, layout) + (cellX & 1) * COLUMN_BYTES + cellY * 2;
  if (at + 2 > rom.length) return 0;
  return (word(rom, at) + (word(ram, TILE_BASE) >> 5)) & 0xffff;
}

/** The screen as the streamer leaves it: the tables in the ROM, per-row (or no) horizontal scroll, a 64 x 32 plane, no vertical scroll. */
export function streetTables(machine: Genesis): boolean {
  const reg = machine.vdp.reg;
  if ((reg[11] & 7) !== 0 && (reg[11] & 7) !== 2) return false;
  if ((reg[12] & 0x81) !== 0x81) return false;
  if ((reg[16] & 0x33) !== 0x01) return false;
  if ((machine.vdp.vsram[0] & 0x3ff) !== 0) return false;
  const ram = machine.ram;
  const rom = machine.rom;
  const layout = long(ram, LAYOUT_POINTER);
  const columns = long(ram, COLUMNS_POINTER);
  if (layout < 0x200 || columns < 0x200 || layout >= rom.length || columns >= rom.length || (layout | columns) & 1) return false;
  const cols = levelColumns(ram);
  if (cols < SCREEN_WIDTH >> 3 || layout + cols > rom.length) return false;
  return word(ram, CAMERA_X) <= word(ram, CAMERA_LAST);
}

/** Plane A's or B's horizontal scroll for picture line `line`, 0 to 1023. */
function hScroll(machine: Genesis, layer: number, line: number): number {
  const v = machine.vdp;
  const mode = v.reg[11] & 3;
  const at = ((v.reg[13] & 0x3f) << 10) + (mode === 0 ? 0 : line & ~7) * 4 + layer * 2;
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
 * Cells of plane A wholly on the console's picture (the street rows) that differ from the map,
 * with the scroll now in video memory. Stops counting past `limit`.
 */
export function streetMismatches(machine: Genesis, limit = 0x7fffffff): number {
  const ram = machine.ram;
  const vram = machine.vdp.vram;
  const reg = machine.vdp.reg;
  const offset = word(ram, NEXT_X) - word(ram, RING_X);
  const camX = nearest(word(ram, CAMERA_X), offset - hScroll(machine, 0, 0), 512);
  const base = (reg[2] & 0x38) << 10;
  const rows = streetRows(ram);
  let bad = 0;
  let drawn = 0;
  for (let cx = (camX + 7) >> 3; cx < (camX + SCREEN_WIDTH) >> 3; cx++) {
    for (let cy = 0; cy < rows; cy++) {
      const at = base + (cy * 64 + ((cx - (offset >> 3)) & 63)) * 2;
      const entry = (vram[at] << 8) | vram[at + 1];
      if (entry !== 0) drawn++;
      if (entry !== streetEntry(machine.rom, ram, cx, cy) && ++bad > limit) return bad;
    }
  }
  return drawn === 0 ? 0x7fffffff : bad;
}

export class BartWideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  readonly movesPanels = true;
  panelsAtEdges = false; // The player sets this from Status bars before each frame.
  private readonly pieces: ReturnType<typeof watchPieces>;
  get extraCount() {
    return this.pieces.extraCount;
  }
  get extraEntry() {
    return this.pieces.extraEntry;
  }
  private readonly statusRow = new Uint32Array(SCREEN_WIDTH);
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 0;
  /** Colour 1: black, beside the status bar and past the ends of the level. */
  readonly coverRgb = new Uint8Array([0, 0, 0, 0, 0, 0]);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  private barShown = false;
  private on = false;
  private waited = 0;
  private rows = 21;
  private columns = 0;
  private bBase = 0;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.pieces = watchPieces(machine);
    // The standard renderer moves only strips at the top and right. Finish the bottom
    // lines here, after the console and both margins have been composed.
    const render = machine.vdp.onLine;
    const r = wideRenderer(machine);
    if (render && r)
      machine.vdp.onLine = (y) => {
        render(y);
        if (y !== SCREEN_HEIGHT - 1 || r.map !== this || !r.mapDrawn || !this.panelsAtEdges || !this.barShown) return;
        // Work upwards so a small bottom margin never overwrites an unread line.
        for (let source = y; source >= this.rows * 8; source--) placeStatusLine(r, source, source - this.rows * 8, this.statusRow);
      };
  }

  cover(cellX: number, cellY: number): number {
    return cellY < 0 || cellY >= this.rows || cellX < 0 || cellX >= this.columns ? 1 : 0;
  }

  ready(_renderer: WideRenderer): boolean {
    if (!this.on || isDark(this.machine) || !streetTables(this.machine)) return false;
    // Instructions replace the whole strip at level start. Leave those lines intact.
    this.barShown = (word(this.machine.vdp.vram, this.bBase + this.rows * 128 + 12) & 0x7ff) === 0x6e5;
    return streetMismatches(this.machine, MISMATCH_LIMIT) <= MISMATCH_LIMIT;
  }

  /** Layer 0: the street from the ROM tables. Layer 1: plane B as the chip holds it, repeated sideways. */
  tile(layer: number, cellX: number, cellY: number): number {
    if (layer === 0) return streetEntry(this.machine.rom, this.machine.ram, cellX, cellY);
    if (cellY < 0 || cellY >= this.rows) return 0;
    const vram = this.machine.vdp.vram;
    const at = this.bBase + ((cellY & 31) * 64 + (cellX & 63)) * 2;
    return (vram[at] << 8) | vram[at + 1];
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const want = !this.forceConsole && this.viewWidth > SCREEN_WIDTH;
    const good = want && streetTables(this.machine) && streetMismatches(this.machine, MISMATCH_LIMIT) <= MISMATCH_LIMIT;
    if (!good) {
      this.on = false;
      this.waited = 0;
    } else if (!this.on && (isDark(this.machine) || ++this.waited > GROW_AFTER)) {
      this.on = true;
      this.waited = 0;
    }
    this.scene = this.on ? "level" : "console";
    renderer.map = this;
    renderer.around = this.on ? "map" : "none";
    if (!this.on) return renderer.setView(0, 0, 0, 0);
    this.place();
    const w = Math.max(0, this.viewWidth - SCREEN_WIDTH);
    const h = Math.max(0, this.viewHeight - SCREEN_HEIGHT);
    return renderer.setView(w >> 1, w - (w >> 1), h >> 1, h - (h >> 1));
  }

  /** Where each layer's world sits at the picture's top-left, with the scroll that goes with it. */
  private place(): void {
    const m = this.machine;
    const ram = m.ram;
    const camX = word(ram, NEXT_X);
    this.rows = streetRows(ram);
    this.columns = levelColumns(ram);
    this.originX[0] = camX;
    this.originY[0] = 0;
    this.scrollX[0] = -word(ram, RING_X) & 0x3ff;
    this.scrollY[0] = 0;
    // Plane B is its own world, one 512-pixel page repeated: placed by each row's scroll alone.
    this.originX[1] = 0;
    this.originY[1] = 0;
    this.scrollX[1] = 0;
    this.scrollY[1] = 0;
    this.bBase = (m.vdp.reg[4] & 0x07) << 13;
  }
}

export function wideView(machine: Genesis): BartWideView {
  return new BartWideView(machine);
}
