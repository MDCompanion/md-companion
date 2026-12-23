// Dune's units in their own sprite pictures, for the whole battlefield, as the game's sprite
// routine would draw them if the screen were that big. Pure.
//
// Traced on the US cartridge (Atreides mission 1, buttons only, a write watch on the sprite
// objects and the sprite buffer, the code read with tools/dev/m68kdis.ts):
// - Sprite objects are 16-byte records in a pool from $FFE6A8 to $FFF3A8 (208 of them; the free
//   list's head is at $FFF3A8). +0 long: the address of the thing's place (for a unit its record
//   +$A: y then x, 8 to a pixel); +4, +5 a blink counter and its reload; +6 word: its attribute
//   bits (priority, palette, flips) in the top 5 bits; +7 flags: bit 7 hidden, bit 6 the place
//   is in screen pixels, bit 5 blinking (bit 4 its off phase), bit 2 a shake; +8 long: the
//   picture's frame in the ROM; +$C, +$E the previous and next object of the drawing list.
// - A frame is a word (pieces less one) then 12 bytes a piece: width and height in pixels, y
//   offset, the sprite's size byte (and link), the attribute word (tile, flips, palette), x offset.
// - The routine at $1088 walks the list once a frame and fills the sprite buffer at $FFE428
//   (sent to the chip's sprite table): place minus the camera ($FFE3BE, $FFE3C0) plus 128 and the
//   piece's offsets; attribute = (piece & $9FFF) xor (object +6 & $F800), and a piece that names
//   its own palette keeps it. A piece wholly off the screen is left out.
// - The picture is chosen by $12300-$124D8 (once a frame for each unit): the facing is the
//   record's byte +$6A (0-255, 8 or 16 ways) through tables at $6C668/$6C688 (picture offset and
//   flips); it calls $9598 with the object, the picture number, the flips and the house. $9598
//   takes the frame from a table of 8-byte entries at $60E8C (+0 the tiles' ROM address, high bit
//   set when they are copied into video memory then, +4 the frame), the flips into the object's
//   bits 11-12 and the house's palette into bits 13-14 (house 1 palette 1, house 2 palette 3).
//   A tank's turret is a second object (record +$5A) whose frame $967C sets the same way.
// - Most pictures stay in video memory for the whole mission. 27 of the 205 entries of the table
//   copy their tiles into one shared place in video memory when chosen: such a picture is in
//   video memory only for the last unit that chose it.

import { GRID, GRID_SIDE, PLAYER_HOUSE, SEEN, UNITS, UNIT_BYTES, UNIT_HOUSE } from "./panels.ts";
import { u16 as word, u32 as long } from "../shared/bytes.ts";

/** Work RAM: the sprite objects' pool and its end. */
export const OBJECTS = 0xe6a8;
export const OBJECTS_END = 0xf3a8;
/** Work RAM: the drawing list's first object (a word), as play hands it to $1088 (ROM $720E); +$E links the next. */
export const DRAWN = 0xf3ac;
const OBJECT_BYTES = 16;
/** ROM: the table of pictures $9598 chooses from, and its entry count. */
export const PICTURE_TABLE = 0x60e8c;
const PICTURE_ENTRIES = 360;
/** ROM $1164: the shake's x, y offsets (as words there). */
const SHAKE: readonly (readonly [number, number])[] = [
  [0, 0],
  [0, -1],
  [1, 0],
  [0, -1],
  [1, 0],
  [0, 0],
  [1, 0],
  [0, 0],
];
/** Unit records looked at: the area up to the houses at $4D10 would hold 111. */
export const UNIT_RECORDS = 111;

const signed = (v: number) => (v << 16) >> 16;

/** One sprite of a unit's picture, in world pixels (its top left). */
export interface UnitPiece {
  x: number;
  y: number;
  /** Size in cells (1 to 4 each way). */
  cellsW: number;
  cellsH: number;
  /** The attribute word the game would write: tile, flips, palette, priority. */
  attr: number;
  /** The sprite object (its work RAM offset) the piece belongs to. */
  object: number;
}

