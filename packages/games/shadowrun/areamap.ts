// Shadowrun's current area as a small picture, and the game's own list of solid things and
// doors, from the ROM and one work-RAM snapshot. Pure: no video memory is needed, so the map
// panel's logic runs wherever a snapshot arrives (the page, the Node host, a tool).
//
// Measured from the area's record (map.ts) and the ROM:
//   record +$26  long: a list of rectangles in the ROM, five words each (left, right, top, bottom
//                in area pixels, both ends included, then a kind), ended by $FFFF. Kind $7F is
//                solid (buildings, fences, lamp posts); $C0 to $DE is a way in (walking into it
//                opens the place behind it: a talk screen, or another area); $80 is the way
//                out of a building, back to the area it was entered from; $DF is a public
//                terminal (taxi, vid-phone, cyberspace); 1 to $7E are other things that stop the
//                walker. The walker stops 8 pixels short of a rectangle above or below.
//   record +$34  long: the area's graphics in the ROM: +$04 a pointer to 16 colour words (colour
//                line 0), then from +$10 sets of three longs (tiles in the ROM, not packed; where
//                they go in video memory; how many bytes) until a pointer of 0.
//   ROM $C8A80   colour lines 1 to 3, the same in every area looked at.
// Checked against video memory in the first area and inside a building: every tile byte and every
// colour word the same (test/areamap.test.ts, with a ROM in the library).
//
// The picture has two samples a side for each 8 x 8 cell (4 x 4 pixels each, the mean colour of
// both layers as the game shows them, the upper over the ground), 4 bits a colour part, so an
// area 1,920 pixels wide is 480 samples wide.

import { GRID_BYTES, RECORD, ROW_BYTES, areaSize, cellEntry, word } from "./map.ts";
import { u32 as long } from "../shared/bytes.ts";

export const RECTS = RECORD + 0x26;
export const GRAPHICS = RECORD + 0x34;
/** Colour lines 1 to 3 in the ROM. */
export const FIXED_COLOURS = 0xc8a80;
export const KIND_SOLID = 0x7f;
export const KIND_WAY_OUT = 0x80;
export const KIND_DOOR_FIRST = 0xc0;
export const KIND_TERMINAL = 0xdf;
/** Most rectangles read from one list (the first area has 107). */
export const MAX_RECTS = 400;
/** Samples for each cell, a side. */
export const SAMPLES = 2;

export interface AreaRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
  kind: number;
}

function romWord(rom: Uint8Array, at: number): number {
  return at >= 0 && at + 1 < rom.length ? (rom[at] << 8) | rom[at + 1] : 0xffff;
}

/** The area's rectangles, in the list's order. Empty when the record points nowhere. */
export function areaRects(rom: Uint8Array, ram: Uint8Array): AreaRect[] {
  let p = long(ram, RECTS);
  const out: AreaRect[] = [];
  if (p === 0 || p >= rom.length || (p & 1) !== 0) return out;
  for (; out.length < MAX_RECTS && romWord(rom, p) !== 0xffff; p += 10) {
    const r = {
      left: romWord(rom, p),
      right: romWord(rom, p + 2),
      top: romWord(rom, p + 4),
      bottom: romWord(rom, p + 6),
      kind: romWord(rom, p + 8),
    };
    if (r.right < r.left || r.bottom < r.top) break;
    out.push(r);
  }
  return out;
}

/** "door" (a way in or out), "terminal" or "" for a rectangle's kind. */
export function markKind(kind: number): "door" | "terminal" | "" {
  return kind === KIND_TERMINAL ? "terminal" : kind === KIND_WAY_OUT || (kind >= KIND_DOOR_FIRST && kind < KIND_TERMINAL) ? "door" : "";
}

/** The area's size in cells (8 x 8 pixels): the grid's row length and the camera's limits. 0 by 0 when nothing fits. */
export function areaCells(ram: Uint8Array): { width: number; height: number } {
  const row = word(ram, ROW_BYTES);
  const size = areaSize(ram);
  const width = Math.min(row * 2, size.right >> 3);
  const height = Math.min(row > 0 ? Math.floor(GRID_BYTES / row) * 4 : 0, size.bottom >> 3);
  return width > 0 && height > 0 && width <= 1024 && height <= 1024 ? { width, height } : { width: 0, height: 0 };
}

/** The 64 colours of an area as the ROM gives them, each 0x0BGR with 4 bits a part (the chip's 3 bits, doubled). */
export function areaColours(rom: Uint8Array, ram: Uint8Array): Uint16Array {
  const out = new Uint16Array(64);
  const g = long(ram, GRAPHICS);
  const first = g + 7 < rom.length ? long(rom, g + 4) : 0;
  for (let i = 0; i < 64; i++) {
    const at = i < 16 ? first + i * 2 : FIXED_COLOURS + (i - 16) * 2;
    out[i] = at > 0 && at + 1 < rom.length ? ((rom[at] << 8) | rom[at + 1]) & 0x0eee : 0;
  }
  return out;
}

