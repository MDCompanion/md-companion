// Sonic the Hedgehog 2's wide view: in a normal one-player act, the level drawn beyond the
// console's picture from the game's own level layout in work RAM, by the rules shared with Sonic
// the Hedgehog (../shared/chunkedlevel.ts): foreground from the layout while plane A
// equals it cell for cell, far background matched row by row against the cameras or repeated.
// This file holds this game's addresses and layout format. Pure. Never writes the game's memory.
//
// Facts (from the Sonic Retro community's disassembly s2disasm,
// s2.constants.asm, checked on the running game; addresses and formats only):
//   game mode byte $FFF600 ($0C in a level; title 4, demo 8, special stage $10, ending $20 and the
//   menus are other values); two-player flag word $FFFFD8 (0 in one-player play);
//   camera x/y words $FFEE00/$FFEE04; background cameras x at $FFEE08, $FFEE10, $FFEE18, y at $FFEE0C;
//   layout $FF8000: 16 rows of $100 bytes, foreground at +0, background at +$80, one byte per
//   128 x 128 chunk (the chunk's number itself); chunks of $80 bytes at $FF0000, 8 x 8 block words
//   (id & $3FF, flips $400 and $800); blocks of 8 bytes at $FF9000, 2 x 2 name-table entries.
//   In play: 320 wide, planes 64 x 32 cells, A at $C000, B at $E000, horizontal scroll per line.
// Objects: records of $40 from $FFB000 (16 reserved, $70 dynamic, then the level-only slots).
// The sprite builder subtracts the camera copy at $FFEEF0/$FFEEF4, and a piece is 8 bytes
// (sonicretro/s2disasm BuildSprites and DrawSprite). Pieces outside the picture are drawn by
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
export const TWO_PLAYER = 0xffd8;
export const ZONE = 0xfe10;
export const CAMERA_X = 0xee00;
export const CAMERA_Y = 0xee04;
/** Background cameras' x (three) and the background's y. */
export const BG_X = [0xee08, 0xee10, 0xee18];
export const BG_Y = 0xee0c;
export const LAYOUT = 0x8000;
export const CHUNKS = 0x0000;
export const BLOCKS = 0x9000;

/** How many chunks a row of the background's layout holds: out to its last chunk that is not chunk 0. */
export function backgroundWidth(ram: Uint8Array, row: number): number {
  const at = LAYOUT + (row & 15) * 0x100 + 0x80;
  let n = 0x80;
  while (n > 0 && ram[at + n - 1] === 0) n--;
  return n;
}

/**
 * The name-table entry the layout gives a world cell of the foreground (layer 0) or background (1).
 * A row of the background carries on past its last chunk, and left of its first, as the same row
 * again: the far planes repeat along a row, and several zones scroll theirs by line with the
 * background cameras left at 0 (s2disasm SwScrl_EHZ), so a row's place in the level may be left
 * of 0 or past the row's end.
 */
export function layoutCell(ram: Uint8Array, layer: number, cellX: number, cellY: number): number {
  if (cellY < 0 || (cellX < 0 && !layer)) return 0;
  const wy = cellY << 3;
  const row = LAYOUT + ((wy >> 7) & 15) * 0x100 + (layer ? 0x80 : 0);
  let column = cellX >> 4;
  if (layer && (column < 0 || column > 0x7f || ram[row + column] === 0)) {
    const width = backgroundWidth(ram, wy >> 7);
    if (width && (column < 0 || column >= width)) column = ((column % width) + width) % width;
  }
  const wx = cellX << 3;
  const id = ram[row + (column & 0x7f)];
  const bw = word(ram, CHUNKS + id * 0x80 + ((wy >> 4) & 7) * 0x10 + ((wx >> 4) & 7) * 2);
  const xf = bw & 0x400 ? 1 : 0;
  const yf = bw & 0x800 ? 1 : 0;
  const cx = (cellX & 1) ^ xf;
  const cy = (cellY & 1) ^ yf;
  return blank(word(ram, BLOCKS + (bw & 0x3ff) * 8 + (cy * 2 + cx) * 2) ^ (xf ? 0x800 : 0) ^ (yf ? 0x1000 : 0));
}