/** A unit as the game would draw it: its pieces, front first. */
export interface UnitSprite {
  unit: number;
  own: boolean;
  /** Its place (the sprite's centre), world pixels. */
  x: number;
  y: number;
  pieces: UnitPiece[];
  /** The frame's ROM address of its first object: pictures copied into a shared place are told apart by it. */
  frames: number[];
}

/**
 * The frames whose tiles the game copies into video memory when chosen (one shared place each),
 * with the tiles' ROM addresses each may take (one per step of an animation).
 */
export function copiedSources(rom: Uint8Array): Map<number, Set<number>> {
  const out = new Map<number, Set<number>>();
  for (let i = 0; i < PICTURE_ENTRIES; i++) {
    const at = PICTURE_TABLE + i * 8;
    if (at + 8 > rom.length) break;
    const frame = long(rom, at + 4);
    if ((frame | 0) <= 0) continue;
    const tiles = long(rom, at);
    if (!(tiles & 0x80000000)) continue;
    const f = frame & 0xffffff;
    if (!out.has(f)) out.set(f, new Set());
    out.get(f)!.add(tiles & 0xffffff);
  }
  return out;
}

/** The frames whose tiles the game copies into video memory when chosen (one shared place each). */
export function copiedFrames(rom: Uint8Array): Set<number> {
  return new Set(copiedSources(rom).keys());
}

/**
 * Tiles a copied frame takes: $9598 copies as many as its first piece has cells (the words to copy
 * from the table at $9610 by the piece's size byte, 16 a cell), to that piece's own tile.
 */
export function copiedTileCount(rom: Uint8Array, frame: number): number {
  const size = rom[frame + 8];
  return (((size >> 2) & 3) + 1) * ((size & 3) + 1);
}

/** The pieces of one sprite object's frame at (x, y), as $1088 makes them (no screen test). */
export function objectPieces(rom: Uint8Array, ram: Uint8Array, object: number, x: number, y: number): UnitPiece[] | null {
  const frame = long(ram, object + 8) & 0xffffff;
  if (frame < 0x200 || frame + 2 > rom.length) return null;
  const count = word(rom, frame) + 1;
  if (count > 16 || frame + 2 + count * 12 > rom.length) return null;
  const own = word(ram, object + 6) & 0xf800;
  const pieces: UnitPiece[] = [];
  for (let k = 0; k < count; k++) {
    const e = frame + 2 + k * 12;
    const size = rom[e + 6];
    const piece = word(rom, e + 8);
    let attr = (piece & 0x9fff) ^ own;
    if (piece & 0x6000) attr = (attr & 0x9fff) | piece;
    pieces.push({
      x: x + signed(word(rom, e + 10)),
      y: y + signed(word(rom, e + 4)),
      cellsW: ((size >> 2) & 3) + 1,
      cellsH: (size & 3) + 1,
      attr,
      object,
    });
  }
  return pieces;
}

/**
 * The objects on the game's drawing list that point at a unit's place, hidden ones left out: each
 * object's address, its unit's record number and its flags byte. This is what the game draws, so
 * what is in play (a harvester whose record reads not live is still on it).
 */
export function* drawnUnitObjects(ram: Uint8Array): Generator<{ o: number; n: number; flags: number }> {
  for (
    let o = word(ram, DRAWN), guard = 0;
    o >= OBJECTS && o + OBJECT_BYTES <= OBJECTS_END && guard < 208;
    o = word(ram, o + 0xe), guard++
  ) {
    const place = long(ram, o);
    if (place >>> 16 !== 0xff) continue;
    const rel = (place & 0xffff) - UNITS - 0xa;
    if (rel < 0 || rel % UNIT_BYTES !== 0) continue;
    const n = rel / UNIT_BYTES;
    if (n >= UNIT_RECORDS) continue;
    const flags = ram[o + 7];
    if (flags & 0xc0) continue;
    if (word(ram, UNITS + n * UNIT_BYTES) !== n) continue;
    yield { o, n, flags };
  }
}

