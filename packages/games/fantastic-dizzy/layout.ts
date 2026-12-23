// Fantastic Dizzy's area layouts, read from the ROM. Pure (no browser, no Node).
//
// The ROM holds a table of 50 area records of $34 bytes at AREA_TABLE ($1877C), one per area
// number ($FF80C2). Its longs are offsets from AREA_TABLE itself; two are used here:
//   +$04  the area's cells, packed: 32 bytes each, 16 name-table words (4 by 4 tiles, column by
//         column); unpacked by the game to $FF0B00 when the area loads (routine at $1112)
//   +$14  the area's layout, packed: three layers of width x 6 bytes, each a column of 6 cell
//         numbers top to bottom, columns left to right; unpacked to $FF0100 (routine at $1092)
//   +$2C  word, the width in cells (32 pixels each); every area is 6 cells (192 pixels) high
// Layer 0 is what plane A shows: the column drawer at $EB0 reads the 6 bytes of a column at
// $FF0100 + column * 6 and draws each cell's 16 words at $ED4. Layers 1 and 2 follow at the
// address kept in $FF8082 and are read by other code (likely what is solid; not decoded here).
// In areas 9 and 44 the first 21 cells use palette 3 (the game ORs $6000 into them at $1132).
// In area 40 the game sets four layer-0 bytes after unpacking (routine at $10E2).
//
// Both blocks are in the Imploder format ("IMP!"), unpacked by the routine at $BF08: a 12-byte
// header (the magic, the unpacked length, the packed length), the packed bit stream read
// backwards from the end, and a 46-byte trailer after it: the 12 bytes the header displaced, the
// first run of plain bytes, the first bit-buffer byte and a 28-byte table of match offsets and bit
// counts. The format is the Amiga Imploder's; this follows the game's own routine step by step.
// Area 44's layout record does not point at an Imploder block; it is reported as missing.

import { u16, u32 } from "../shared/bytes.ts";

export const AREA_TABLE = 0x1877c;
export const AREA_RECORD = 0x34;
export const AREA_COUNT = 50;
/** Every area is this many cells high. */
export const AREA_ROWS = 6;
/** A cell is this many tiles on a side. */
export const CELL_TILES = 4;

const IMP = 0x494d5021;

/** True when an Imploder block starts at `at`. */
export function isImploded(rom: Uint8Array, at: number): boolean {
  return at >= 0 && at + 12 <= rom.length && u32(rom, at) === IMP;
}

/** Unpacks the Imploder block at `at` (as the game's routine at $BF08 does), or null if none is there. */
export function explode(rom: Uint8Array, at: number): Uint8Array | null {
  if (!isImploded(rom, at)) return null;
  const outLen = u32(rom, at + 4);
  const packedLen = u32(rom, at + 8);
  const trailer = at + packedLen;
  if (trailer + 46 > rom.length) return null;
  // The packed stream with its first 12 bytes put back from the trailer.
  const src = rom.slice(at, at + packedLen);
  src.set(rom.subarray(trailer + 8, trailer + 12), 0);
  src.set(rom.subarray(trailer + 4, trailer + 8), 4);
  src.set(rom.subarray(trailer, trailer + 4), 8);
  let literals = u32(rom, trailer + 12);
  const first = u16(rom, trailer + 16);
  let bits = first & 0xff;
  let s = packedLen - ((first & 0x8000) !== 0 ? 0 : 1);
  const table = rom.subarray(trailer + 18, trailer + 46);
  const offsetBase = (i: number) => {
    const w = u16(table, i * 2);
    return w & 0x8000 ? w - 0x10000 : w;
  };

  const out = new Uint8Array(outLen);
  let o = outLen;
  // One bit from the buffer; an empty buffer takes the next byte down, the marker bit shifted in.
  const bit = (): number => {
    let c = (bits >> 7) & 1;
    bits = (bits << 1) & 0xff;
    if (bits === 0) {
      if (s <= 0) throw new Error("Imploder stream ran out");
      const x = c;
      bits = src[--s];
      c = (bits >> 7) & 1;
      bits = ((bits << 1) | x) & 0xff;
    }
    return c;
  };
  const LENGTH_BASE = [6, 10, 10, 18];
  const LENGTH_BITS = [1, 1, 1, 1, 2, 3, 3, 4, 4, 5, 7, 14];

  for (;;) {
    while (literals > 0) {
      if (s <= 0 || o <= 0) throw new Error("Imploder literal run past the data");
      out[--o] = src[--s];
      literals--;
    }
    if (o <= 0) break;
    // Match length (count - 1, for the copy loop) and its selector 0 to 3.
    let count: number;
    let sel: number;
    if (!bit()) (count = 1), (sel = 0);
    // biome-ignore lint/suspicious/noDuplicateElseIf: bit() reads the next bit, so each test is a different bit
    else if (!bit()) (count = 2), (sel = 1);
    // biome-ignore lint/suspicious/noDuplicateElseIf: bit() reads the next bit, so each test is a different bit
    else if (!bit()) (count = 3), (sel = 2);
    // biome-ignore lint/suspicious/noDuplicateElseIf: bit() reads the next bit, so each test is a different bit
    else if (!bit()) (count = 4), (sel = 3);
    else if (bit()) {
      count = (src[--s] - 1) & 0xff;
      sel = 3;
    } else {
      count = (((bit() << 2) | (bit() << 1) | bit()) + 5) & 0xff;
      sel = 3;
    }
    // The next run of plain bytes.
    let base = 0;
    let idx = sel;
    if (bit()) {
      if (bit()) (base = LENGTH_BASE[sel]), (idx = sel + 8);
      else (base = 2), (idx = sel + 4);
    }
    let run = 0;
    for (let n = LENGTH_BITS[idx]; n > 0; n--) run = ((run << 1) | bit()) & 0xffff;
    literals = (run + base) & 0xffff;
    // The match's distance.
    let far = 0;
    idx = sel;
    if (bit()) {
      if (bit()) (far = offsetBase(4 + sel)), (idx = sel + 8);
      else (far = offsetBase(sel)), (idx = sel + 4);
    }
    let d = 0;
    for (let n = table[16 + idx]; n > 0; n--) d = d * 2 + bit();
    let from = o + 1 + d + far;
    for (let n = count; n >= 0; n--) {
      if (o <= 0 || from <= 0 || from > outLen) throw new Error("Imploder match past the data");
      out[--o] = out[--from];
    }
  }
  return out;
}