/** A one-player level: game mode $0C, the two-player flag clear, no interlace, the chip in the act's layout. */
export function inAct(machine: Genesis): boolean {
  const ram = machine.ram;
  return (
    ram[GAME_MODE] === MODE_LEVEL &&
    ram[TWO_PLAYER] === 0 &&
    ram[TWO_PLAYER + 1] === 0 &&
    (machine.vdp.reg[12] & 6) === 0 &&
    actLayout(machine)
  );
}

export const LEVEL: ChunkedLevel = { cell: layoutCell, inAct, cameraX: CAMERA_X, cameraY: CAMERA_Y, backgroundX: BG_X, backgroundY: BG_Y };

/**
 * The object status table. The camera words are the copy BuildSprites subtracts.
 * Ids 2 and 152 are left out: on the walked level their pieces do not equal the sprite
 * table (the art word is not the tile the table holds, and the position changes during the frame).
 */
export const OBJECTS: ObjectTable = {
  base: 0xb000,
  count: 144,
  stride: 0x40,
  cameraX: 0xeef0,
  cameraY: 0xeef4,
  pieces: "s2",
  omit: [2, 152],
};

// The first ten entries in the one-player sprite table on the five starts in
// test/act.test.ts. Require the complete shape. Palette bits change as RINGS flashes.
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
export function moveDisplay(v: Uint8Array, table: number, width: number, height: number, map: ChunkedLevelMap) {
  map.spriteSet.fill(0);
  for (const [i, [x, y, size, tile]] of DISPLAY.entries()) {
    const a = table + i * 8;
    if (
      word(v, a) !== y + 128 ||
      word(v, a + 6) !== x + 128 ||
      v[a + 2] !== size ||
      v[a + 3] !== i + 1 ||
      (word(v, a + 4) & 0x9fff) !== (0x8000 | tile)
    )
      return;
  }
  const dx = (width - 320) >> 1,
    dy = (height - 224) >> 1;
  for (const [i, [x, y, size]] of DISPLAY.entries()) {
    map.spriteSet[i] = 2;
    const at = i * 4;
    map.spriteEntry[at] = x - dx;
    map.spriteEntry[at + 1] = y + (y === 200 ? height - 224 - dy : -dy);
    map.spriteEntry[at + 2] = size;
    map.spriteEntry[at + 3] = word(v, table + i * 8 + 4);
  }
}

export class Sonic2WideView extends ChunkedWideView {
  /** What the last frame added outside the picture, or null before the view is on. */
  lastDraw: ObjectDraw | null = null;
  /** Rings added after the objects on the last frame. */
  lastRings = 0;

  constructor(machine: Genesis) {
    super(machine, new ChunkedLevelMap(machine, LEVEL));
  }

  readonly movesPanels = true;
  aid = {
    id: "locator",
    label: "Find player",
    normal: "Off",
    changed: "On",
    hint: "A yellow diamond follows the first player while the act clock runs.",
  };
  aidOn = false;
  pointer() {
    const m = this.machine,
      r = m.ram;
    // Update_HUD_timer in s2.constants.asm, off during the score tally.
    if (!this.aidOn || !inAct(m) || !r[OBJECTS.base] || !r[0xfe1e]) return [];
    const x = word(r, OBJECTS.base + 8) - word(r, CAMERA_X);
    const y = ((word(r, OBJECTS.base + 12) - word(r, CAMERA_Y) + 1024) & 2047) - 1024;
    return [{ x: x + (m.renderer?.left ?? 0), y: y + (m.renderer?.top ?? 0) - 28, kind: "exit" as const }];
  }
  protected sprites(): void {
    const v = this.machine.vdp;
    if (this.panelsAtEdges) moveDisplay(v.vram, (v.reg[5] & 0x7e) << 9, this.viewWidth, this.viewHeight, this.map);
    else this.map.spriteSet.fill(0);
    this.lastDraw = drawFarObjects(this.machine, OBJECTS, this.map.extraEntry);
    this.lastRings = appendFarRings(this.machine, this.map.extraEntry, this.lastDraw.count, this.viewWidth, this.viewHeight);
    this.map.extraCount = this.lastDraw.count + this.lastRings;
  }
}

export function wideView(machine: Genesis): Sonic2WideView {
  return new Sonic2WideView(machine);
}