/**
 * Every unit's sprites the game draws: the objects of its drawing list that point at a unit's place
 * (a harvester whose record reads not live is still drawn, seen on later missions). Others' units
 * only on squares the player has uncovered (the game hides them under the shroud) unless `shroud`
 * is false; hidden objects left out.
 */
export function unitSprites(rom: Uint8Array, ram: Uint8Array, shroud = true): UnitSprite[] {
  const mine = word(ram, PLAYER_HOUSE);
  const byUnit = new Map<number, UnitSprite>();
  for (const { o, n, flags } of drawnUnitObjects(ram)) {
    const at = UNITS + n * UNIT_BYTES;
    let s = byUnit.get(n);
    if (!s) {
      const x = word(ram, at + 0xc) >> 3,
        y = word(ram, at + 0xa) >> 3;
      const own = ram[at + UNIT_HOUSE] === mine;
      const sx = x >> 5,
        sy = y >> 5;
      const seen = sx >= 0 && sy >= 0 && sx < GRID_SIDE && sy < GRID_SIDE && (ram[GRID + (sy * GRID_SIDE + sx) * 4 + 2] & SEEN) !== 0;
      if (shroud && !own && !seen) continue;
      s = { unit: n, own, x, y, pieces: [], frames: [] };
      byUnit.set(n, s);
    }
    // Flag bit 2: the unit's shake, a pixel at most, from its byte +$72 through the table at $1164.
    const shake = flags & 4 ? SHAKE[ram[at + 0x72] & 7] : SHAKE[0];
    const pieces = objectPieces(rom, ram, o, s.x + shake[0], s.y + shake[1]);
    if (!pieces) continue;
    // The body (record +$10) behind, any other object (a turret) in front.
    const body = word(ram, at + 0x10) === o;
    if (body) {
      s.pieces.push(...pieces);
      s.frames.push(long(ram, o + 8) & 0xffffff);
    } else {
      s.pieces.unshift(...pieces);
      s.frames.unshift(long(ram, o + 8) & 0xffffff);
    }
  }
  return [...byUnit.values()].filter((s) => s.pieces.length > 0).sort((a, b) => a.y - b.y || a.unit - b.unit);
}

/** A unit's picture: palette indices (0-63), 255 where nothing is drawn, `width` by `height`, its top left at (x, y) in world pixels. */
export interface UnitImage {
  x: number;
  y: number;
  width: number;
  height: number;
  pixels: Uint8Array;
}

export const CLEAR = 255;

/** Draws a unit's pieces from the tiles in video memory, as the chip would (the front piece last over the others). */
export function unitImage(vram: Uint8Array, pieces: UnitPiece[]): UnitImage | null {
  if (pieces.length === 0) return null;
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const p of pieces) {
    left = Math.min(left, p.x);
    top = Math.min(top, p.y);
    right = Math.max(right, p.x + p.cellsW * 8);
    bottom = Math.max(bottom, p.y + p.cellsH * 8);
  }
  const width = right - left,
    height = bottom - top;
  const pixels = new Uint8Array(width * height).fill(CLEAR);
  let any = false;
  for (let i = pieces.length - 1; i >= 0; i--) {
    const p = pieces[i];
    const hf = (p.attr & 0x800) !== 0,
      vf = (p.attr & 0x1000) !== 0;
    const pal = ((p.attr >> 13) & 3) << 4;
    const tile = p.attr & 0x7ff;
    const pw = p.cellsW * 8,
      ph = p.cellsH * 8;
    for (let py = 0; py < ph; py++) {
      const sy = vf ? ph - 1 - py : py;
      for (let px = 0; px < pw; px++) {
        const sx = hf ? pw - 1 - px : px;
        // Sprite cells go down the columns first.
        const t = (tile + (sx >> 3) * p.cellsH + (sy >> 3)) & 0x7ff;
        const b = vram[(t << 5) + ((sy & 7) << 2) + ((sx & 7) >> 1)];
        const v = sx & 1 ? b & 15 : b >> 4;
        if (v === 0) continue;
        pixels[(p.y - top + py) * width + p.x - left + px] = pal | v;
        any = true;
      }
    }
  }
  return any ? { x: left, y: top, width, height, pixels } : null;
}

