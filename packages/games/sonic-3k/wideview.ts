// Sonic 3 & Knuckles' wide view (the 4 MB locked-on file): in a normal one-player act, the level
// drawn beyond the console's picture from the game's own level layout in work RAM, by the rules
// shared with Sonic the Hedgehog and Sonic 2 (../shared/chunkedlevel.ts): foreground
// from the layout while plane A equals it cell for cell, far background matched row by row against
// the cameras or repeated. This file holds this game's addresses and layout format. Pure. Never
// writes the game's memory.
//
// Facts (from the Sonic Retro community's disassembly skdisasm,
// sonic3k.constants.asm, checked on the running game; addresses and formats only):
//   game mode byte $FFF600 ($0C in a level; 4 the title, $4C the save select, $8C a level
//   loading); competition (two-player) levels also run in game mode $0C (the disassembly's mode
//   table), not checked here: `inAct` refuses an interlaced chip, and the cell-for-cell guard
//   anything whose plane A is not the layout;
//   camera x/y words $FFEE78/$FFEE7C (the integer part of longs); background camera x $FFEE8C,
//   y $FFEE90;
//   layout header $FF8000: four words (foreground chunks per row, background chunks per row,
//   foreground rows, background rows), then from $FF8008 32 pairs of row pointers (foreground,
//   background; low 16 bits of a work RAM address), each row one byte per 128 x 128 chunk (the
//   chunk's number itself); chunks of $80 bytes at $FF0000, 8 x 8 block words (id & $3FF, flips
//   $400 and $800); blocks of 8 bytes at $FF9000, 2 x 2 name-table entries.
//   In play: 320 wide, planes 64 x 32 cells, A at $C000, B at $E000, horizontal scroll per line.
// Objects: 110 records of $4A from $FFB000. The sprite builder (ROM $1AD20) subtracts the camera
// copy at $FFEE80/$FFEE84. A piece is 6 bytes. Pieces outside the picture are drawn by
// shared/sonicobjects.ts. An object with several sprites at their own positions (render bit 6)
// is left out. Rings come from the ring list (rings.ts), outside the picture only.

import type { Genesis } from "../../machine/src/genesis.ts";
import { ChunkedLevelMap, ChunkedWideView, actLayout, blank, word } from "../shared/chunkedlevel.ts";
import type { ChunkedLevel } from "../shared/chunkedlevel.ts";
import { drawFarObjects } from "../shared/sonicobjects.ts";
import type { ObjectDraw, ObjectTable } from "../shared/sonicobjects.ts";
import { appendFarRings } from "./rings.ts";

export const GAME_MODE = 0xf600;
export const MODE_LEVEL = 0x0c;
export const ZONE = 0xfe10;
export const CAMERA_X = 0xee78;
export const CAMERA_Y = 0xee7c;
/** The background camera's x and y. */
export const BG_X = [0xee8c];
export const BG_Y = 0xee90;
export const LAYOUT = 0x8000;
export const CHUNKS = 0x0000;
export const BLOCKS = 0x9000;

/**
 * How many chunks a row of the background's layout repeats over: the leading contiguous run of
 * non-zero chunks from column 0 (falling back to the last non-zero chunk if column 0 is 0).
 * In Angel Island act 1 rows 2-3 hold 4 chunks of sky at 0-3, zeros at 4-31, and a second scene
 * at 32-35; taking the leading run keeps the sky repeating cleanly without leaking the later scene.
 */
export function backgroundWidth(ram: Uint8Array, row: number): number {
  const cols = word(ram, LAYOUT + 2);
  const rows = word(ram, LAYOUT + 6);
  if (row < 0 || row >= rows || row >= 32) return 0;
  const ptr = word(ram, LAYOUT + 8 + row * 4 + 2);
  let n = 0;
  while (n < cols && ram[(ptr + n) & 0xffff] !== 0) n++;
  if (n > 0) return n;
  let last = cols;
  while (last > 0 && ram[(ptr + last - 1) & 0xffff] === 0) last--;
  return last;
}

/**
 * The name-table entry the layout gives a world cell of the foreground (layer 0) or background (1).
 * Background rows carry on left of column 0 and past their populated width as the same row again
 * (as in Sonic 2): the far planes wrap horizontally when scrolled by line with camera x at 0.
 */
export function layoutCell(ram: Uint8Array, layer: number, cellX: number, cellY: number): number {
  const bw = blockAt(ram, layer, cellX, cellY);
  if (bw === null) return 0;
  const xf = bw & 0x400 ? 1 : 0;
  const yf = bw & 0x800 ? 1 : 0;
  const cx = (cellX & 1) ^ xf;
  const cy = (cellY & 1) ^ yf;
  return blank(word(ram, BLOCKS + (bw & 0x3ff) * 8 + (cy * 2 + cx) * 2) ^ (xf ? 0x800 : 0) ^ (yf ? 0x1000 : 0));
}

