// Shadowrun's current area as the game keeps it in work RAM, and its camera. Pure.
//
// The layout was first described by a public reconstruction of the game (okcmallrat's
// "Shadowrealm" notes on GitHub, its docs/main-loop-and-maps.md and docs/map-rendering.md); every
// fact below was then checked against what the game itself draws (the planes' cells against
// `cellEntry`, test/wideview.test.ts). Structure only.
//
//   $FFDDC4  word   the area's number (0 to 55), an index into 56 pointers at ROM $3232
//   $FFDDC6  96 bytes, the area's record copied from the ROM:
//     +$00, +$02  the camera's x and y, in 1/16 pixel: the area's pixel at the picture's top-left
//     +$04, +$06  the least x and y the camera takes; +$08, +$0A the most (1/16 pixel)
//     +$14, +$1C  where each layer's grid came from in the ROM (the game works on the copies)
//     +$18, +$20  each layer's block table: the ROM, or $FF6700 when the game unpacked it
//     +$24        bytes in one row of a grid (two a block)
//   $FF2700  the ground layer's grid (plane B), 7,200 bytes: one word a block of 32 x 32 pixels
//   $FF4700  the upper layer's grid (plane A), the same
//   a block is 4 x 4 name-table words in the chip's own format; the upper layer's words have
//   their priority bit turned over as they are drawn (ROM $3DAE, `eori.w #$8000` while the word
//   at $FFDF58 is negative, which it is for that layer only while the game draws it).
//
// The console shows 272 pixels of the area: the right 48 are the window plane's party panel.

import { u32 as long } from "../shared/bytes.ts";

export const AREA = 0xddc4;
export const RECORD = 0xddc6;
export const CAMERA_X = RECORD;
export const CAMERA_Y = RECORD + 2;
export const CAMERA_MIN_X = RECORD + 4;
export const CAMERA_MIN_Y = RECORD + 6;
export const CAMERA_MAX_X = RECORD + 8;
export const CAMERA_MAX_Y = RECORD + 0x0a;
export const BLOCKS_GROUND = RECORD + 0x18;
export const BLOCKS_UPPER = RECORD + 0x20;
export const ROW_BYTES = RECORD + 0x24;
export const GRID_GROUND = 0x2700;
export const GRID_UPPER = 0x4700;
export const GRID_BYTES = 7200;
/** What the game does to every word of the upper layer as it draws it. */
export const UPPER_FLIP = 0x8000;
/** How many areas the game has (pointers at ROM $3232). */
export const AREAS = 56;
/** Positions are kept in 1/16 pixel. */
export const UNITS = 16;
/** The party panel at the right of the console's picture, in pixels. */
export const PANEL_WIDTH = 48;
export const SCREEN_WIDTH = 320;
export const SCREEN_HEIGHT = 224;
/** The part of the console's picture that shows the area. */
export const FIELD_WIDTH = SCREEN_WIDTH - PANEL_WIDTH;

export function word(bytes: Uint8Array, at: number): number {
  return (bytes[at & 0xffff] << 8) | bytes[(at + 1) & 0xffff];
}

export function areaNumber(ram: Uint8Array): number {
  return word(ram, AREA);
}

/** The area's pixel at the top-left of the console's picture. */
export function camera(ram: Uint8Array): { x: number; y: number } {
  return { x: word(ram, CAMERA_X) >> 4, y: word(ram, CAMERA_Y) >> 4 };
}

/** The area's size in pixels, from the camera's limits: the game never shows anything beyond. */
export function areaSize(ram: Uint8Array): { left: number; top: number; right: number; bottom: number } {
  return {
    left: word(ram, CAMERA_MIN_X) >> 4,
    top: word(ram, CAMERA_MIN_Y) >> 4,
    right: (word(ram, CAMERA_MAX_X) >> 4) + FIELD_WIDTH,
    bottom: (word(ram, CAMERA_MAX_Y) >> 4) + SCREEN_HEIGHT,
  };
}

/** True when the record looks like a loaded area: a known number, a sane row length, block tables in the ROM or at $FF6700. */
export function areaLoaded(ram: Uint8Array, romSize: number): boolean {
  if (areaNumber(ram) >= AREAS) return false;
  const row = word(ram, ROW_BYTES);
  if (row < 2 || row > 512 || (row & 1) !== 0) return false;
  for (const at of [BLOCKS_GROUND, BLOCKS_UPPER]) {
    const p = long(ram, at);
    if (!(p < romSize || (p >= 0xff0000 && p <= 0xffffff))) return false;
  }
  const size = areaSize(ram);
  return size.right > size.left && size.bottom > size.top;
}

/**
 * The name-table word of cell (cellX, cellY) (8 x 8 pixels, counted from the area's top-left) of
 * a layer: 0 = the upper layer (plane A), 1 = the ground (plane B). 0 outside the grid.
 */
export function cellEntry(rom: Uint8Array, ram: Uint8Array, layer: number, cellX: number, cellY: number): number {
  const row = word(ram, ROW_BYTES);
  if (cellX < 0 || cellY < 0 || (cellX >> 2) * 2 >= row) return 0;
  const at = (cellY >> 2) * row + (cellX >> 2) * 2;
  if (at + 1 >= GRID_BYTES) return 0;
  const block = word(ram, (layer === 0 ? GRID_UPPER : GRID_GROUND) + at);
  const table = long(ram, layer === 0 ? BLOCKS_UPPER : BLOCKS_GROUND);
  const off = block * 32 + ((cellY & 3) * 4 + (cellX & 3)) * 2;
  let entry: number;
  if (table >= 0xff0000) entry = word(ram, (table + off) & 0xffff);
  else if (table + off + 1 < rom.length) entry = (rom[table + off] << 8) | rom[table + off + 1];
  else return 0;
  return layer === 0 ? entry ^ UPPER_FLIP : entry;
}
