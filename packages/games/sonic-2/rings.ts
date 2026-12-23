// Sonic the Hedgehog 2's ring list, drawn past the console picture. Pure.
//
// Checked against the sprite table (sonicretro/s2disasm BuildRings, addresses only): records of 6
// bytes from $FFE800 (the first is unused). A negative word at +0 means the ring was taken; the
// byte at +1 is the frame, or 0 to use the shared frame at $FFFEA3; the words at +2 and +4 are the
// position. The builder subtracts the camera at $FFEE00/$FFEE04. The eight frames are a word-offset
// table at ROM $1736A, one 8-byte piece each, and the art word is added to $26BC.

import type { Genesis } from "../../machine/src/genesis.ts";
import { s16, u16 as w16 } from "../shared/bytes.ts";

const SCREEN_W = 320;
const SCREEN_H = 224;
export const LIST = 0xe800;
export const LIST_BYTES = 0x600;
const FRAME = 0xfea3;
const MAP = 0x1736a;
const ART = 0x26bc;
const CAMERA_X = 0xee00;
const CAMERA_Y = 0xee04;

const s8 = (v: number) => (v << 24) >> 24;

export interface RingPiece {
  /** From the console picture's top left. */
  x: number;
  y: number;
  size: number;
  attr: number;
  /** The ring builder's own Y check, the one that decides it emits a sprite. */
  built: boolean;
}

function pieceOf(rom: Uint8Array, frame: number): { dy: number; dx: number; size: number; attr: number } | null {
  if (frame > 7 || MAP + frame * 2 + 1 >= rom.length) return null;
  const map = MAP + s16(rom, MAP + frame * 2);
  if (map < 0 || map + 8 > rom.length) return null;
  return { dy: s8(rom[map]), dx: s16(rom, map + 6), size: rom[map + 1], attr: (w16(rom, map + 2) + ART) & 0xffff };
}

/** Every ring still in the list, in picture coordinates. */
export function ringPieces(machine: Genesis): RingPiece[] {
  const ram = machine.ram;
  const rom = machine.rom;
  const camX = s16(ram, CAMERA_X);
  const camY = s16(ram, CAMERA_Y);
  const windowStart = w16(ram, 0xf712);
  const windowEnd = w16(ram, 0xf714);
  const out: RingPiece[] = [];
  for (let at = LIST + 6; at + 6 <= LIST + LIST_BYTES; at += 6) {
    if (s16(ram, at) < 0) continue;
    const worldX = s16(ram, at + 2);
    const worldY = s16(ram, at + 4);
    if (worldX === 0 && worldY === 0) continue;
    const frame = ram[at + 1] || ram[FRAME];
    const piece = pieceOf(rom, frame);
    if (!piece) continue;
    const relY = worldY - camY;
    const wrapped = relY & 0x7ff;
    const inWindow = at >= windowStart && at < windowEnd;
    const built = inWindow && wrapped + 8 >= 0 && wrapped + 8 < SCREEN_H + 16;
    out.push({
      x: worldX - camX + piece.dx,
      y: relY + piece.dy,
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

/** Appends rings that lie wholly outside the console picture. Returns how many were added. */
export function appendFarRings(machine: Genesis, dest: Int16Array, used: number, width: number, height: number): number {
  const vram = machine.vdp.vram;
  const left = -(Math.max(0, width - SCREEN_W) >> 1),
    top = -(Math.max(0, height - SCREEN_H) >> 1);
  const cap = dest.length >> 2;
  let n = 0;
  for (const ring of ringPieces(machine)) {
    if (used + n >= cap) break;
    const cellsH = ((ring.size >> 2) & 3) + 1;
    const cellsV = (ring.size & 3) + 1;
    if (ring.x + cellsH * 8 > 0 && ring.y + cellsV * 8 > 0 && ring.x < SCREEN_W && ring.y < SCREEN_H) continue;
    // The list covers the whole act. Distant rings must not use up the sprite slots before the ones in view.
    if (ring.x + cellsH * 8 <= left || ring.y + cellsV * 8 <= top || ring.x >= left + width || ring.y >= top + height) continue;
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