export function blockAt(ram: Uint8Array, layer: number, cellX: number, cellY: number): number | null {
  if (cellY < 0 || (cellX < 0 && !layer)) return null;
  const row = cellY >> 4;
  if (row >= word(ram, LAYOUT + 4 + layer * 2) || row >= 32) return null;
  const cols = word(ram, LAYOUT + layer * 2);
  const ptr = word(ram, LAYOUT + 8 + row * 4 + layer * 2);
  let col = cellX >> 4;
  if (!layer) {
    if (col >= cols) return null;
  } else if (col < 0 || col >= cols || ram[(ptr + col) & 0xffff] === 0) {
    const width = backgroundWidth(ram, row);
    if (!width) return null;
    col = ((col % width) + width) % width;
  }
  const id = ram[(ptr + col) & 0xffff];
  return word(ram, CHUNKS + id * 0x80 + ((cellY >> 1) & 7) * 0x10 + ((cellX >> 1) & 7) * 2);
}

/** A one-player level: game mode $0C, no interlace, the chip in the act's layout. */
export function inAct(machine: Genesis): boolean {
  return machine.ram[GAME_MODE] === MODE_LEVEL && (machine.vdp.reg[12] & 6) === 0 && actLayout(machine);
}

/**
 * `steadyRows`: as in Sonic 1, far parallax strips scrolled per line without redrawing plane B stay
 * repeated once they leave the first 192 pixels, and redrawn rows hold their camera across brief
 * gaps. `matchForegroundCamera: false`: far rows never follow the foreground camera (`$FFEE78`),
 * preventing wrapped background rows from matching it far down an act.
 */
export const LEVEL: ChunkedLevel = {
  cell: layoutCell,
  inAct,
  cameraX: CAMERA_X,
  cameraY: CAMERA_Y,
  backgroundX: BG_X,
  backgroundY: BG_Y,
  steadyRows: true,
  matchForegroundCamera: false,
};

/**
 * The object status table. The camera words are the copy the sprite builder subtracts.
 * The id is the code address at the start of the record (skdisasm `code`).
 */
export const OBJECTS = {
  base: 0xb000,
  count: 110,
  stride: 0x4a,
  cameraX: 0xee80,
  cameraY: 0xee84,
  pieces: "s3",
  rawBit: 0x20,
  renderAt: 4,
  artAt: 0x0a,
  mapAt: 0x0c,
  xAt: 0x10,
  yAt: 0x14,
  frameAt: 0x22,
  priorityAt: 8,
  priorityBytes: 2,
  idAt: 0,
  idBytes: 4,
} satisfies ObjectTable;

// Read the table on the first rendered line: the rings label flashes and
// changes the index of the lives counter even while standing still.
class ActMap extends ChunkedLevelMap {
  edges = false;
  width = 320;
  height = 224;
  override ready() {
    this.spriteSet.fill(0);
    if (!super.ready()) return false;
    if (!this.edges) return true;
    const { reg, vram: v } = this.machine.vdp;
    const base = (reg[5] & 126) << 9;
    const left = (this.width - 320) >> 1,
      top = (this.height - 224) >> 1;
    const dx = Math.round((16 * this.width) / 320) - left - 16;
    const gap = Math.round((8 * this.height) / 224);
    for (let i = 0, n = 0; n < 10; n++) {
      const p = base + 8 * i;
      const attr = word(v, p + 4),
        tile = attr & 0x7ff;
      const x = (word(v, p + 6) & 511) - 128,
        y = (word(v, p) & 511) - 128;
      const upper = (y === 8 || y === 24 || y === 40) && x >= 16 && x <= 80 && tile >= 0x6ca && tile <= 0x6fa;
      const lower = y === 200 && ((x === 16 && tile === 0x7d4) || (x === 32 && tile === 0x7d8));
      if (!(attr & 0x8000) || (!upper && !lower)) break;
      this.spriteSet[i] = 2;
      const dy = upper ? gap - 8 - top : this.height - gap - 216 - top;
      this.spriteEntry.set([x + dx, y + dy, v[p + 2], attr], i * 4);
      i = v[p + 3] & 127;
      if (!i || i >= 80) break;
    }
    return true;
  }
}

export class Sonic3kWideView extends ChunkedWideView {
  readonly movesPanels = true;
  declare readonly map: ActMap;
  /** What the last frame added outside the picture, or null before the view is on. */
  lastDraw: ObjectDraw | null = null;
  /** Rings added after the objects on the last frame. */
  lastRings = 0;

  constructor(machine: Genesis) {
    super(machine, new ActMap(machine, LEVEL));
  }

  protected sprites(): void {
    this.map.edges = this.panelsAtEdges;
    this.map.width = this.viewWidth;
    this.map.height = this.viewHeight;
    this.lastDraw = drawFarObjects(this.machine, OBJECTS, this.map.extraEntry);
    this.lastRings = appendFarRings(this.machine, this.map.extraEntry, this.lastDraw.count, this.viewWidth, this.viewHeight);
    this.map.extraCount = this.lastDraw.count + this.lastRings;
  }
}

export function wideView(machine: Genesis): Sonic3kWideView {
  return new Sonic3kWideView(machine);
}