/**
 * The game's sprite buffer entries for the units' pieces that fall on the console's picture,
 * worked out the way $1088 does it (for proving the arithmetic on the units the game draws):
 * [y + 128, size byte << 8, attr, x + 128] for each piece, link left out.
 */
export function screenEntries(rom: Uint8Array, ram: Uint8Array, camX: number, camY: number): string[] {
  const out: string[] = [];
  for (const s of unitSprites(rom, ram, false)) {
    for (const p of s.pieces) {
      const x = p.x - camX + 128,
        y = p.y - camY + 128;
      const w = p.cellsW * 8,
        h = p.cellsH * 8;
      if (x > 0x1bf || y > 0x15f || x + w < 0x80 || y + h < 0x80) continue;
      out.push(`${y},${((p.cellsW - 1) << 2) | (p.cellsH - 1)},${p.attr.toString(16)},${x}`);
    }
  }
  return out;
}

const SCREEN_W = 320;
const SCREEN_H = 224;

/**
 * Pieces of units the console did not draw, for the wide view's margins (the renderer's extra
 * list: x and y of the top left counted from the console picture's top left, the size byte, the
 * attribute). Tiles stay the game's, in video memory. A picture the game copies into one shared
 * place holds there only for the last unit that chose it: `banked` gives the first tile, in the
 * renderer's own bank, of the copy this piece's object last chose (-1 when not known), and the
 * piece is drawn from there (bit 8 of the size). Without `banked`, or when it is -1, the unit is
 * left out. The first piece is in front. `view` is the wide picture (left, top, right, bottom),
 * counted the same way.
 */
export function placeUnits(
  rom: Uint8Array,
  ram: Uint8Array,
  originX: number,
  originY: number,
  view: readonly [number, number, number, number],
  entry: Int16Array,
  copied: Set<number>,
  banked?: (object: number) => number,
): number {
  const list = unitSprites(rom, ram);
  list.sort((a, b) => b.y - a.y || a.unit - b.unit);
  const [left, top, right, bottom] = view;
  const bank: number[] = [];
  let n = 0;
  next: for (const s of list) {
    // Every copied frame is one piece and the copy is exactly its tiles, so its first tile is the bank's.
    bank.length = 0;
    for (const p of s.pieces) {
      const isCopied = copied.has(long(ram, p.object + 8) & 0xffffff);
      const at = isCopied && banked ? banked(p.object) : -1;
      if (isCopied && at < 0) continue next;
      bank.push(at);
    }
    for (const [i, p] of s.pieces.entries()) {
      const x = p.x - originX;
      const y = p.y - originY;
      const w = p.cellsW * 8;
      const h = p.cellsH * 8;
      if (x + w < left || y + h < top || x > right || y > bottom) continue;
      if (x >= 0 && y >= 0 && x + w <= SCREEN_W && y + h <= SCREEN_H) continue;
      if (n * 4 + 4 > entry.length) return n;
      const k = n++ << 2;
      entry[k] = x;
      entry[k + 1] = y;
      entry[k + 2] = ((p.cellsW - 1) << 2) | (p.cellsH - 1) | (bank[i] < 0 ? 0 : 0x100);
      entry[k + 3] = bank[i] < 0 ? p.attr : (p.attr & 0xf800) | bank[i];
    }
  }
  return n;
}

/** The units' pictures for the map, as sent once a second: distinct images, where each stands, and the colours. */
export interface UnitsPicture {
  /** 64 CRAM words. */
  cram: Uint16Array;
  images: { width: number; height: number; pixels: Uint8Array }[];
  /** Top left in the map picture's pixels, and the image drawn there; back to front. */
  places: { x: number; y: number; image: number }[];
}

const UNITS_MAGIC = [0x44, 0x55, 0x4e, 0x55] as const; // "DUNU"

/**
 * The units' pictures over the mission (`origin`: the world pixel of the map picture's top left).
 * A unit whose picture is not in video memory is left out and counted in `missing`: one drawn as
 * nothing at all, or one whose picture the game copies into a shared place that another unit's
 * picture may hold.
 */
