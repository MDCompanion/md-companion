// Phantasy Star III: the sprites of map objects the game leaves out because they lie outside the
// console's picture, worked out from the objects themselves. Pure.
//
// Checked in the running game. Objects are 64-byte records in three tables, $FFC000,
// $FFC300 and $FFC980. A record's mappings pointer is the long at +$10, its art word at +$14,
// its sprite kind at +$18 (an offset into the builder's branch table: 0, 4, 8, $C, $10, $14, $18),
// its screen position at +$1A / +$1C, its facing at +$E and its frame at +$22. Bit 5 of the first
// byte is set by the game's own off-screen test; those objects are not written into the sprite
// buffer at $FFD400. The buffer holds the same numbers the video chip is given (128 is the
// corner of the console's picture).
//
// The arithmetic below is the builder's, for each kind. Facing for kind 8 is sign-extended
// ($FF is -1, so the shape index is 0). On a frame the builder does not refresh the buffer,
// the buffer still holds the previous table: the check keeps the previous frame's pieces for
// that frame, and adds nothing new beyond the picture. `proveSprites` checks these pieces against
// the buffer. Pieces for other objects are not added: the game did not draw them. The pieces added
// beyond the picture are the ones the off-screen bit marks, and a kind-8 object (it loads its own
// tiles as it is drawn) only once the buffer has held it.

import { findBytes } from "../../machine/src/game.ts";
import { u16 as w, u32 as long } from "../shared/bytes.ts";

const s8 = (v: number) => (v << 24) >> 24;
const s16 = (v: number) => (v << 16) >> 16;

export const SPRITE_BUFFER = 0xd400;
export const OBJECT_BYTES = 0x40;
/**
 * Kind 8 reads its piece shape from the table the builder's lea names. On the US build that lea
 * is at $4F24 and the table is at $1F9E0. On the Japanese build the same lea is at $4EF4 and the
 * table is at $1F9E2. A ROM without the lea keeps $1F9E0, which is where the tests plant it.
 */
const SHAPE_US = 0x1f9e0;
const SHAPE_LEA = [0x22, 0x19, 0x49, 0xf9];
let shapeRom: Uint8Array | null = null;
let shapeAt = SHAPE_US;
function shapeOf(rom: Uint8Array): number {
  if (rom === shapeRom) return shapeAt;
  shapeRom = rom;
  const at = findBytes(rom, SHAPE_LEA);
  shapeAt = at < 0 ? SHAPE_US : ((rom[at + 4] << 24) | (rom[at + 5] << 16) | (rom[at + 6] << 8) | rom[at + 7]) >>> 0;
  return shapeAt;
}
const MAX_EXTRA = 128;
const TABLES: [number, number][] = [
  [0xc000, 0xc300],
  [0xc300, 0xc980],
  [0xc980, 0xd000],
];

export interface SpritePiece {
  y: number;
  x: number;
  size: number;
  attr: number;
  /** Set when the game's off-screen bit is set: the buffer does not hold this piece. */
  offScreen: boolean;
  /** Kind 8 loads its tiles as it is drawn. */
  loadsTiles: boolean;
  slot: number;
}

