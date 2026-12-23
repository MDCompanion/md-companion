// ToeJam & Earl (US revision 00): off-screen people, elevator and presents for the wide view's
// margins. Pure.
//
// Active entities live in a 40-slot table at $FFA25A (stride $80); an entity outside the console's
// viewport keeps its world coordinates and ROM sprite descriptor pointer (+$22) while its first
// SAT slot (+$30) is 0. Unspawned ground presents, items and props live in three 32-slot tables
// at $FFDAE2, $FFDBE2 and $FFDCE6 (stride 8) until they come near the console's picture.
// Sprite pieces use a 4-column RLE stream (ROM $0259DA) when bit 7 of the piece flags byte is set,
// or raw 4bpp tiles when clear. Decoded tiles are cached in a private 64 KB bank (`extraTiles`).

import { u16 } from "../shared/bytes.ts";
import { STATUS_RAM } from "./status.ts";

/** Active entity table in work RAM (40 slots of 0x80 bytes). */
export const ENTITY_BASE = 0xa25a;
export const ENTITY_STRIDE = 0x80;
export const ENTITY_COUNT = 40;

/** Unspawned ground object tables in work RAM (32 slots of 8 bytes each). */
export const GROUND_TABLES = [0xdae2, 0xdbe2, 0xdce6] as const;
export const GROUND_COUNT = 32;
export const GROUND_STRIDE = 8;

/** ROM pointer tables mapping ground object kinds to sprite descriptors (US revision 00). */
export const PRESENT_DESC_TABLE = 0x0aaf34;
export const ITEM_DESC_TABLE = 0x0ab616;
export const PROP_DESC_TABLE = 0x0af02c;

const MAX_PIECES = 128;
const BANK_TILES = 2048;
const MAX_PIECE_PER_DESC = 8;
const PAD = 64;

function i8(b: number): number {
  return (b << 24) >> 24;
}

function rom32(rom: Uint8Array, addr: number): number {
  if (addr < 0 || addr + 3 >= rom.length) return 0;
  return ((rom[addr] << 24) | (rom[addr + 1] << 16) | (rom[addr + 2] << 8) | rom[addr + 3]) >>> 0;
}

/**
 * Unpacks one sprite piece (either 4-column RLE from ROM $0259DA or raw 4bpp tiles) into `dst`
 * starting at byte offset `dstOff`. Returns false if the source stream runs out of bounds.
 */
export function unpackPieceTiles(
  rom: Uint8Array,
  srcAddr: number,
  tiles: number,
  compressed: boolean,
  dst: Uint8Array,
  dstOff: number,
): boolean {
  const bytes = tiles * 32;
  if (srcAddr < 0 || srcAddr >= rom.length || dstOff + bytes > dst.length) return false;
  if (!compressed) {
    if (srcAddr + bytes > rom.length) return false;
    dst.set(rom.subarray(srcAddr, srcAddr + bytes), dstOff);
    return true;
  }
  let p = srcAddr;
  const rows = tiles * 8;
  for (let col = 0; col < 4; col++) {
    let out = dstOff + col;
    let rem = rows;
    while (rem > 0) {
      if (p >= rom.length) return false;
      let d4 = i8(rom[p++]);
      if (d4 < 0) {
        let val = 0;
        if (d4 & 0x40) {
          if (p >= rom.length) return false;
          val = rom[p++];
        } else {
          d4 = i8(d4 | 0x40);
        }
        const count = -d4;
        if (count <= 0 || count > rem) return false;
        for (let i = 0; i < count; i++) {
          dst[out] = val;
          out += 4;
        }
        rem -= count;
      } else if (d4 & 0x40) {
        const count = d4 & 0x1f;
        if (count <= 0 || count > rem) return false;
        if (d4 & 0x20) {
          if (p >= rom.length) return false;
          const v1 = rom[p++];
          const v2 = ((v1 << 4) | (v1 >>> 4)) & 0xff;
          for (let i = 0; i < count; i++) {
            dst[out] = i & 1 ? v2 : v1;
            out += 4;
          }
        } else {
          for (let i = 0; i < count; i++) {
            dst[out] = 0xff;
            out += 4;
          }
        }
        rem -= count;
      } else {
        const count = d4;
        if (count <= 0 || count > rem || p + count > rom.length) return false;
        for (let i = 0; i < count; i++) {
          dst[out] = rom[p++];
          out += 4;
        }
        rem -= count;
      }
    }
  }
  return true;
}

/** Looks up the ROM sprite descriptor pointer for an unspawned ground object kind. */
export function groundDescriptor(rom: Uint8Array, ram: Uint8Array, kind: number): number {
  if (kind < 0x40) {
    if (kind > 27) return 0;
    const wrap = ram[STATUS_RAM.presentTable + kind * 2];
    return rom32(rom, PRESENT_DESC_TABLE + wrap * 4);
  }
  if (kind < 0x51) {
    return rom32(rom, ITEM_DESC_TABLE + (kind - 0x40) * 4);
  }
  return rom32(rom, PROP_DESC_TABLE + (kind - 0x51) * 4);
}

