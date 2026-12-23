// Herzog Zwei's far sprites: the units, the computer's mech and the outposts' bars the game keeps
// past the picture, as the game's own sprite builder would place them if the screen were wider.
// Pure: reads work RAM only.
//
// Read from the US/Europe cartridge's sprite builder (the routine at $47CA and the ones it calls):
//   Units: one list of 100 records of $50 bytes (both sides'). A record is drawn when its flags
//   byte has bit 7 (in use) and not bit 3 (carried: drawn with the jet). Its sprite is the record's
//   size word (+$20, the size in the high byte) and attribute word (+$1E) at its place (+$10, +$12).
//   A turret (+$28 bit 7) adds a sprite in front with the attribute +$2C; a unit out of fuel (+$1A)
//   or ammo (+$18) adds a 16 by 16 marker ($2590) in front of both, shown in the first 40 of every
//   64 frames ($FFDC22).
//   The other side's mech: 32 by 32 at its place, its attribute the word the builder keeps at $FF8050
//   (in robot form less bits $9800); in jet form its shadow ($A570) behind it, moved right by the
//   altitude byte (+$0D).
//   Outposts' bars: each record in use (bit 7; the list stops at the first unused one) gives up to
//   two bars, one cell wide and +$02 / +$03 cells high (none at 0), tiles $A594 and $A598, 24
//   pixels left of and 16 right of its place (+$04), 24 above it (+$06).
//   Shots: one list of 64 records of $20 bytes at $FFACD4; in use with bit 7, in the air with
//   bit 2. Those in the air are drawn in front of the units, those on the ground (the first 24
//   records, then 24 from $FFB0D4) behind them. A shot is 8 by 8, or 16 by 16 with bit 5, its
//   attribute word at +$0E, its place at +$02, +$04 (explosions are in the same list).
//   A sprite's place on the screen is its place in the world less the wide view's origin (checked
//   against the chip's sprite table, unit by unit, while flying in all four directions).

import { u16 } from "../shared/bytes.ts";
import { MECHS, POSTS, POST_SIZE, OUTPOSTS, SIDE_UNITS, UNIT_LISTS, UNIT_SIZE } from "./panels.ts";

/** The attribute word the builder keeps for the other side's mech ($FF8050). */
const MECH2_ATTR = 0x8050;
/** The blink counter (0 to 63): markers show while it is under 40. */
const BLINK = 0xdc22;
const BLINK_SHOWN = 0x28;
const MARKER = 0x2590;
const SHADOW = 0xa570;
const BARS = [0xa594, 0xa598] as const;
const BIG = 0x0f;
const MARK_SIZE = 0x05;
const SHOTS = 0xacd4;
const SHOT_SIZE = 0x20;

/** The shot record `i`'s piece, or null when it is not in use or not in the air (`air`) or on the ground. */
function shot(ram: Uint8Array, i: number, air: boolean): FarPiece | null {
  const s = SHOTS + i * SHOT_SIZE;
  const flags = ram[s];
  if (!(flags & 0x80) || !(flags & 0x04) !== !air) return null;
  return { x: u16(ram, s + 2), y: u16(ram, s + 4), size: flags & 0x20 ? 0x05 : 0, attr: u16(ram, s + 0x0e) };
}

/** The records the builder draws ground shots from: the first 24, then 24 from $FFB0D4. */
const GROUND_SHOTS = [...Array.from({ length: 24 }, (_, i) => i), ...Array.from({ length: 24 }, (_, i) => 32 + i)];

/** A sprite in world pixels: its top-left, the chip's size nibble and attribute word. */
export interface FarPiece {
  x: number;
  y: number;
  size: number;
  attr: number;
}

/** Every sprite the builder would place for the player's view if nothing were off screen, front first. */
export function farPieces(ram: Uint8Array): FarPiece[] {
  const out: FarPiece[] = [];
  const mech = MECHS[1];
  if ((ram[mech] & 0xa0) === 0x80) {
    const x = u16(ram, mech + 0x10),
      y = u16(ram, mech + 0x12);
    const jet = u16(ram, mech + 0x2c) !== 0;
    const attr = u16(ram, MECH2_ATTR);
    out.push({ x, y, size: BIG, attr: jet ? attr : attr & 0x67ff });
    const alt = ram[mech + 0x0d];
    if (jet && alt) out.push({ x: x + alt, y, size: BIG, attr: SHADOW });
  }
  for (let i = 0; i < OUTPOSTS; i++) {
    const p = POSTS + i * POST_SIZE;
    if (!(ram[p] & 0x80)) break;
    const x = u16(ram, p + 4),
      y = u16(ram, p + 6) - 24;
    for (let b = 0; b < 2; b++) {
      const cells = ram[p + 2 + b];
      if (cells) out.push({ x: x + (b ? 16 : -24), y, size: (cells - 1) & 0x0f, attr: BARS[b] });
    }
  }
  for (let i = 0; i < 64; i++) {
    const p = shot(ram, i, true);
    if (p) out.push(p);
  }
  const marks = u16(ram, BLINK) < BLINK_SHOWN;
  for (let i = 0; i < SIDE_UNITS * 2; i++) {
    const u = UNIT_LISTS[0] + i * UNIT_SIZE;
    const flags = ram[u];
    if (!(flags & 0x80) || flags & 0x08) continue;
    const x = u16(ram, u + 0x10),
      y = u16(ram, u + 0x12);
    const size = ram[u + 0x20] & 0x0f;
    if (marks && (u16(ram, u + 0x1a) === 0 || u16(ram, u + 0x18) === 0)) out.push({ x, y, size: MARK_SIZE, attr: MARKER });
    if (ram[u + 0x28] & 0x80) out.push({ x, y, size, attr: u16(ram, u + 0x2c) });
    out.push({ x, y, size, attr: u16(ram, u + 0x1e) });
  }
  for (const i of GROUND_SHOTS) {
    const p = shot(ram, i, false);
    if (p) out.push(p);
  }
  return out;
}

/** Sprite size nibble to pixels. */
export const pieceWidth = (size: number): number => ((size >> 2) + 1) * 8;
export const pieceHeight = (size: number): number => ((size & 3) + 1) * 8;

/**
 * `pieces` in the margins, as the renderer's extra entries (x and y from the console picture's
 * top-left, size, attribute). `view` is the wide picture's left, top, right and bottom in the same
 * terms; a piece wholly inside the console's picture is left to the game. Returns the count.
 */
export function placeFar(
  pieces: readonly FarPiece[],
  originX: number,
  originY: number,
  view: readonly [number, number, number, number],
  entry: Int16Array,
  screenW = 320,
  screenH = 224,
): number {
  const [left, top, right, bottom] = view;
  let n = 0;
  for (const p of pieces) {
    const x = p.x - originX,
      y = p.y - originY;
    const w = pieceWidth(p.size),
      h = pieceHeight(p.size);
    if (x + w <= left || y + h <= top || x >= right || y >= bottom) continue;
    if (x >= 0 && y >= 0 && x + w <= screenW && y + h <= screenH) continue;
    if (n * 4 + 4 > entry.length) break;
    const k = n++ << 2;
    entry[k] = x;
    entry[k + 1] = y;
    entry[k + 2] = p.size;
    entry[k + 3] = p.attr;
  }
  return n;
}