function piecesOf(ram: Uint8Array, rom: Uint8Array, a: number, slot: number): SpritePiece[] {
  const type = w(ram, a + 0x18);
  const sy = s16(w(ram, a + 0x1c));
  const sx = s16(w(ram, a + 0x1a));
  const art = w(ram, a + 0x14);
  const frame = w(ram, a + 0x22);
  const face = ram[a + 0xe];
  const map = long(ram, a + 0x10);
  if (map === 0 || map + 8 >= rom.length) return [];
  const offScreen = (ram[a] & 0x20) !== 0;
  const out: SpritePiece[] = [];
  const push = (y: number, x: number, size: number, attr: number, loadsTiles = false) => {
    out.push({ y: y & 0xffff, x: x & 0xffff, size: size & 0xff, attr: (attr | art) & 0xffff, offScreen, loadsTiles, slot });
  };
  const rw = (at: number) => (at + 1 < rom.length ? (rom[at] << 8) | rom[at + 1] : 0);
  if (type === 0) {
    push(sy + s8(rom[map]), sx + s8(rom[map + 1]), rom[map + 2], rw(map + 4));
  } else if (type === 4) {
    const a1 = map + 2;
    const a4 = a1 + rw(map) - 2;
    const tile = rw(a4 + (frame & 6)) | rw(a1 + 4);
    push(sy + s8(rom[a1]), sx + s8(rom[a1 + 1]), rom[a1 + 2], tile);
  } else if (type === 8) {
    const shape = shapeOf(rom);
    if (shape + 8 >= rom.length) return [];
    // Facing is sign-extended before the add (a facing of $FF is -1, and the index is then 0).
    const d2 = ((s8(face) + 1) << 3) + (frame & 6);
    const d3 = d2 << 1;
    const tile = rw(map + 8) | rw(shape + 6 + d3);
    push(sy + s8(rom[shape]), sx + s8(rom[shape + 1]), rom[shape + 2], tile, true);
  } else if (type === 0x0c) {
    const a1 = map + 2;
    const a4 = a1 + rw(map) - 2;
    const tile = rw(a4 + frame) | ((ram[a + 1] & 0x98) << 8);
    push(sy + s8(rom[a1]), sx + s8(rom[a1 + 1]), rom[a1 + 2], tile);
  } else if (type === 0x10 || type === 0x18) {
    let a1 = map;
    let idx: number;
    if (type === 0x10) {
      a1 = map + (face & 0xff) * 6;
      if (a1 + 4 >= rom.length) return [];
      const rel = rw(a1);
      a1 += 2;
      idx = frame & 0x0c;
      const a4 = a1 + rel - 2 + idx;
      const tile = rw(a4) | rw(a4 + 2);
      push(sy + s8(rom[a1]), sx + s8(rom[a1 + 1]), rom[a1 + 2], tile);
    } else {
      const rel = rw(a1);
      a1 += 2;
      const a4 = a1 + rel - 2 + frame;
      const tile = rw(a4) | rw(a4 + 2);
      push(sy + s8(rom[a1]), sx + s8(rom[a1 + 1]), rom[a1 + 2], tile);
    }
  } else if (type === 0x14) {
    const count = rw(map);
    let p = map + 2;
    for (let i = 0; i <= count && p + 5 < rom.length && i < 32; i++) {
      push(sy + s8(rom[p]), sx + s8(rom[p + 1]), rom[p + 2], rw(p + 4));
      p += 6;
    }
  }
  return out;
}

/** Every piece the builder's arithmetic gives, for every object that has a mappings pointer. */
export function allPieces(ram: Uint8Array, rom: Uint8Array): SpritePiece[] {
  const out: SpritePiece[] = [];
  let slot = 0;
  for (const [from, to] of TABLES) {
    for (let a = from; a < to; a += OBJECT_BYTES) {
      out.push(...piecesOf(ram, rom, a, slot));
      slot++;
    }
  }
  return out;
}

export function pieceKey(p: { y: number; x: number; size: number; attr: number }): string {
  return `${p.y},${p.x},${p.size},${p.attr}`;
}

/** The sprites in the game's buffer, in the same key as `pieceKey`. */
export function bufferKeys(ram: Uint8Array): string[] {
  const keys: string[] = [];
  let link = 0;
  const seen = new Set<number>();
  for (let n = 0; n < 80 && !seen.has(link); n++) {
    seen.add(link);
    const at = SPRITE_BUFFER + link * 8;
    const y = w(ram, at);
    const x = w(ram, at + 6);
    const size = ram[at + 2];
    const attr = w(ram, at + 4);
    if (y || x || attr) keys.push(`${y},${x},${size},${attr}`);
    link = ram[at + 3] & 0x7f;
    if (!link) break;
  }
  return keys;
}