/** Collects off-screen sprites into a private tile bank for `MapSource.extraEntry`. */
export class FarSprites {
  readonly tiles = new Uint8Array(BANK_TILES * 32);
  readonly entries = new Int16Array(MAX_PIECES * 4);
  count = 0;
  private nextTile = 1;
  private readonly cache = new Map<number, number>();
  private readonly rom: Uint8Array;

  constructor(rom: Uint8Array) {
    this.rom = rom;
  }

  private alloc(srcAddr: number, tileCount: number, compressed: boolean): number {
    const key = (srcAddr << 1) | (compressed ? 1 : 0);
    const cached = this.cache.get(key);
    if (cached !== undefined) return cached;
    if (this.nextTile + tileCount > BANK_TILES) {
      this.cache.clear();
      this.nextTile = 1;
    }
    const base = this.nextTile;
    if (!unpackPieceTiles(this.rom, srcAddr, tileCount, compressed, this.tiles, base * 32)) return -1;
    this.nextTile += tileCount;
    this.cache.set(key, base);
    return base;
  }

  private emitDescriptor(desc: number, x: number, y: number, camX: number, camY: number, flipped: boolean): void {
    const rom = this.rom;
    if (desc < 0x10000 || desc + 14 > rom.length) return;
    const pieceCount = rom[desc];
    if (pieceCount === 0 || pieceCount > MAX_PIECE_PER_DESC) return;
    if (desc + 4 + pieceCount * 10 > rom.length) return;
    for (let p = 0; p < pieceCount && this.count < MAX_PIECES; p++) {
      const o = desc + 4 + p * 10;
      const w = rom[o];
      const h = rom[o + 1];
      if (w < 1 || w > 4 || h < 1 || h > 4) continue;
      const dx = flipped ? i8(rom[o + 4]) : i8(rom[o + 2]);
      const dy = i8(rom[o + 3]);
      const flags = rom[o + 5];
      const src = rom32(rom, o + 6);
      const bankTile = this.alloc(src, w * h, (flags & 0x80) !== 0);
      if (bankTile < 0) continue;
      const size = ((w - 1) << 2) | (h - 1);
      const pal = flags & 3;
      const attr = 0x8000 | (pal << 13) | (flipped ? 0x0800 : 0) | bankTile;
      const i = this.count++ * 4;
      this.entries[i] = x - camX + dx;
      this.entries[i + 1] = y - camY + dy;
      this.entries[i + 2] = size;
      this.entries[i + 3] = attr;
    }
  }

  /** Populates `entries` and `count` for all off-screen objects inside the expanded viewport. */
  take(ram: Uint8Array, level: number, camX: number, camY: number, left: number, right: number, top: number, bottom: number): void {
    this.count = 0;
    const minX = camX - left - PAD;
    const maxX = camX + 320 + right + PAD;
    const minY = camY - top - PAD;
    const maxY = camY + 224 + bottom + PAD;

    // 1. Active entities on this level that currently have no SAT slot allocated (e.g. elevator, off-screen people).
    for (let i = 0; i < ENTITY_COUNT; i++) {
      const base = ENTITY_BASE + i * ENTITY_STRIDE;
      const lvl = i8(ram[base + 0x4c]);
      if (lvl !== level) continue;
      if (ram[base + 0x30] !== 0) continue;
      const x = u16(ram, base);
      const y = u16(ram, base + 2);
      if (x < minX || x > maxX || y < minY || y > maxY) continue;
      const desc = ((ram[base + 0x22] << 24) | (ram[base + 0x23] << 16) | (ram[base + 0x24] << 8) | ram[base + 0x25]) >>> 0;
      const flipped = (ram[base + 0x2c] & 0x08) !== 0;
      this.emitDescriptor(desc, x, y, camX, camY, flipped);
    }

    // 2. Unspawned ground presents, items and props on this level.
    for (const table of GROUND_TABLES) {
      for (let i = 0; i < GROUND_COUNT; i++) {
        const a = table + i * GROUND_STRIDE;
        const kind = ram[a];
        if (kind === 0xff) continue;
        if (ram[a + 1] !== level) continue;
        if (ram[a + 2] !== 0) continue;
        const x = u16(ram, a + 4);
        const y = u16(ram, a + 6);
        if (x < minX || x > maxX || y < minY || y > maxY) continue;
        const desc = groundDescriptor(this.rom, ram, kind);
        this.emitDescriptor(desc, x, y, camX, camY, false);
      }
    }
  }
}
