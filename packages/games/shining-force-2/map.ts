// The current map as the game keeps it in work RAM: layout, block definitions, camera. Pure.
// tools/mapshot.ts draws the whole map this way; with --check it compares the part under the camera
// with the console's own picture.

import { MAP } from "./memory-map.ts";

/** A map is at most 64 x 64 blocks; a block is 3 x 3 tiles, 24 x 24 pixels. */
export const MAP_BLOCKS = 64;
export const BLOCK_PIXELS = 24;
/** Positions and camera are kept in units of 1/16 pixel: 384 per block. */
export const UNITS_PER_PIXEL = 16;
export const UNITS_PER_BLOCK = BLOCK_PIXELS * UNITS_PER_PIXEL;

/** The screen's top row shows the map row this many pixels below the camera's Y. */
export const SCREEN_TOP = 8;

const LAYOUT = MAP.layout.addr;
const BLOCKS = MAP.blocks.addr;
const VIEW_A = MAP.viewA.addr;
const VIEW_B = MAP.viewB.addr;
const MAP_PLANE = MAP.mapPlane.addr;

/** Layout word bits. */
export const BLOCK_INDEX = 0x03ff;
export const SQUARE_TYPE = 0x3c00;
export const PASS_CLASS = 0xc000;
export const OBSTRUCTED = 0xc000;

const word = (ram: Uint8Array, at: number) => (ram[at & 0xffff] << 8) | ram[(at + 1) & 0xffff];

/** The layout word of map square (x, y): block number in the low 10 bits, flags above. */
export function layoutWord(ram: Uint8Array, x: number, y: number): number {
  return word(ram, LAYOUT + (MAP_BLOCKS * y + x) * 2);
}

/** The nine tile words of a block, row by row, in the video chip's own format. */
export function blockTiles(ram: Uint8Array, block: number): number[] {
  const out: number[] = [];
  for (let t = 0; t < 9; t++) out.push(word(ram, BLOCKS + block * 18 + t * 2));
  return out;
}

/**
 * Which plane holds the map: 0 = plane B (plane A then shows the upper layer: roofs), 1 = plane A
 * (plane B then shows a background). The game's byte is 0 or $FF.
 */
export function mapPlane(ram: Uint8Array): number {
  return ram[MAP_PLANE] !== 0 ? 1 : 0;
}

/** The top-left corner of what a plane shows, in map pixels. */
export function viewPixels(ram: Uint8Array, plane: number): { x: number; y: number } {
  const at = plane === 1 ? VIEW_A : VIEW_B;
  return { x: Math.floor(word(ram, at) / UNITS_PER_PIXEL), y: Math.floor(word(ram, at + 2) / UNITS_PER_PIXEL) };
}

/** True when the layout lets a walker onto the square (the top two bits are not both set). */
export function walkable(ram: Uint8Array, x: number, y: number): boolean {
  if (x < 0 || y < 0 || x >= MAP_BLOCKS || y >= MAP_BLOCKS) return false;
  return (layoutWord(ram, x, y) & PASS_CLASS) !== OBSTRUCTED;
}
