// The game's own portraits, map sprites and item icons, read from the player's cartridge at run
// time for the panels. Pure. Nothing of them is in the repository: the two packed kinds are
// unpacked by the game's own routines, run on a processor with nothing but the cartridge and a
// blank work RAM, and each picture is kept beside the playthrough's log like a map copy.
//
// Where things are (the public disassembly SF2DISASM names them; pointers read in this ROM):
//   portraits   a table of 56 longs ($1C8000 points at it). Each: a count and that many longs for
//               the eyes, the same for the mouth, 16 colours, then 64 tiles packed ("stack")
//   map sprites a table of longs at $C8000, three to a sprite (up, side, down). Each: two poses of
//               nine tiles, column by column, packed ("basic"), in the window palette
//   great enemies  a table of longs at $25BFC, from map sprite 255 down. Each: 16 colours, then two
//               poses of 6 x 6 tiles packed ("stack")
//   icons       items then spells, 2 x 3 tiles each, not packed ($1D8000 points at them)

import { M68k } from "../../machine/src/m68k.ts";
import type { Bus } from "../../machine/src/m68k.ts";
import { u16, u32 } from "../shared/bytes.ts";

const PORTRAITS = 0x1c8000;
const PORTRAIT_COUNT = 56;
const SPRITES = 0xc8000;
/** The great enemies' sprites, from map sprite 255 downwards. */
const GREAT_SPRITES = 0x25bfc;
const ICONS = 0x1d8000;
/** The window palette (line 2 in play), as the cartridge keeps it. */
const WINDOW_PALETTE = 0x309e;
const UNPACK_BASIC = 0x1a84;
const UNPACK_STACK = 0x1e48;
const ALLY_SPRITES = 0x44a5e;
const ENEMY_SPRITES = 0x44aa4;
const ENEMY_TYPES = 103;
/** Icons: 128 items, then the spells. */
export const SPELL_ICONS = 128;

/** A small picture: indices into 16 colours, row by row; colour 0 is see-through. */
export interface Picture {
  width: number;
  height: number;
  /** 16 colours, red green blue. */
  colours: Uint8Array;
  pixels: Uint8Array;
}

/** A picture as one run of bytes: width, height, 48 of colours, then the pixels. */
export function packPicture(p: Picture): Uint8Array {
  const out = new Uint8Array(2 + 48 + p.pixels.length);
  out[0] = p.width;
  out[1] = p.height;
  out.set(p.colours, 2);
  out.set(p.pixels, 50);
  return out;
}

export function readPicture(b: Uint8Array): Picture | null {
  if (b.length < 50 || b.length !== 50 + b[0] * b[1]) return null;
  return { width: b[0], height: b[1], colours: b.slice(2, 50), pixels: b.slice(50) };
}

/** True when the packing routines and tables are where this file expects them. */
export function artFits(rom: Uint8Array): boolean {
  return (
    rom.length >= 0x1e0000 &&
    u32(rom, UNPACK_BASIC) === 0x48e760f0 &&
    u32(rom, UNPACK_STACK) === 0x48e77ffc &&
    u32(rom, PORTRAITS) === PORTRAITS + 4 &&
    u32(rom, ICONS) === ICONS + 4
  );
}

/** Runs one of the game's unpacking routines (source in a0, destination in a1) and returns `bytes` of what it made, or null. */
function unpack(rom: Uint8Array, routine: number, from: number, bytes: number): Uint8Array | null {
  const ram = new Uint8Array(0x10000);
  const read8 = (a: number) => ((a &= 0xffffff) >= 0xff0000 ? ram[a & 0xffff] : a < rom.length ? rom[a] : 0);
  const write8 = (a: number, v: number) => {
    if ((a & 0xffffff) >= 0xff0000) ram[a & 0xffff] = v;
  };
  const bus: Bus = {
    read8,
    read16: (a) => (read8(a) << 8) | read8(a + 1),
    write8,
    write16: (a, v) => {
      write8(a, v >> 8);
      write8(a + 1, v & 0xff);
    },
  };
  const cpu = new M68k(bus);
  cpu.setSR(0x2700);
  cpu.r[8] = from;
  cpu.r[9] = 0xffff0000 | 0;
  // A return address of 0 on a stack above what is unpacked.
  cpu.r[15] = 0xfffff000 | 0;
  cpu.pc = routine;
  for (let steps = 0; cpu.pc !== 0 && steps < 400000 && !cpu.halted; steps++) cpu.step();
  return cpu.pc === 0 ? ram.slice(0, bytes) : null;
}

/** Sixteen colour words of the cartridge as red, green, blue (the renderer's levels). */
function coloursAt(rom: Uint8Array, at: number): Uint8Array {
  const out = new Uint8Array(48);
  for (let i = 0; i < 16; i++) {
    const c = u16(rom, at + i * 2);
    out.set([((c >> 1) & 7) * 34, ((c >> 5) & 7) * 34, ((c >> 9) & 7) * 34], i * 3);
  }
  return out;
}

