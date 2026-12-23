// Fantastic Dizzy's area pictures: plane A's tile art and palette for any area, read from the ROM,
// and the area drawn as one picture. Pure (no browser, no Node).
//
// The area record (layout.ts, AREA_TABLE) holds two more fields used here:
//   +$00  the area's tile art, packed in the game's own format (not Imploder). The area load at
//         $116E unpacks it with the routine at $C500 to $FF0100 and copies it to video memory from
//         tile $8050 (cleared to 0 when +$00 changes, so the art starts at tile 0); the unpacked
//         length / 32 is the tile count, less 32 in area 15. Areas that share +$00 share the art
//         and the game does not load it again ($803C keeps the last +$00).
//   +$18  palette line 0, 16 colours, copied by the same routine to the RAM copy of the palette at
//         $FF9F4C (4 lines; lines 1 to 3 follow at $9F6C, $9F8C, $9FAC).
//   +$0C  (Imploder) plane B's art and its palette line 1; not used here.
// Plane A's cells name palette line 0, except in areas 9 and 44 where the first 21 cells name line 3
// (layout.ts). Line 3 is the same in every area (the status bar's and Dizzy's colours): it is read
// from the RAM copy when a picture is made while the game runs, and is otherwise left grey.
//
// The routine at $C500 is a bespoke packer that reads tables the game builds at $FFD4CA once at
// power-on (routine $C5BE, called from $3CA). Rather than retell it, `unpackArt` runs the game's own
// two routines on a 68000 core with a private bus (the ROM, and 64 KB of scratch work RAM that is
// not the game's), each from its start to its `rts`. They touch nothing but those two; the result
// is checked tile for tile against video memory (test/art.test.ts).

import { M68k } from "../../machine/src/m68k.ts";
import type { Bus } from "../../machine/src/m68k.ts";
import { AREA_COUNT, AREA_ROWS, AREA_TABLE, AREA_RECORD, areaLayout, areaTiles } from "./layout.ts";
import { u16, u32 } from "../shared/bytes.ts";

/** The game's tile-art unpacker: a0 the packed art, a1 where it goes; returns with the length in d1. */
export const UNPACK_ART = 0xc500;
/** The RAM copy of the four palette lines (64 words) the game sends to the VDP. */
export const PALETTE_RAM = 0x9f4c;
/** Pixels in an area's height (6 cells of 32). */
export const AREA_HEIGHT = AREA_ROWS * 32;

/** Most instructions the unpacker may take (the largest set takes about 2 million). */
const STEP_LIMIT = 20_000_000;
/** Where the sandbox's call returns to: an address in work RAM no code of the game's runs from. */
const RETURN_TO = 0xfffff0;
/** The top of the sandbox's stack. */
const STACK_TOP = 0xffff00;
/** The routine that builds the unpacker's tables (a2: where), called once at power-on from $3CA. */
const BUILD_TABLES = 0xc5be;
const UNPACK_TABLES = 0xffd4ca;

/**
 * Runs the game's unpacker at $C500 on the packed art at ROM address `at`, or null when it does not
 * return cleanly. First the routine at $C5BE builds the unpacker's tables at $FFD4CA, as the game
 * does once at power-on ($3CA). The bus holds the ROM (read only) and a scratch work RAM at
 * $FF0000; any other address stops it.
 */
export function unpackArt(rom: Uint8Array, at: number): Uint8Array | null {
  if (at <= 0 || at >= rom.length || rom.length < UNPACK_ART + 0x200) return null;
  const ram = new Uint8Array(0x10000);
  let bad = false;
  const bus: Bus = {
    read8(addr) {
      addr &= 0xffffff;
      if (addr < rom.length) return rom[addr];
      if (addr >= 0xff0000) return ram[addr & 0xffff];
      bad = true;
      return 0;
    },
    read16(addr) {
      addr &= 0xffffff;
      if (addr + 1 < rom.length) return u16(rom, addr);
      if (addr >= 0xff0000) return u16(ram, addr & 0xffff);
      bad = true;
      return 0;
    },
    write8(addr, value) {
      addr &= 0xffffff;
      if (addr >= 0xff0000) ram[addr & 0xffff] = value;
      else bad = true;
    },
    write16(addr, value) {
      addr &= 0xffffff;
      if (addr >= 0xff0000) {
        ram[addr & 0xffff] = (value >> 8) & 0xff;
        ram[(addr + 1) & 0xffff] = value & 0xff;
      } else bad = true;
    },
  };
  const cpu = new M68k(bus);
  cpu.s = 1;
  cpu.imask = 7;
  /** Calls the routine at `pc` with these address registers; true when it returned. */
  const call = (pc: number, a: Record<number, number>): boolean => {
    for (const [k, v] of Object.entries(a)) cpu.r[8 + Number(k)] = v | 0;
    cpu.r[15] = (STACK_TOP - 4) | 0;
    bus.write16(STACK_TOP - 4, RETURN_TO >>> 16);
    bus.write16(STACK_TOP - 2, RETURN_TO & 0xffff);
    cpu.pc = pc;
    for (let n = 0; n < STEP_LIMIT; n++) {
      if ((cpu.pc & 0xffffff) === RETURN_TO) return true;
      cpu.step();
      if (bad || cpu.halted) return false;
    }
    return false;
  };
  if (!call(BUILD_TABLES, { 2: UNPACK_TABLES })) return null;
  if (!call(UNPACK_ART, { 0: at, 1: 0xff0100 })) return null;
  const length = cpu.r[1] >>> 0;
  if (length === 0 || length > 0xfe00) return null;
  return ram.slice(0x100, 0x100 + length);
}

