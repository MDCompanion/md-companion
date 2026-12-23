// Far sprites from the maze's object records. Reads work RAM only.
//
// A record holds its own sprite entry in the chip's format from +$06: the y word, the size byte
// (+$08), the attribute word (+$0A, the "look") and the x word. Over a walk every sprite the game
// showed had its record's size byte and attribute word, so a record nobody has seen yet is drawn
// with the right pattern, palette and flips straight from the record.
//
// The game finds what stands where through a grid of record pointers, one long a maze square
// (ROM $01D6E2: base $FFC246, row * 128 + column * 4, columns masked to 32). It reads only the
// squares near the camera; the far reader below reads the same grid for the squares in the
// bigger picture, wrapping at 32 squares as the grid, the maze and the plane do.
//
// From the game's sprite builder (ROM $01BA06-$01BE38):
//   - camera words are $FFE740 (x) and $FFE742 (y), with anchor offsets -4 and -8;
//   - each record adds its own signed offset words at +$0E (x) and +$10 (y) (0,0 for 3x3
//     $0A00 sprites; +4,+8 for 2x2 $0500 sprites such as keys);
//   - records the game puts into its own sprite table are listed as pointers to record +$06
//     in $FFEB78 (count at $FFEB74) and $FFED78 (count at $FFEB76), uploaded to VRAM on the
//     next blanking (one frame later).

import type { Genesis } from "../../machine/src/genesis.ts";
import { u16 as word, u32 as long } from "../shared/bytes.ts";

/**
 * Where the records sat on the measured walks, and their stride: for the tests. The reader does
 * not depend on it (the pool was elsewhere on another visit); it follows the grid.
 */
export const POOL_SEEN = 0x8d90;
export const STRIDE = 0x26;
/** Work RAM offset of the actual camera X read by the VDP scroll ($01B830) and sprite builder ($01BA06). */
export const CAMERA_ACTUAL_X = 0xe740;
/** Anchor offset subtracted by the sprite builder ($01BA10..$01BD9E: camX - 124, camY - 120). */
export const SPRITE_ANCHOR_X = 4;
export const SPRITE_ANCHOR_Y = 8;
/** Work RAM lists of pointers to record+$06 built by $01BA06 for the next frame's VDP sprite table. */
const DRAW_COUNT_1 = 0xeb74;
const DRAW_COUNT_2 = 0xeb76;
const DRAW_LIST_1 = 0xeb78;
const DRAW_LIST_2 = 0xed78;
const SCREEN_W = 320;
const SCREEN_H = 224;

export interface SatSprite {
  x: number;
  y: number;
  size: number;
  attr: number;
  tile: number;
}

/** Reads every active entry of the chip's sprite attribute table. */
export function readSat(machine: Genesis): SatSprite[] {
  const vram = machine.vdp.vram;
  const table = (machine.vdp.reg[5] & 0x7e) << 9;
  const out: SatSprite[] = [];
  let link = 0;
  for (let n = 0; n < 80; n++) {
    const at = (table + link * 8) & 0xffff;
    const y = (((vram[at] << 8) | vram[at + 1]) & 0x1ff) - 128;
    const size = vram[at + 2] & 0x0f;
    const next = vram[at + 3] & 0x7f;
    const attr = ((vram[at + 4] << 8) | vram[at + 5]) & 0xffff;
    const x = (((vram[at + 6] << 8) | vram[at + 7]) & 0x1ff) - 128;
    out.push({ x, y, size, attr, tile: attr & 0x7ff });
    if (next === 0) break;
    link = next;
  }
  return out;
}

/** Work RAM offsets of records already placed into the game's own draw lists ($FFEB78/$FFED78). */
export function drawnByGame(ram: Uint8Array): Set<number> {
  const out = new Set<number>();
  for (const [countAddr, listAddr] of [
    [DRAW_COUNT_1, DRAW_LIST_1],
    [DRAW_COUNT_2, DRAW_LIST_2],
  ] as const) {
    const count = Math.min(80, word(ram, countAddr));
    for (let i = 0; i < count; i++) {
      const ptr = long(ram, listAddr + i * 4);
      if (ptr >>> 16 !== 0xff) continue;
      const rec = (ptr & 0xffff) - 6;
      if (rec >= 0) out.add(rec);
    }
  }
  return out;
}