/** Video memory's tiles as the area's record loads them: 64 KB, 0 where the area loads nothing. */
export function areaTiles(rom: Uint8Array, ram: Uint8Array): Uint8Array {
  const out = new Uint8Array(0x10000);
  const g = long(ram, GRAPHICS);
  if (g === 0 || g + 0x10 >= rom.length) return out;
  for (let at = g + 0x10, n = 0; n < 8 && at + 11 < rom.length; at += 12, n++) {
    const from = long(rom, at);
    const to = long(rom, at + 4);
    const bytes = long(rom, at + 8);
    if (from === 0) break;
    if (from + bytes > rom.length || to + bytes > 0x10000) break;
    out.set(rom.subarray(from, from + bytes), to);
  }
  return out;
}

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/**
 * The whole area, SAMPLES samples a side for each cell, row after row: two characters a sample
 * (12 bits: red, green and blue, 4 bits each). `tiles` and `colours` are the area's own
 * (areaTiles, areaColours), or video memory's for a comparison.
 */
export function areaPicture(
  rom: Uint8Array,
  ram: Uint8Array,
  tiles = areaTiles(rom, ram),
  colours = areaColours(rom, ram),
): { width: number; height: number; text: string } {
  const cells = areaCells(ram);
  const width = cells.width * SAMPLES;
  const height = cells.height * SAMPLES;
  if (width === 0) return { width: 0, height: 0, text: "" };
  // The colour index of pixel (x, y) of a name-table word's tile, 0 when it shows nothing.
  const pixel = (entry: number, x: number, y: number): number => {
    if (entry & 0x0800) x = 7 - x;
    if (entry & 0x1000) y = 7 - y;
    const b = tiles[(entry & 0x7ff) * 32 + y * 4 + (x >> 1)];
    const c = x & 1 ? b & 15 : b >> 4;
    return c ? ((entry >> 9) & 0x30) | c : 0;
  };
  const side = 8 / SAMPLES;
  const out = new Array<string>(width * height);
  // Most cells have nothing on the upper layer: their four samples depend on the ground's word alone.
  const known = new Map<number, string[]>();
  for (let cy = 0; cy < cells.height; cy++) {
    for (let cx = 0; cx < cells.width; cx++) {
      const ground = cellEntry(rom, ram, 1, cx, cy);
      const upper = cellEntry(rom, ram, 0, cx, cy);
      const key = (upper & 0x7fff) * 0x10000 + ground;
      let four = known.get(key);
      if (!four) {
        four = [];
        for (let sy = 0; sy < SAMPLES; sy++) {
          for (let sx = 0; sx < SAMPLES; sx++) {
            let r = 0,
              g = 0,
              b = 0;
            for (let y = 0; y < side; y++) {
              for (let x = 0; x < side; x++) {
                const c = colours[pixel(upper, sx * side + x, sy * side + y) || pixel(ground, sx * side + x, sy * side + y)];
                r += c & 15;
                g += (c >> 4) & 15;
                b += (c >> 8) & 15;
              }
            }
            const n = side * side;
            // The chip's colour parts are even numbers up to 14: scale the mean to 0 to 15.
            const v = (Math.round(((r / n) * 15) / 14) << 8) | (Math.round(((g / n) * 15) / 14) << 4) | Math.round(((b / n) * 15) / 14);
            four.push(ALPHABET[v >> 6] + ALPHABET[v & 63]);
          }
        }
        if (known.size < 20000) known.set(key, four);
      }
      for (let sy = 0; sy < SAMPLES; sy++)
        for (let sx = 0; sx < SAMPLES; sx++) out[(cy * SAMPLES + sy) * width + cx * SAMPLES + sx] = four[sy * SAMPLES + sx];
    }
  }
  return { width, height, text: out.join("") };
}

const VALUE = new Int8Array(128).fill(-1);
for (let i = 0; i < 64; i++) VALUE[ALPHABET.charCodeAt(i)] = i;

/** The picture's text as RGBA bytes (`width` x `height` samples), each colour part 0 to 255; nothing when the text is not that size. */
export function pictureBytes(text: string, width: number, height: number): Uint8ClampedArray {
  if (text.length !== width * height * 2) return new Uint8ClampedArray(0);
  const out = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const v = (VALUE[text.charCodeAt(i * 2) & 127] << 6) | VALUE[text.charCodeAt(i * 2 + 1) & 127];
    out[i * 4] = ((v >> 8) & 15) * 17;
    out[i * 4 + 1] = ((v >> 4) & 15) * 17;
    out[i * 4 + 2] = (v & 15) * 17;
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** A short number that changes when either grid, the area's number or its record does (FNV-1a). */
export function areaStamp(ram: Uint8Array): number {
  let h = 0x811c9dc5;
  const run = (from: number, bytes: number) => {
    for (let i = from; i < from + bytes; i++) h = Math.imul(h ^ ram[i], 0x01000193);
  };
  run(RECORD - 2, 2);
  run(RECORD + 4, 0x5c);
  run(0x2700, GRID_BYTES);
  run(0x4700, GRID_BYTES);
  return h >>> 0;
}
