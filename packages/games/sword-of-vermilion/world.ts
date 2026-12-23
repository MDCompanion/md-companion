// Sword of Vermilion's world, read from the ROM the player loaded: the overworld, the caves and the
// names of items, spells and equipment. Pure.
//
// Formats from the public disassembly (RAMPKORV/sword-of-vermilion-disassembly, src/mapdata.asm and
// src/dungeon.asm; formats and addresses only), checked on the running game: the 3 x 3 sectors the
// game unpacks round the hero ($FF9000, 48 squares a row) matched these sectors on all 2,304
// squares.
//
// - The overworld is 16 x 8 sectors of 16 x 16 squares: a table of 128 long pointers at $3DFD4,
//   index sector y * 16 + sector x. Four slots (x 15, y 4 to 7) point at the cave table instead and
//   are never walked; they read as nothing here.
// - The caves are 44 rooms of 16 x 16 squares: a table of long pointers at $4009C.
// - Each sector or room is packed the same way: a byte under $80 is one square; $80 + n repeats the
//   next byte n + 1 times; 256 squares, row after row.
// - A square: 0 ground, 1 tree, 2 rock, 5 cave rock, $0F house, $10-$7F a cave mouth (room =
//   value - $10), $80-$8F a town gate (town = low four bits), $90-$FE another cave mouth (room =
//   value - $90), $FF the way out of a cave. Other values are scenery the hero cannot walk on.
// - Names are text ending in $FF behind long pointers: items at $25DB4 (44), spells at $25E64 (23),
//   equipment at $25EC0 (57: swords from 0, shields from $14, armour from $28).

import { u32 as long } from "../shared/bytes.ts";

export const SECTORS_X = 16;
export const SECTORS_Y = 8;
export const SECTOR = 16;
export const WORLD_W = SECTORS_X * SECTOR;
export const WORLD_H = SECTORS_Y * SECTOR;
export const CAVE_ROOMS = 44;

const OVERWORLD_TABLE = 0x3dfd4;
const CAVE_TABLE = 0x4009c;
const ITEM_NAMES = { at: 0x25db4, count: 44 };
const SPELL_NAMES = { at: 0x25e64, count: 23 };
const EQUIPMENT_NAMES = { at: 0x25ec0, count: 57 };

/** What a square is, as the map draws it. */
export type Ground = "ground" | "tree" | "rock" | "wall" | "house" | "cave" | "town" | "exit" | "other";

/** One letter per kind, so a row of squares travels as a short string. */
export const GROUND_LETTER: Record<Ground, string> = {
  ground: ".",
  tree: "T",
  rock: "^",
  wall: "#",
  house: "H",
  cave: "c",
  town: "@",
  exit: "X",
  other: "o",
};

export function groundOf(square: number): Ground {
  if (square === 0) return "ground";
  if (square === 1) return "tree";
  if (square === 2) return "rock";
  if (square === 5) return "wall";
  if (square === 0x0f) return "house";
  if (square === 0xff) return "exit";
  if (square >= 0x80 && square < 0x90) return "town";
  if (square >= 0x10) return "cave";
  return "other";
}

/** One packed sector or room at `at`: 256 squares, row after row (null when it runs off the ROM). */
export function unpack(rom: Uint8Array, at: number): Uint8Array | null {
  const out = new Uint8Array(SECTOR * SECTOR);
  let n = 0;
  while (n < out.length) {
    if (at >= rom.length) return null;
    const v = rom[at++];
    if (v < 0x80) out[n++] = v;
    else {
      if (at >= rom.length) return null;
      const square = rom[at++];
      for (let k = 0; k <= v - 0x80 && n < out.length; k++) out[n++] = square;
    }
  }
  return out;
}

export interface World {
  /** The overworld, WORLD_W x WORLD_H squares, row after row; 0xFE where a slot holds no sector. */
  overworld: Uint8Array;
  /** The cave rooms by number, 256 squares each (null when one could not be read). */
  caves: (Uint8Array | null)[];
  items: string[];
  spells: string[];
  equipment: string[];
}

/** Text ending in $FF at `at`, printable characters only (null when it is not text). */
function textAt(rom: Uint8Array, at: number): string | null {
  let s = "";
  for (let i = at; i < rom.length && s.length < 32; i++) {
    const c = rom[i];
    if (c === 0xff) return s;
    if (c < 0x20 || c > 0x7e) return null;
    s += String.fromCharCode(c);
  }
  return null;
}

function names(rom: Uint8Array, table: { at: number; count: number }): string[] {
  return Array.from({ length: table.count }, (_, i) => {
    const p = table.at + i * 4 + 3 < rom.length ? long(rom, table.at + i * 4) : rom.length;
    return (p < rom.length && textAt(rom, p)) || `#${i}`;
  });
}

/** The whole world from the ROM; the (UE) layout only (the Japanese copy is not supported). */
export function readWorld(rom: Uint8Array): World {
  const overworld = new Uint8Array(WORLD_W * WORLD_H).fill(0xfe);
  const caveTable = rom.length > CAVE_TABLE ? CAVE_TABLE : -1;
  for (let sy = 0; sy < SECTORS_Y; sy++) {
    for (let sx = 0; sx < SECTORS_X; sx++) {
      const slot = OVERWORLD_TABLE + (sy * SECTORS_X + sx) * 4;
      if (slot + 3 >= rom.length) continue;
      const p = long(rom, slot);
      const sector = p === caveTable ? null : unpack(rom, p);
      if (!sector) continue;
      for (let y = 0; y < SECTOR; y++)
        overworld.set(sector.subarray(y * SECTOR, y * SECTOR + SECTOR), (sy * SECTOR + y) * WORLD_W + sx * SECTOR);
    }
  }
  const caves = Array.from({ length: CAVE_ROOMS }, (_, i) =>
    CAVE_TABLE + i * 4 + 3 < rom.length ? unpack(rom, long(rom, CAVE_TABLE + i * 4)) : null,
  );
  return { overworld, caves, items: names(rom, ITEM_NAMES), spells: names(rom, SPELL_NAMES), equipment: names(rom, EQUIPMENT_NAMES) };
}