export function unitsPicture(
  rom: Uint8Array,
  ram: Uint8Array,
  vram: Uint8Array,
  cram: Uint16Array,
  origin: { x: number; y: number },
  copied: Set<number>,
): { picture: UnitsPicture; drawn: number; missing: number } {
  const sprites = unitSprites(rom, ram);
  // A copied picture is in video memory only if no other unit (seen or not) uses the same frame, which names one shared place.
  const users = new Map<number, number>();
  for (const s of unitSprites(rom, ram, false)) for (const f of s.frames) if (copied.has(f)) users.set(f, (users.get(f) ?? 0) + 1);
  const images: UnitsPicture["images"] = [];
  const seen = new Map<string, number>();
  const places: UnitsPicture["places"] = [];
  let missing = 0;
  for (const s of sprites) {
    if (s.frames.some((f) => copied.has(f) && (users.get(f) ?? 0) > 1)) {
      missing++;
      continue;
    }
    const img = unitImage(vram, s.pieces);
    if (!img || img.width > 255 || img.height > 255) {
      missing++;
      continue;
    }
    const key = `${img.width}x${img.height}:${String.fromCharCode(...img.pixels)}`;
    let n = seen.get(key);
    if (n === undefined) {
      n = images.length;
      seen.set(key, n);
      images.push({ width: img.width, height: img.height, pixels: img.pixels });
    }
    places.push({ x: img.x - origin.x, y: img.y - origin.y, image: n });
  }
  return { picture: { cram: new Uint16Array(cram), images, places }, drawn: places.length, missing };
}

/** The units' pictures as bytes: "DUNU", counts, 64 colours, the images, then the places. */
export function encodeUnits(p: UnitsPicture): Uint8Array {
  let size = 4 + 4 + 128;
  for (const img of p.images) size += 2 + img.pixels.length;
  size += p.places.length * 6;
  const out = new Uint8Array(size);
  const put16 = (at: number, v: number) => ((out[at] = (v >> 8) & 0xff), (out[at + 1] = v & 0xff));
  out.set(UNITS_MAGIC, 0);
  put16(4, p.images.length);
  put16(6, p.places.length);
  let at = 8;
  for (let i = 0; i < 64; i++, at += 2) put16(at, p.cram[i]);
  for (const img of p.images) {
    out[at++] = img.width;
    out[at++] = img.height;
    out.set(img.pixels, at);
    at += img.pixels.length;
  }
  for (const pl of p.places) {
    put16(at, pl.x & 0xffff);
    put16(at + 2, pl.y & 0xffff);
    put16(at + 4, pl.image);
    at += 6;
  }
  return out;
}

/** `encodeUnits` undone, or null if the bytes are not one. */
export function decodeUnits(bytes: Uint8Array): UnitsPicture | null {
  if (bytes.length < 136 || UNITS_MAGIC.some((b, i) => bytes[i] !== b)) return null;
  const get16 = (at: number) => (bytes[at] << 8) | bytes[at + 1];
  const imageCount = get16(4),
    placeCount = get16(6);
  const cram = new Uint16Array(64);
  let at = 8;
  for (let i = 0; i < 64; i++, at += 2) cram[i] = get16(at);
  const images: UnitsPicture["images"] = [];
  for (let i = 0; i < imageCount; i++) {
    if (at + 2 > bytes.length) return null;
    const width = bytes[at],
      height = bytes[at + 1];
    at += 2;
    if (at + width * height > bytes.length) return null;
    images.push({ width, height, pixels: bytes.slice(at, at + width * height) });
    at += width * height;
  }
  if (at + placeCount * 6 > bytes.length) return null;
  const places: UnitsPicture["places"] = [];
  for (let i = 0; i < placeCount; i++, at += 6) {
    const image = get16(at + 4);
    if (image >= imageCount) return null;
    places.push({ x: signed(get16(at)), y: signed(get16(at + 2)), image });
  }
  return { cram, images, places };
}