/** True when a sprite with this tile already sits within `tol` pixels in the VDP sprite table. */
export function hasSatMatch(sat: SatSprite[], tile: number, sx: number, sy: number, tol: number): boolean {
  for (const s of sat) {
    if (s.tile === tile && Math.abs(s.x - sx) <= tol && Math.abs(s.y - sy) <= tol) return true;
  }
  return false;
}

/** Work RAM offset of the grid of record pointers: one long a maze square, 0 when nothing stands there. */
export const GRID = 0xc246;
const MAZE_SIDE = 32;
const MAZE_PIXELS = 512;

/** How far the bigger picture reaches past each side of the console's, in pixels. */
export interface Reach {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Just the whole maze once: the console's picture in the middle of 512 by 512. */
const WHOLE_MAZE: Reach = { left: 96, top: 144, right: 96, bottom: 144 };

export interface FarFrame {
  /** Sprites written into `dest` (four numbers each). */
  count: number;
  /** Addresses of records drawn outside the console's picture this frame. */
  drawnAt: number[];
}

/**
 * Writes sprites that sit outside the console's picture into `dest` (x, y, size, attribute).
 * `camX` and `camY` are the maze camera, in pixels. A record wholly inside the picture is the
 * console's. A record in `exclude` (such as `drawnByGame(ram)`) is in the game's own sprite
 * list, which reaches 128 pixels left and above the picture and 384 right and below, so it is
 * left out there. The maze wraps at 512 pixels: a square seen twice in a picture wider than the
 * maze gives its record twice.
 * `shown` is how much of the picture's width, from the left, is the console's own (less when the
 * status panel is drawn elsewhere and the maze shows where it was).
 */
export function farSprites(
  machine: Genesis,
  camX: number,
  camY: number,
  dest: Int16Array,
  shown = SCREEN_W,
  exclude?: ReadonlySet<number>,
  reach: Reach = WHOLE_MAZE,
): FarFrame {
  const ram = machine.ram;
  const drawnAt: number[] = [];
  let count = 0;
  // A record stands on its square, give or take its own offsets and the anchor: one square of slack.
  const col0 = Math.floor((camX - reach.left) / 16) - 1;
  const col1 = Math.floor((camX + SCREEN_W + reach.right) / 16) + 1;
  const row0 = Math.floor((camY - reach.top) / 16) - 1;
  const row1 = Math.floor((camY + SCREEN_H + reach.bottom) / 16) + 1;
  for (let row = row0; row <= row1; row++) {
    for (let col = col0; col <= col1; col++) {
      const ptr = long(ram, GRID + (row & (MAZE_SIDE - 1)) * 128 + (col & (MAZE_SIDE - 1)) * 4);
      if (ptr >>> 16 !== 0x00ff) continue; // 0, or not a work RAM address
      const at = ptr & 0xffff;
      if (word(ram, at) === 0) continue;
      const size = ram[at + 8];
      const attr = word(ram, at + 10);
      if ((attr & 0x7ff) === 0) continue;
      const cellsH = ((size >> 2) & 3) + 1;
      const cellsV = (size & 3) + 1;
      // The copy of the record nearest this copy of its square.
      let sx = ((word(ram, at + 2) << 16) >> 16) + ((word(ram, at + 0x0e) << 16) >> 16) - camX - SPRITE_ANCHOR_X;
      let sy = ((word(ram, at + 4) << 16) >> 16) + ((word(ram, at + 0x10) << 16) >> 16) - camY - SPRITE_ANCHOR_Y;
      sx += MAZE_PIXELS * Math.round((col * 16 - camX - sx) / MAZE_PIXELS);
      sy += MAZE_PIXELS * Math.round((row * 16 - camY - sy) / MAZE_PIXELS);
      if (sx >= 0 && sy >= 0 && sx + cellsH * 8 <= shown && sy + cellsV * 8 <= SCREEN_H) continue;
      if (sx + cellsH * 8 <= -reach.left || sx >= SCREEN_W + reach.right) continue;
      if (sy + cellsV * 8 <= -reach.top || sy >= SCREEN_H + reach.bottom) continue;
      if (exclude?.has(at) && sx >= -128 && sx < 384 && sy >= -128 && sy < 384) continue;
      const slot = count << 2;
      if (slot + 3 >= dest.length) return { count, drawnAt };
      dest[slot] = sx;
      dest[slot + 1] = sy;
      dest[slot + 2] = size;
      dest[slot + 3] = attr;
      count++;
      drawnAt.push(at);
    }
  }
  return { count, drawnAt };
}