/** How many of `buf` are among `pieces` (each piece used once). */
function covers(pieces: readonly SpritePiece[], buf: readonly string[]): number {
  const have = new Map<string, number>();
  for (const p of pieces) have.set(pieceKey(p), (have.get(pieceKey(p)) ?? 0) + 1);
  let matched = 0;
  for (const k of buf) {
    const n = have.get(k) ?? 0;
    if (n > 0) {
      have.set(k, n - 1);
      matched++;
    }
  }
  return matched;
}

/**
 * How the arithmetic compares with the buffer. `matched` is how many buffer sprites the
 * arithmetic produces. `kept` and `keptInTable` repeat `matched`. When `matched` equals `buffer`,
 * the arithmetic is the builder's.
 */
export function proveSprites(ram: Uint8Array, rom: Uint8Array): { buffer: number; matched: number; kept: number; keptInTable: number } {
  const buf = bufferKeys(ram);
  const matched = covers(allPieces(ram, rom), buf);
  return { buffer: buf.length, matched, kept: matched, keptInTable: matched };
}

/**
 * The same comparison across frames. The builder does not refresh its buffer on every frame
 * (the sprite count at $FFD01A stays 0 and the buffer keeps the previous table). A frame whose
 * current objects do not explain the buffer still matches when the previous frame's pieces do.
 */
export class SpriteProof {
  private last: SpritePiece[] = [];

  reset(): void {
    this.last = [];
  }

  frame(ram: Uint8Array, rom: Uint8Array): { buffer: number; matched: number; kept: number; keptInTable: number } {
    const pieces = allPieces(ram, rom);
    const buf = bufferKeys(ram);
    let matched = covers(pieces, buf);
    if (matched === buf.length) this.last = pieces;
    else if (covers(this.last, buf) === buf.length) matched = buf.length;
    return { buffer: buf.length, matched, kept: matched, keptInTable: matched };
  }
}

export class ObjectSprites {
  readonly entries = new Int16Array(MAX_EXTRA * 4);
  count = 0;
  private readonly rom: Uint8Array;
  /** Kind-8 slots whose tiles the game has loaded (the buffer has held the object). */
  private readonly seen = new Uint8Array(64);
  private map = -1;
  /** Pieces from the last frame whose objects explained the buffer. */
  private last: SpritePiece[] = [];

  constructor(rom: Uint8Array) {
    this.rom = rom;
  }

  take(ram: Uint8Array, _cameraX: number, _cameraY: number): void {
    const map = w(ram, 0xd022);
    if (map !== this.map) {
      this.map = map;
      this.seen.fill(0);
      this.last = [];
      this.count = 0;
    }
    const pieces = allPieces(ram, this.rom);
    const buf = bufferKeys(ram);
    if (covers(pieces, buf) !== buf.length) {
      // The builder left the previous table in place. Keep the extras from that table.
      if (covers(this.last, buf) !== buf.length) this.count = 0;
      return;
    }
    this.last = pieces;
    const inBuffer = new Map<string, number>();
    for (const k of buf) inBuffer.set(k, (inBuffer.get(k) ?? 0) + 1);
    for (const p of pieces) {
      const n = inBuffer.get(pieceKey(p)) ?? 0;
      if (n > 0 && p.loadsTiles) this.seen[p.slot] = 1;
    }
    const out = this.entries;
    let count = 0;
    for (const p of pieces) {
      if (!p.offScreen || count >= MAX_EXTRA) continue;
      if (p.loadsTiles && !this.seen[p.slot]) continue;
      if ((inBuffer.get(pieceKey(p)) ?? 0) > 0) continue;
      out[count * 4] = s16(p.x) - 128;
      out[count * 4 + 1] = s16(p.y) - 128;
      out[count * 4 + 2] = p.size;
      out[count * 4 + 3] = s16(p.attr);
      count++;
    }
    this.count = count;
  }
}
