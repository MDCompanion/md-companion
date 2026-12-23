// Sonic the Hedgehog's wide view: in a normal act, the level drawn beyond the console's picture
// from the game's own level layout in work RAM. The rules (foreground from the layout, far
// background matched row by row against the cameras, or repeated) are shared with Sonic 2 in
// ../shared/chunkedlevel.ts; this file holds this game's addresses and layout format. Pure. Never
// writes the game's memory.
//
// Facts (from the Sonic Retro community's disassembly s1disasm, checked on the running game;
// addresses and formats only):
//   game mode byte $FFF600 ($0C in an act; demos, title, special stage and loading are other values);
//   camera x/y words $FFF700/$FFF704; background cameras x at $FFF708, $FFF710, $FFF718, y at $FFF70C;
//   layout $FFA400: 8 rows of $80 bytes, foreground at +0, background at +$40, one byte per 256 x 256
//   chunk (0 empty, else (id - 1) & $7F); chunks of $200 bytes at $FF0000, 16 x 16 block words
//   (id & $3FF, flips $800 and $1000); blocks of 8 bytes at $FFB000, 2 x 2 name-table entries.
//   In play: 320 wide, planes 64 x 32 cells, A at $C000, B at $E000, horizontal scroll per line.
// Objects: 128 records of $40 at $FFD000. Pieces outside the picture are drawn by
// shared/sonicobjects.ts. The status display can move to the two left corners. Entries in the ROM
// placement list that have not been loaded are not drawn: their art and mappings are chosen by
// each object's own init, which has not run.

import type { Genesis } from "../../machine/src/genesis.ts";
import { ChunkedLevelMap, ChunkedWideView, actLayout, blank, word } from "../shared/chunkedlevel.ts";
import type { ChunkedLevel } from "../shared/chunkedlevel.ts";
import { drawFarObjects } from "../shared/sonicobjects.ts";
import type { ObjectDraw, ObjectTable } from "../shared/sonicobjects.ts";

export { GROW_AFTER, actLayout } from "../shared/chunkedlevel.ts";
export const GAME_MODE = 0xf600;
export const MODE_ACT = 0x0c;
export const CAMERA_X = 0xf700;
export const CAMERA_Y = 0xf704;
/** Background cameras' x (three) and the background's y. */
export const BG_X = [0xf708, 0xf710, 0xf718];
export const BG_Y = 0xf70c;
export const LAYOUT = 0xa400;
export const CHUNKS = 0x0000;
export const BLOCKS = 0xb000;

/** The name-table entry the layout gives a world cell of the foreground (layer 0) or background (1). */
export function layoutCell(ram: Uint8Array, layer: number, cellX: number, cellY: number): number {
  if (cellX < 0 || cellY < 0) return 0;
  const wx = cellX << 3;
  const wy = cellY << 3;
  const id = ram[LAYOUT + ((wy >> 8) & 7) * 0x80 + (layer ? 0x40 : 0) + ((wx >> 8) & 0x3f)];
  if (id === 0) return 0;
  const bw = word(ram, CHUNKS + ((id - 1) & 0x7f) * 0x200 + ((wy >> 4) & 15) * 0x20 + ((wx >> 4) & 15) * 2);
  const xf = bw & 0x800 ? 1 : 0;
  const yf = bw & 0x1000 ? 1 : 0;
  const cx = (cellX & 1) ^ xf;
  const cy = (cellY & 1) ^ yf;
  return blank(word(ram, BLOCKS + (bw & 0x3ff) * 8 + (cy * 2 + cx) * 2) ^ (xf ? 0x800 : 0) ^ (yf ? 0x1000 : 0));
}

export function inAct(machine: Genesis): boolean {
  return machine.ram[GAME_MODE] === MODE_ACT && actLayout(machine);
}

/** The background layout's size in cells: out to its last column and down to its last row of chunks that hold any (32 cells a chunk). */
export function backgroundSize(ram: Uint8Array): { columns: number; rows: number } {
  let columns = 0;
  let rows = 0;
  for (let row = 0; row < 8; row++)
    for (let x = 0; x < 0x40; x++)
      if (ram[LAYOUT + row * 0x80 + 0x40 + x]) {
        rows = row + 1;
        columns = Math.max(columns, x + 1);
      }
  return { columns: columns * 32, rows: rows * 32 };
}

/** The camera's lowest y now (s1disasm v_limitbtm2). */
export const LIMIT_BOTTOM = 0xf72e;

/**
 * The foreground layout's height in rows of cells in the column of chunks holding a cell: down to
 * its last chunk there. 0 when all eight rows hold one (a level that wraps) or when the camera
 * can see below it (open space, not the level's end).
 */
export function foregroundRows(ram: Uint8Array, cellX: number): number {
  const column = (cellX >> 5) & 0x3f;
  for (let row = 7; row >= 0; row--) {
    if (!ram[LAYOUT + row * 0x80 + column]) continue;
    if (row === 7 || (row + 1) * 256 < word(ram, LIMIT_BOTTOM) + 224) return 0;
    return (row + 1) * 32;
  }
  return 0;
}

