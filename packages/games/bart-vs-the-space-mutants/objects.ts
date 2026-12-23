// In REV01 the game builds a sorted queue of visible actors at $25730,
// including people, effects and items. $258B2 handles both single sprites
// and each part of a composite. Catch the piece *after* facing, animation,
// X-ray substitution and camera subtraction, before the x-range branches.
import type { Genesis } from "../../machine/src/genesis.ts";
import { u16 } from "../shared/bytes.ts";

export const CLIP = 0x258e2;

/** Finish the builder's $258E8..$2590C for one piece, even if it skips those instructions. */
export function readPiece(m: Genesis, out: Int16Array, at: number): void {
  const r = m.cpu.r;
  const slot = r[11] & 0xffff; // a3
  const size = r[13] & 0xffffff; // a5, after the packed origin
  out[at] = ((r[3] << 16) >> 16) - 128;
  out[at + 1] = (r[2] & 511) - 128;
  out[at + 2] = m.rom[size];
  out[at + 3] = (((m.ram[slot + 0x20] << 8) | u16(m.rom, size + 1)) + 0x50) | (m.ram[slot] & 0x20 ? 0x800 : 0);
}

/** Keep the last complete list if a frame repeats. Never draw a hidden or unborn slot. */
export function watchPieces(machine: Genesis): { extraCount: number; extraEntry: Int16Array } {
  const pieces = { extraCount: 0, extraEntry: new Int16Array(160 * 4) };
  if (u16(machine.rom, CLIP) !== 0x6f32 || u16(machine.rom, CLIP + 2) !== 0xb645) return pieces;
  const pending = new Int16Array(pieces.extraEntry.length);
  let count = 0;
  machine.onExec(0x25730, () => {
    count = 0;
  });
  machine.onExec(CLIP, (m) => {
    const x = m.cpu.r[3] & 0xffff;
    // The renderer already continues the chip's own sprites into the margins.
    if (x >= 1 && x <= 511) return;
    if (count * 4 < pending.length) readPiece(m, pending, count++ * 4);
  });
  machine.onExec(0x25890, () => {
    pieces.extraCount = count;
    if (count) pieces.extraEntry.set(pending.subarray(0, count * 4));
  });
  return pieces;
}