/** Tiles to a picture `wide` x `high` tiles; `tileAt` says which tile lies at a column and row. */
function assemble(tiles: Uint8Array, wide: number, high: number, colours: Uint8Array, tileAt: (x: number, y: number) => number): Picture {
  const width = wide * 8;
  const pixels = new Uint8Array(width * high * 8);
  for (let y = 0; y < high * 8; y++)
    for (let x = 0; x < width; x++) {
      const b = tiles[tileAt(x >> 3, y >> 3) * 32 + (y & 7) * 4 + ((x & 7) >> 1)];
      pixels[y * width + x] = x & 1 ? b & 15 : b >> 4;
    }
  return { width, height: high * 8, colours, pixels };
}

/** Portrait n (portraits.ts numbers them), 48 x 64, or null: the last two of its eight columns of tiles hold the blinking parts. */
export function portrait(rom: Uint8Array, n: number): Picture | null {
  if (!artFits(rom) || !Number.isInteger(n) || n < 0 || n >= PORTRAIT_COUNT) return null;
  let at = u32(rom, PORTRAITS + 4 + n * 4);
  // The moving eyes and mouth: not drawn here.
  at += 2 + u16(rom, at) * 4;
  at += 2 + u16(rom, at) * 4;
  const tiles = unpack(rom, UNPACK_STACK, at + 32, 64 * 32);
  return tiles && assemble(tiles, 6, 8, coloursAt(rom, at), (x, y) => y * 8 + x);
}

/** A great enemy's sprite (map sprites 246 to 255 but 253), 48 x 48 with colours of its own: four blocks of 3 x 3 tiles. */
function greatSprite(rom: Uint8Array, n: number, pose: 0 | 1): Picture | null {
  const at = u32(rom, GREAT_SPRITES + (255 - n) * 4);
  // 253 is the flying ship, larger than these.
  if (n < 246 || n === 253 || at < GREAT_SPRITES || at >= rom.length) return null;
  const tiles = unpack(rom, UNPACK_STACK, at + 32, 72 * 32);
  const block = (x: number, y: number) => Math.floor(x / 3) * 2 + Math.floor(y / 3);
  return tiles && assemble(tiles, 6, 6, coloursAt(rom, at), (x, y) => pose * 36 + block(x, y) * 9 + (x % 3) * 3 + (y % 3));
}

/** Map sprite n facing the player, 24 x 24 (the great enemies 48 x 48): the first of its two poses, or the second. */
export function mapSprite(rom: Uint8Array, n: number, pose: 0 | 1 = 0): Picture | null {
  if (!artFits(rom) || !Number.isInteger(n) || n < 0 || n > 255) return null;
  if (n >= 240) return greatSprite(rom, n, pose);
  const at = u32(rom, SPRITES + (n * 3 + 2) * 4);
  if (at < SPRITES || at >= rom.length) return null;
  const tiles = unpack(rom, UNPACK_BASIC, at, 18 * 32);
  return tiles && assemble(tiles, 3, 3, coloursAt(rom, WINDOW_PALETTE), (x, y) => pose * 9 + x * 3 + y);
}

/** An item's icon (0 to 127), or a spell's (SPELL_ICONS + its number), 16 x 24. */
export function icon(rom: Uint8Array, n: number): Picture | null {
  const at = ICONS + 4 + n * 192;
  if (!artFits(rom) || !Number.isInteger(n) || n < 0 || n > 162) return null;
  return assemble(rom.subarray(at, at + 192), 2, 3, coloursAt(rom, WINDOW_PALETTE), (x, y) => y * 2 + x);
}

/** The map sprite of a member of a class, as the game picks it (GetAllyMapsprite). */
export function memberSprite(rom: Uint8Array, member: number, classIndex: number): number {
  const top = rom[ALLY_SPRITES + (member & 31)] ?? 0;
  if (top < 2) return 0; // a cartridge this table is not in
  if (classIndex === 12 || classIndex >= 23) return top;
  if (classIndex === 0 || (classIndex >= 6 && classIndex <= 11)) return top - 1;
  if (classIndex <= 5) return top - 2;
  return classIndex % 2 === 0 ? top : top - 1;
}

export const enemySprite = (rom: Uint8Array, kind: number): number => (kind >= 0 && kind < ENEMY_TYPES ? rom[ENEMY_SPRITES + kind] : 0);

/**
 * A picture by its name in the panels: "p12" a portrait, "s65" a map sprite and "t65" its second
 * pose, "i71" an icon.
 */
export function pictureOf(rom: Uint8Array, name: string): Picture | null {
  const n = Number(name.slice(1));
  switch (name[0]) {
    case "p":
      return portrait(rom, n);
    case "s":
      return mapSprite(rom, n);
    case "t":
      return mapSprite(rom, n, 1);
    case "i":
      return icon(rom, n);
    default:
      return null;
  }
}
export const PICTURE_NAME = /^[psti]\d{1,3}$/;