export interface AreaRecord {
  area: number;
  /** ROM address of the packed cells. */
  cellsAt: number;
  /** ROM address of the packed layout. */
  layoutAt: number;
  /** Width in cells. */
  width: number;
}

/** The area's record in the ROM table, or null for a number past the table. */
export function areaRecord(rom: Uint8Array, area: number): AreaRecord | null {
  if (!Number.isInteger(area) || area < 0 || area >= AREA_COUNT) return null;
  const at = AREA_TABLE + area * AREA_RECORD;
  if (at + AREA_RECORD > rom.length) return null;
  return { area, cellsAt: AREA_TABLE + u32(rom, at + 0x04), layoutAt: AREA_TABLE + u32(rom, at + 0x14), width: u16(rom, at + 0x2c) };
}

export interface AreaLayout {
  area: number;
  /** Width in cells; the height is AREA_ROWS. */
  width: number;
  /** Layer 0: the cell number at column c, row r is `cells[c * AREA_ROWS + r]`. */
  cells: Uint8Array;
  /** Layers 1 and 2, the same shape (not decoded). */
  otherLayers: Uint8Array[];
  /** The cells' name-table words: cell n's word k (column k >> 2, row k & 3) is `cellWords[n * 16 + k]`. */
  cellWords: Uint16Array;
}

/** The area's layout and cells as the game unpacks them when it loads the area, or null if not in the ROM. */
export function areaLayout(rom: Uint8Array, area: number): AreaLayout | null {
  const rec = areaRecord(rom, area);
  if (!rec || rec.width === 0) return null;
  const layout = explode(rom, rec.layoutAt);
  const cellBytes = explode(rom, rec.cellsAt);
  if (!layout || !cellBytes) return null;
  const layer = rec.width * AREA_ROWS;
  if (layout.length < layer) return null;
  const cells = layout.slice(0, layer);
  if (area === 40) {
    cells[0x08] = 0x20;
    cells[0x0e] = 0x21;
    cells[0x2c] = 0x1e;
    cells[0x32] = 0x1f;
  }
  const cellWords = new Uint16Array(cellBytes.length >> 1);
  for (let i = 0; i < cellWords.length; i++) cellWords[i] = u16(cellBytes, i * 2);
  if (area === 9 || area === 44) for (let i = 0; i < 21 * 16 && i < cellWords.length; i++) cellWords[i] |= 0x6000;
  const otherLayers = [1, 2].filter((k) => layout.length >= (k + 1) * layer).map((k) => layout.slice(k * layer, (k + 1) * layer));
  return { area, width: rec.width, cells, otherLayers, cellWords };
}

/** The name-table word plane A shows at tile (tx, ty) of the area (24 tiles high), or null outside it. */
export function tileWord(layout: AreaLayout, tx: number, ty: number): number | null {
  if (tx < 0 || ty < 0 || tx >= layout.width * CELL_TILES || ty >= AREA_ROWS * CELL_TILES) return null;
  const cell = layout.cells[(tx >> 2) * AREA_ROWS + (ty >> 2)];
  const k = (tx & 3) * 4 + (ty & 3);
  return layout.cellWords[cell * 16 + k] ?? null;
}

/** The whole area as plane-A name-table words, row by row: (width x 4) tiles by 24. */
export function areaTiles(layout: AreaLayout): { width: number; height: number; words: Uint16Array } {
  const width = layout.width * CELL_TILES;
  const height = AREA_ROWS * CELL_TILES;
  const words = new Uint16Array(width * height);
  for (let ty = 0; ty < height; ty++) for (let tx = 0; tx < width; tx++) words[ty * width + tx] = tileWord(layout, tx, ty) ?? 0;
  return { width, height, words };
}