/** An area's plane A as a picture: its name-table words, the tile art they name, and the four palette lines. */
export interface AreaArt {
  area: number;
  /** Size in tiles (width x 24). */
  columns: number;
  rows: number;
  /** Plane A's words row by row (layout.ts, areaTiles). */
  words: Uint16Array;
  /** The tile art from tile 0, 32 bytes a tile (4 bits a pixel, 8 rows of 4 bytes). */
  tiles: Uint8Array;
  /** 64 colours as the VDP holds them (0BGR, 3 bits each). */
  palette: Uint16Array;
}

/** The ROM address of an area's packed tile art (+$00) and its palette line 0 (+$18). */
export function artRecord(rom: Uint8Array, area: number): { artAt: number; paletteAt: number } | null {
  if (!Number.isInteger(area) || area < 0 || area >= AREA_COUNT) return null;
  const at = AREA_TABLE + area * AREA_RECORD;
  if (at + AREA_RECORD > rom.length) return null;
  return { artAt: AREA_TABLE + u32(rom, at), paletteAt: AREA_TABLE + u32(rom, at + 0x18) };
}

const artCache = new WeakMap<Uint8Array, Map<number, Uint8Array | null>>();

/** An area's tile art, unpacked once per ROM and art block (areas share blocks). */
export function areaTileArt(rom: Uint8Array, area: number): Uint8Array | null {
  const rec = artRecord(rom, area);
  if (!rec) return null;
  let cache = artCache.get(rom);
  if (!cache) artCache.set(rom, (cache = new Map()));
  if (!cache.has(rec.artAt)) cache.set(rec.artAt, unpackArt(rom, rec.artAt));
  return cache.get(rec.artAt) ?? null;
}

/** The grey line 3 gets when no RAM copy of the palette is given. */
const GREYS = Array.from({ length: 16 }, (_, i) => ((i >> 1) * 0x222) & 0xeee);

/**
 * An area's picture from the ROM, or null when its layout or art is not there (area 44). `paletteRam`
 * (work RAM while the game runs) gives line 3; line 0 always comes from the ROM.
 */
export function areaArt(rom: Uint8Array, area: number, paletteRam?: Uint8Array): AreaArt | null {
  const layout = areaLayout(rom, area);
  const rec = artRecord(rom, area);
  const tiles = areaTileArt(rom, area);
  if (!layout || !rec || !tiles) return null;
  const t = areaTiles(layout);
  const palette = new Uint16Array(64);
  for (let i = 0; i < 16; i++) palette[i] = u16(rom, rec.paletteAt + i * 2) & 0xeee;
  for (let i = 0; i < 16; i++)
    palette[48 + i] = paletteRam && paletteRam.length >= 0x10000 ? u16(paletteRam, PALETTE_RAM + 96 + i * 2) & 0xeee : GREYS[i];
  return { area, columns: t.width, rows: t.height, words: t.words, tiles, palette };
}

/** A VDP colour (0BGR) as [r, g, b]: each 3-bit level times 34, the levels the player's picture uses (render.ts). */
export function rgbOf(c: number): [number, number, number] {
  const k = (v: number) => ((v >> 1) & 7) * 34;
  return [k(c & 0xf), k((c >> 4) & 0xf), k((c >> 8) & 0xf)];
}

/**
 * Draws the area as RGBA pixels (columns x 8 by rows x 8). Pixels of colour 0 (where plane B and
 * the backdrop show in the game) get `backdrop` ([r, g, b], black by default); their alpha is 255.
 * The tile's flips and palette line are honoured; the priority bit makes no difference here.
 */
