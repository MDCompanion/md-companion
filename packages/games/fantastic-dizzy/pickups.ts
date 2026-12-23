// The area list and picture descriptors used by $371C and $21E2.
// The same pickup flags feed the second screen and the margins.
import { u16, u32 } from "../shared/bytes.ts";
import { AREA_COUNT, AREA_RECORD, AREA_TABLE } from "./layout.ts";

export interface Pickup {
  id: number;
  kind: number;
  x: number;
  y: number;
  frame: number;
}

export function pickups(rom: Uint8Array, area: number): Pickup[] {
  if (area < 0 || area >= AREA_COUNT) return [];
  const offset = AREA_TABLE + AREA_RECORD * area + 0x24;
  if (offset + 4 > rom.length) return [];
  const list: Pickup[] = [];
  let p = AREA_TABLE + u32(rom, offset);
  // Records stop at a single sentinel word. The longest list in this build has 14 entries.
  for (; p + 2 <= rom.length && list.length < 32; p += 10) {
    const id = u16(rom, p);
    if (id === 0xffff) return list;
    if (p + 10 > rom.length) return [];
    list.push({ id, kind: u16(rom, p + 2), x: u16(rom, p + 4), y: u16(rom, p + 6), frame: u16(rom, p + 8) });
  }
  return [];
}

export function remains(ram: Uint8Array, id: number): boolean {
  return (ram[0xa31a + (id >> 3)] & (1 << (id & 7))) === 0;
}

// $3774, $37CC, $38F4, $397A and $3A62. The two rings rotate at $389A.
// Handler 4 scrolls vertically in a separate challenge and is absent here.
function picture(ram: Uint8Array, p: Pickup): number {
  switch (p.kind) {
    case 0:
      return 40 + u16(ram, 0xa06c + 2 * p.frame);
    case 1:
      return p.frame;
    case 2:
      return u16(ram, 0xa074);
    case 3: {
      const phase = u16(ram, 0x80de);
      if (phase <= 1) return -1;
      return u16(ram, 0x805a) + (u16(ram, 0xa06c + 2 * p.frame) & 1) + (phase === 2 ? 2 : 0);
    }
    case 5:
      return u16(ram, 0xa074 + 2 * p.frame) - 52 + u16(ram, 0x8076);
    default:
      return -1;
  }
}

/** $2388 packs a small picture as one sprite. Coordinates are relative to the console. */
export function putPicture(entries: Int16Array, n: number, ram: Uint8Array, index: number, x: number, y: number, priority = false): number {
  if (index < 0 || index >= 256 || n * 4 >= entries.length) return n;
  const p = 0xbcca + 16 * index;
  const width = u16(ram, p + 2),
    height = u16(ram, p + 4);
  if (width < 1 || height < 1 || width > 4 || height > 4) return n;
  entries[4 * n] = x;
  entries[4 * n + 1] = y;
  entries[4 * n + 2] = ((width - 1) << 2) | (height - 1);
  entries[4 * n + 3] = u16(ram, p) | (u16(ram, p + 6) << 13) | (priority ? 0x8000 : 0);
  return n + 1;
}
export function placePickups(entries: Int16Array, ram: Uint8Array, list: Pickup[], camera: number, includeNear = false): number {
  let n = 0;
  for (const p of list) {
    const x = p.x - camera;
    if (!includeNear && x >= (p.kind === 3 ? -48 : -16) && x < 320) continue;
    if (remains(ram, p.id)) n = putPicture(entries, n, ram, picture(ram, p), x, p.y, p.kind === 2);
  }
  return n;
}
