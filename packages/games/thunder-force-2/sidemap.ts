// Thunder Force II: a side view's map, unpacked from the ROM for the boss fight at its end.
//
// In play the wide view reads the map from work RAM. At a side view's end the game stops the camera
// and unpacks the boss's graphics over the block tables at $FF0000 ($00773E), so for the fight the
// same map is made here from the ROM, laid out as the game's loader ($0071D0) laid it out:
//   $020002 + 32 x (stage - 1) + 16: two records of offset (from $020000) and packed length, the
//   second for the map. Unpacked: the number of Plane A blocks, of Plane B blocks, the blocks (16 and
//   32 bytes each), Plane B's columns, Plane A's columns (8 bytes a column).
// The packing ($00650C) is that of the old "compress" and ARC programs: codes of 9 to 12 bits that
// name longer and longer strings, 256 to start afresh, then runs written as byte, $90, count.
// The test compares the result with the map in work RAM in all four side views.

import { u32 } from "../shared/bytes.ts";

const RECORDS = 0x20002;
const DATA = 0x20000;
const CLEAR = 256;
const MOST_CODES = 4096;
const RUN = 0x90;

/**
 * How many 32-pixel columns the game's loader ($0071D0) puts in the side-view layouts, by layer: stages
 * 1 and 3 hold 256 of Plane A and 132 of Plane B, stages 2 and 4 hold 504 and 256.
 */
export function sideColumns(layer: number, stage: number): number {
  if (stage & 1) return layer === 0 ? 256 : 132;
  return layer === 0 ? 504 : 256;
}

/** Unpacks `length` packed bytes at `at`. */
export function unpack(rom: Uint8Array, at: number, length: number): Uint8Array {
  const out: number[] = [];
  let last = 0;
  let run = false;
  const put = (byte: number): void => {
    if (run) {
      if (byte === 0) out.push(RUN);
      else for (let i = 1; i < byte; i++) out.push(last);
      run = false;
    } else if (byte === RUN) run = true;
    else out.push((last = byte));
  };
  const before = new Uint16Array(MOST_CODES);
  const ending = new Uint8Array(MOST_CODES);
  for (let i = 0; i < CLEAR; i++) ending[i] = i;
  const text: number[] = [];
  let next = CLEAR + 1;
  let width = 9;
  let previous = -1;
  // Codes come in groups of eight, `width` bytes a group. A new width starts a new group.
  let group = at;
  let inGroup = 0;
  const end = at + length;
  const widen = (to: number): void => {
    if (inGroup) group += width;
    inGroup = 0;
    width = to;
  };
  for (;;) {
    if (next > (1 << width) - 1 && width < 12) widen(width + 1);
    if (inGroup === 8) widen(width);
    const bit = inGroup * width;
    const byte = group + (bit >> 3);
    if (group + Math.ceil((bit + width) / 8) > end) break;
    const code = (((rom[byte] | (rom[byte + 1] << 8) | (rom[byte + 2] << 16)) >> (bit & 7)) & ((1 << width) - 1)) >>> 0;
    inGroup++;
    if (code === CLEAR) {
      next = CLEAR + 1;
      previous = -1;
      widen(9);
      continue;
    }
    // A code not named yet is the previous string and its own first byte again.
    let from = code;
    text.length = 0;
    if (code >= next && previous >= 0) {
      text.push(0);
      from = previous;
    }
    while (from > CLEAR) {
      text.push(ending[from]);
      from = before[from];
    }
    text.push(from);
    if (code >= next) text[0] = from;
    for (let i = text.length - 1; i >= 0; i--) put(text[i]);
    if (previous >= 0 && next < MOST_CODES) {
      before[next] = previous;
      ending[next++] = from;
    }
    previous = code;
  }
  return Uint8Array.from(out);
}

/** A side view's block tables and columns where the game keeps them in work RAM ($0000 to $4FFF). */
export function sideMap(rom: Uint8Array, stage: number): Uint8Array {
  const record = RECORDS + (stage - 1) * 32 + 16 + 8;
  const data = unpack(rom, DATA + u32(rom, record), u32(rom, record + 4));
  const map = new Uint8Array(0x5000);
  const blocksA = data[0] * 16;
  const blocksB = data[1] * 32;
  const columnsB = 2 + blocksA + blocksB;
  const columnsA = columnsB + sideColumns(1, stage) * 8;
  map.set(data.subarray(2, 2 + blocksA), 0x0000);
  map.set(data.subarray(2 + blocksA, columnsB), 0x1000);
  map.set(data.subarray(columnsB, columnsA), 0x3000);
  map.set(data.subarray(columnsA, columnsA + sideColumns(0, stage) * 8), 0x4000);
  return map;
}