export function drawArt(
  art: AreaArt,
  backdrop: [number, number, number] = [0, 0, 0],
): { width: number; height: number; rgba: Uint8ClampedArray<ArrayBuffer>; opaque: Uint8Array } {
  const width = art.columns * 8;
  const height = art.rows * 8;
  const rgba = new Uint8ClampedArray(width * height * 4);
  const opaque = new Uint8Array(width * height);
  const colours = Array.from(art.palette, (c) => rgbOf(c));
  const tileCount = art.tiles.length >> 5;
  for (let ty = 0; ty < art.rows; ty++) {
    for (let tx = 0; tx < art.columns; tx++) {
      const w = art.words[ty * art.columns + tx];
      const tile = w & 0x7ff;
      const line = (w >> 13) & 3;
      const flipX = (w & 0x800) !== 0;
      const flipY = (w & 0x1000) !== 0;
      for (let y = 0; y < 8; y++) {
        const sy = flipY ? 7 - y : y;
        for (let x = 0; x < 8; x++) {
          const sx = flipX ? 7 - x : x;
          let index = 0;
          if (tile < tileCount) {
            const b = art.tiles[(tile << 5) + sy * 4 + (sx >> 1)];
            index = sx & 1 ? b & 15 : b >> 4;
          }
          const p = (ty * 8 + y) * width + tx * 8 + x;
          const rgb = index ? colours[line * 16 + index] : backdrop;
          rgba[p * 4] = rgb[0];
          rgba[p * 4 + 1] = rgb[1];
          rgba[p * 4 + 2] = rgb[2];
          rgba[p * 4 + 3] = 255;
          opaque[p] = index ? 1 : 0;
        }
      }
    }
  }
  return { width, height, rgba, opaque };
}

// ---- the picture as a kept record (JSON-safe), so the panels can draw it where the ROM is not

/** What the companion keeps for an area's picture ("area-N.json"): plane A, its art and colours. */
export interface KeptArt {
  /** Changes when the record's shape does. */
  version: number;
  area: number;
  columns: number;
  rows: number;
  /** Base64 of the words (big-endian), the tile art and the 64 colours (big-endian words). */
  words: string;
  tiles: string;
  palette: string;
}
export const KEPT_ART_VERSION = 1;
export const artName = (area: number) => `area-${area}.json`;

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Base64 of bytes (no browser or Node helper, so it runs anywhere). */
export function toBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out +=
      B64[(n >> 18) & 63] +
      B64[(n >> 12) & 63] +
      (i + 1 < bytes.length ? B64[(n >> 6) & 63] : "=") +
      (i + 2 < bytes.length ? B64[n & 63] : "=");
  }
  return out;
}

export function fromBase64(text: string): Uint8Array {
  const clean = text.replace(/=+$/, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n =
      (B64.indexOf(clean[i]) << 18) |
      (B64.indexOf(clean[i + 1]) << 12) |
      (Math.max(0, B64.indexOf(clean[i + 2] ?? "A")) << 6) |
      Math.max(0, B64.indexOf(clean[i + 3] ?? "A"));
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

const wordsToBytes = (w: Uint16Array) => {
  const b = new Uint8Array(w.length * 2);
  for (let i = 0; i < w.length; i++) (b[i * 2] = w[i] >> 8), (b[i * 2 + 1] = w[i] & 255);
  return b;
};
const bytesToWords = (b: Uint8Array) => {
  const w = new Uint16Array(b.length >> 1);
  for (let i = 0; i < w.length; i++) w[i] = (b[i * 2] << 8) | b[i * 2 + 1];
  return w;
};

/** The kept form of a picture. Only the tiles plane A names are kept; the rest are left zero (trailing ones cut). */
export function keepArt(art: AreaArt): KeptArt {
  let last = -1;
  for (const w of art.words) last = Math.max(last, w & 0x7ff);
  const tiles = art.tiles.slice(0, Math.min(art.tiles.length, (last + 1) * 32));
  return {
    version: KEPT_ART_VERSION,
    area: art.area,
    columns: art.columns,
    rows: art.rows,
    words: toBase64(wordsToBytes(art.words)),
    tiles: toBase64(tiles),
    palette: toBase64(wordsToBytes(art.palette)),
  };
}

/** A picture back from its kept form, or null when it is not one. */
export function artFromKept(kept: unknown): AreaArt | null {
  const k = kept as KeptArt | null;
  if (
    !k ||
    typeof k !== "object" ||
    k.version !== KEPT_ART_VERSION ||
    typeof k.words !== "string" ||
    typeof k.tiles !== "string" ||
    typeof k.palette !== "string"
  )
    return null;
  const words = bytesToWords(fromBase64(k.words));
  if (words.length !== k.columns * k.rows) return null;
  const palette = bytesToWords(fromBase64(k.palette));
  if (palette.length !== 64) return null;
  return { area: k.area, columns: k.columns, rows: k.rows, words, tiles: fromBase64(k.tiles), palette };
}