/**
 * `steadyRows`: Green Hill scrolls its clouds and water by line without redrawing those rows of
 * the far plane, which hold the level's first 512 pixels throughout, while its layout is 32
 * chunks wide (s1disasm Deform_GHZ; plane and layout compared on the running game). The rows it does redraw
 * get a new column a frame or two after the scroll first shows it.
 */
export const LEVEL: ChunkedLevel = {
  cell: layoutCell,
  inAct,
  cameraX: CAMERA_X,
  cameraY: CAMERA_Y,
  backgroundX: BG_X,
  backgroundY: BG_Y,
  backgroundSize,
  foregroundRows,
  steadyRows: true,
};

/** The object status table. */
export const OBJECTS: ObjectTable = {
  base: 0xd000,
  count: 128,
  stride: 0x40,
  cameraX: CAMERA_X,
  cameraY: CAMERA_Y,
  // Render bit 5: the mappings address is one piece (s1disasm raw mappings), confirmed against the sprite table.
  rawBit: 0x20,
  // The giant ring ($4B) stays in play but is shown only with 50 rings or more (rings: word at $FE20).
  hidden: (ram, id) => id === 0x4b && word(ram, 0xfe20) < 50,
};

// The first ten linked pieces in the revision 01 sprite table at all 19
// openings, in console coordinates. Only the palette changes on a warning.
// Match the complete group so title cards and other lists are left alone.
const DISPLAY = [
  [16, 8, 13, 0x6ca],
  [48, 8, 13, 0x6e2],
  [80, 8, 13, 0x6ea],
  [16, 24, 13, 0x6da],
  [56, 24, 13, 0x6f2],
  [16, 40, 13, 0x6d2],
  [48, 40, 1, 0x6ca],
  [64, 40, 9, 0x6fa],
  [16, 200, 5, 0x7d4],
  [32, 200, 13, 0x7d8],
];

export class SonicMap extends ChunkedLevelMap {
  constructor(machine: Genesis) {
    super(machine, LEVEL);
  }
  // Labyrinth and Scrap Brain 3 share the water palette switch (zone 1).
  get edgePalettes() {
    return this.machine.ram[0xfe10] === 1;
  }
  dx = 0;
  dy = 0;
  bottom = 0;
  // Read at the renderer's first active line, after vertical blank has
  // transferred this frame's list, including the flashing ring warning.
  override ready(): boolean {
    this.spriteSet.fill(0);
    if (!this.ok) return false;
    if (!this.dx && !this.dy && !this.bottom) return true;
    const { vram, reg } = this.machine.vdp;
    const table = (reg[5] & 0x7e) << 9;
    for (const [i, [x, y, size, tile]] of DISPLAY.entries()) {
      const at = table + i * 8;
      const attr = word(vram, at + 4);
      if (
        (word(vram, at) & 0x1ff) !== y + 128 ||
        (word(vram, at + 6) & 0x1ff) !== x + 128 ||
        vram[at + 2] !== size ||
        (attr & 0x9fff) !== (0x8000 | tile) ||
        (i + 1 < DISPLAY.length && vram[at + 3] !== i + 1)
      )
        return true;
      const base = i * 4;
      this.spriteEntry[base] = x - this.dx;
      this.spriteEntry[base + 1] = y + (y === 200 ? this.bottom : -this.dy);
      this.spriteEntry[base + 2] = size;
      this.spriteEntry[base + 3] = attr;
    }
    this.spriteSet.fill(2, 0, DISPLAY.length);
    return true;
  }
}

export class SonicWideView extends ChunkedWideView {
  /** What the last frame added outside the picture, or null before the view is on. */
  lastDraw: ObjectDraw | null = null;

  constructor(machine: Genesis) {
    super(machine, new SonicMap(machine));
  }

  readonly movesPanels = true;
  readonly aid = {
    id: "locator",
    label: "Find Sonic",
    normal: "Off",
    changed: "On",
    hint: "A yellow diamond follows Sonic just above his head during an act.",
  };
  aidOn = false;
  pointer() {
    const m = this.machine,
      r = m.ram;
    if (!this.aidOn || !inAct(m) || r[0xd000] !== 1 || r[0xfe1e] === 0) return [];
    const x = word(r, 0xd008) - word(r, CAMERA_X);
    // The foreground wraps at eight rows of 256 pixels.
    const y = ((word(r, 0xd00c) - word(r, CAMERA_Y) + 1024) & 2047) - 1024;
    return [{ x: x + (m.renderer?.left ?? 0), y: y + (m.renderer?.top ?? 0) - 28, kind: "exit" as const }];
  }

  protected sprites(): void {
    const map = this.map as SonicMap;
    const w = Math.max(0, this.viewWidth - 320),
      h = Math.max(0, this.viewHeight - 224);
    map.dx = this.panelsAtEdges ? w >> 1 : 0;
    map.dy = this.panelsAtEdges ? h >> 1 : 0;
    map.bottom = this.panelsAtEdges ? h - (h >> 1) : 0;
    this.lastDraw = drawFarObjects(this.machine, OBJECTS, this.map.extraEntry);
    this.map.extraCount = this.lastDraw.count;
  }
}

export function wideView(machine: Genesis): SonicWideView {
  return new SonicWideView(machine);
}
