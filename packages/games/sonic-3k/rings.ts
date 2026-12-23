// Sonic 3 & Knuckles' ring list, drawn past the console picture. Pure.
//
// The sprite builder's ring pass (ROM $EB86, called from $1AD44) reads the window at $FFEE42/
// $FFEE46 and a status word per ring from $FFFFE700 (skdisasm `Ring_status_table`). The level's
// list is that window moved back by the status index; on the walked act it is the pointer at
// ROM $1E3E58. A leading long is not a ring. Each ring is an x word then a y word, and a negative
// x ends the list. A negative status word is a ring already taken. The low byte is the frame, or
// 0 to use the shared frame at $FFFFFEB3. Eight pieces sit at ROM $EBEE, eight bytes each (y word,
// size word, art word, x word). The camera subtracted is the copy at $FFEE80/$FFEE84, and the y
// check masks with the wrap word at $FFEEAA. A status word whose high byte is set is left out:
// those pieces are not at the list position.

import type { Genesis } from "../../machine/src/genesis.ts";
import { s16, u16 as w16, u32 as long } from "../shared/bytes.ts";

const SCREEN_W = 320;
const SCREEN_H = 224;
const STATUS = 0xe700;
const PIECES = 0xebee;
const FRAME = 0xfeb3;
const CAMERA_X = 0xee80;
const CAMERA_Y = 0xee84;
const WRAP = 0xeeaa;

export interface RingPiece {
  /** From the console picture's top left. */
  x: number;
  y: number;
  size: number;
  attr: number;
  /** The ring pass emitted a sprite for this ring. */
  built: boolean;
  worldX: number;
  worldY: number;
}

function pieceOf(rom: Uint8Array, frame: number): { dy: number; dx: number; size: number; attr: number } | null {
  if (frame > 7) return null;
  const at = PIECES + frame * 8;
  if (at + 8 > rom.length) return null;
  return { dy: s16(rom, at), dx: s16(rom, at + 6), size: rom[at + 3] & 15, attr: w16(rom, at + 4) };
}

/** Every ring still placed from the list, in picture coordinates. */
export function ringPieces(machine: { ram: Uint8Array; rom: Uint8Array }): RingPiece[] {
  const ram = machine.ram;
  const rom = machine.rom;
  const window = long(ram, 0xee42);
  const windowEnd = long(ram, 0xee46);
  const statusAt = w16(ram, 0xee4a);
  const index0 = (statusAt - STATUS) >> 1;
  const list = window - index0 * 4;
  if (index0 < 0 || index0 > 512 || list < 0x200 || window < list || windowEnd < window || list >= rom.length) return [];
  const camX = s16(ram, CAMERA_X);
  const camY = s16(ram, CAMERA_Y);
  const wrap = w16(ram, WRAP);
  const shared = ram[FRAME];
  const out: RingPiece[] = [];
  for (let index = 0, at = list; index <= 512 && at + 4 <= rom.length; index++, at += 4) {
    const rx = s16(rom, at);
    if (rx < 0) break;
    if (index === 0) continue;
    const st = s16(ram, STATUS + index * 2);
    if (st < 0 || (st & 0xff00) !== 0) continue;
    const piece = pieceOf(rom, st & 0xff || shared);
    if (!piece) continue;
    const ry = s16(rom, at + 2);
    const shifted = ry - camY + 8;
    const wrapped = shifted & wrap;
    const inWindow = at >= window && at < windowEnd;
    const built = inWindow && wrapped < 0xf0;
    out.push({
      worldX: rx,
      worldY: ry,
      x: rx - camX + piece.dx,
      y: (built ? wrapped : shifted) + piece.dy - 8,
      size: piece.size,
      attr: piece.attr,
      built,
    });
  }
  return out;
}

function artLoaded(vram: Uint8Array, attr: number, size: number): boolean {
  const cellsH = ((size >> 2) & 3) + 1;
  const cellsV = (size & 3) + 1;
  let tile = attr & 0x7ff;
  for (let col = 0; col < cellsH; col++) {
    for (let row = 0; row < cellsV; row++) {
      const at = ((tile + row) & 0x7ff) << 5;
      for (let b = 0; b < 32; b++) if (vram[at + b]) return true;
    }
    tile += cellsV;
  }
  return false;
}

/** Appends rings that lie wholly outside the console picture and inside the wide view. Returns how many were added. */
export function appendFarRings(machine: Genesis, dest: Int16Array, used: number, viewW: number, viewH: number): number {
  const vram = machine.vdp.vram;
  const cap = dest.length >> 2;
  const extraX = Math.max(0, viewW - SCREEN_W);
  const extraY = Math.max(0, viewH - SCREEN_H);
  const left = -(extraX >> 1);
  const right = SCREEN_W + extraX - (extraX >> 1);
  const top = -(extraY >> 1);
  const bottom = SCREEN_H + extraY - (extraY >> 1);
  let n = 0;
  for (const ring of ringPieces(machine)) {
    if (used + n >= cap) break;
    const cellsH = ((ring.size >> 2) & 3) + 1;
    const cellsV = (ring.size & 3) + 1;
    const w = cellsH * 8;
    const h = cellsV * 8;
    if (ring.x + w > 0 && ring.y + h > 0 && ring.x < SCREEN_W && ring.y < SCREEN_H) continue;
    if (ring.x + w <= left || ring.y + h <= top || ring.x >= right || ring.y >= bottom) continue;
    if (!artLoaded(vram, ring.attr, ring.size)) continue;
    const at = (used + n) << 2;
    dest[at] = ring.x;
    dest[at + 1] = ring.y;
    dest[at + 2] = ring.size;
    dest[at + 3] = ring.attr;
    n++;
  }
  return n;
}
