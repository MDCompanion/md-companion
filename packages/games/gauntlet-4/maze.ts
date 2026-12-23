// One maze cell, built the way the painter builds it.
// Reads the layout in work RAM and the ROM tables.
//
// A floor cell's picture also depends on a group chosen when the game painted it (a stepped
// work-RAM word). The group is not stored in the layout. `floorGroup` tries the
// four groups and returns the one whose four name words are the console's, or -1 when none is.

import type { Genesis } from "../../machine/src/genesis.ts";
import { u16 as romWord, u16 as ramWord } from "../shared/bytes.ts";

/** Work RAM offset of the 32 by 32 maze. One byte is one 16px square. */
export const MAZE = 0xe246;
export const MAZE_SIDE = 32;
/** Work RAM offsets of the floor-group flag and the stepped word. */
export const FLOOR_FLAG = 0xe838;
export const FLOOR_STEP = 0xe7e4;
/** Work RAM offset of the word that picks byte $18's list. */
export const BYTE18_FLAG = 0xe842;

const GROUPS = [0, 0x40, 0x80, 0xc0];

/** Attribute rotated right by 3, with the tile number merged in: the name word the painter writes. */
export function nameWord(attr: number, tile: number): number {
  const v = attr & 0xffff;
  return ((((v >>> 3) | (v << 13)) & 0xffff) | (tile & 0xffff)) & 0xffff;
}

export function mazeByte(ram: Uint8Array, col: number, row: number): number {
  const c = ((col % MAZE_SIDE) + MAZE_SIDE) % MAZE_SIDE;
  const r = ((row % MAZE_SIDE) + MAZE_SIDE) % MAZE_SIDE;
  return ram[MAZE + r * MAZE_SIDE + c];
}

/** West, southwest and south of a square, for the floor painter. */
export function floorBits(ram: Uint8Array, col: number, row: number): number {
  let bits = 0;
  const at = (dc: number, dr: number) => mazeByte(ram, col + dc, row + dr);
  if (at(-1, 0) >= 9 && at(-1, 0) <= 18) bits |= 0x8;
  if (at(-1, 1) >= 9 && at(-1, 1) <= 18) bits |= 0x10;
  if (at(0, 1) >= 9 && at(0, 1) <= 18) bits |= 0x20;
  return bits;
}

function wallBits(ram: Uint8Array, col: number, row: number): number {
  let bits = 0;
  const at = (dc: number, dr: number, bit: number) => {
    const b = mazeByte(ram, col + dc, row + dr);
    if (b >= 9 && b <= 18) bits |= bit;
  };
  at(0, -1, 0x2);
  at(0, 1, 0x4);
  at(-1, 0, 0x8);
  at(1, 0, 0x10);
  at(-1, -1, 0x20);
  at(1, -1, 0x40);
  at(-1, 1, 0x80);
  at(1, 1, 0x100);
  return bits;
}

function sevenBits(ram: Uint8Array, col: number, row: number, self: number): number {
  let bits = 0;
  const hit = (dc: number, dr: number, bit: number) => {
    const n = mazeByte(ram, col + dc, row + dr);
    if (n === 7 || n === 8) bits |= bit;
  };
  hit(0, -1, 0x2);
  hit(0, 1, 0x4);
  hit(-1, 0, 0x8);
  hit(1, 0, 0x10);
  if (bits === 0 && self !== 8) bits = 8;
  return bits;
}

/** Floor or wall quadrant: top-left, top-right, bottom-left, bottom-right. */
function floorQuad(col8: number, row8: number): number {
  const col = ((col8 % 2) + 2) % 2;
  const row = ((row8 % 2) + 2) % 2;
  return (row << 1) | col;
}

/** Fixed-list quadrant: down a column, then across. */
function stackQuad(col8: number, row8: number): number {
  const col = ((col8 % 2) + 2) % 2;
  const row = ((row8 % 2) + 2) % 2;
  return row === 0 ? (col === 0 ? 0 : 2) : col === 0 ? 1 : 3;
}

function squareIndex(cell: number): number {
  const s = Math.floor(cell / 2);
  return ((s % MAZE_SIDE) + MAZE_SIDE) % MAZE_SIDE;
}

const FIXED_AT: Record<number, number> = {
  4: 0x19f50,
  5: 0x19f60,
  6: 0x19f70,
  0x13: 0x1a008,
  0x14: 0x19f1a,
  0x15: 0x19f1a,
  0x16: 0x19f1a,
  0x17: 0x19f1a,
  0x19: 0x19fc4,
  0x1a: 0x19fe6,
};

function floorTile(rom: Uint8Array, bits: number, quad: number): number {
  return (0x34 + romWord(rom, 0x19c42 + bits + quad * 2)) & 0xffff;
}

function wallTiles(rom: Uint8Array, ram: Uint8Array, col: number, row: number, byte: number): number[] {
  const bits = wallBits(ram, col, row);
  const index = romWord(rom, 0x1977a + bits);
  const base = romWord(rom, 0x31ede + byte * 2);
  const tiles = [];
  for (let i = 0; i < 4; i++) tiles.push((base + romWord(rom, 0x31fae + index + i * 2)) & 0xffff);
  return tiles;
}

/**
 * The name word for an 8px cell of the maze, or null when this byte has no measured painter.
 * `group` is the floor group ($0, $40, $80 or $C0). It is ignored for every other byte.
 */
export function cellName(rom: Uint8Array, ram: Uint8Array, col8: number, row8: number, group: number): number | null {
  const col = squareIndex(col8);
  const row = squareIndex(row8);
  const byte = mazeByte(ram, col, row);
  const qf = floorQuad(col8, row8);
  const qs = stackQuad(col8, row8);
  if (byte <= 3 || (byte >= 0x1b && byte <= 0x2b)) {
    const bits = floorBits(ram, col, row) | (group & 0xc0);
    return nameWord(3, floorTile(rom, bits, qf));
  }
  if (byte >= 9 && byte <= 0x12) {
    const tile = wallTiles(rom, ram, col, row, byte)[qf];
    let name = nameWord(2, tile);
    if (byte >= 0x0e) {
      const pal = nameWord((byte - 0x0e) & 3, 0);
      name = (name & 0x9fff) | pal;
    }
    return name;
  }
  if (byte === 7 || byte === 8) {
    const bits = sevenBits(ram, col, row, byte);
    const tables = [0x19e86, 0x19ea6, 0x19ec6, 0x19ee6];
    return nameWord(3, romWord(rom, tables[qs] + bits));
  }
  let at = FIXED_AT[byte];
  if (byte === 0x18) at = ramWord(ram, BYTE18_FLAG) === 1 ? 0x19f80 : 0x19f50;
  if (at === undefined) return null;
  const attr = romWord(rom, at + qs * 4);
  const tile = romWord(rom, at + qs * 4 + 2);
  return nameWord(attr, tile);
}

/**
 * Which floor group makes every 8px cell of this 16px square equal the console's name words.
 * `read` is the name word at an 8px cell. Returns -1 when no group does, and the group when one does.
 */
export function floorGroup(
  rom: Uint8Array,
  ram: Uint8Array,
  col: number,
  row: number,
  read: (col8: number, row8: number) => number,
): number {
  const col8 = col * 2;
  const row8 = row * 2;
  let found = -1;
  for (const group of GROUPS) {
    let ok = true;
    for (let dr = 0; dr < 2 && ok; dr++) {
      for (let dc = 0; dc < 2; dc++) {
        const expect = cellName(rom, ram, col8 + dc, row8 + dr, group);
        if (expect === null || expect !== read(col8 + dc, row8 + dr)) ok = false;
      }
    }
    if (!ok) continue;
    if (found >= 0 && found !== group) return found;
    found = group;
  }
  return found;
}

/** The group the next floor paint would use, from the flag and the stepped word as they stand. */
export function nextFloorGroup(ram: Uint8Array, byte: number): number {
  if (ramWord(ram, FLOOR_FLAG) === 1) {
    if (byte === 2) return 0x40;
    if (byte === 3) return 0x80;
    if (byte === 1) return 0xc0;
    return 0;
  }
  const n = ramWord(ram, FLOOR_STEP);
  return ((n * 33 + 7) >>> 1) & 0xc0;
}

/** The plane's name word at an 8px cell, wrapping the 64 by 64 name table at $E000. */
export function planeName(machine: Genesis, col8: number, row8: number): number {
  const vram = machine.vdp.vram;
  const col = ((col8 % 64) + 64) % 64;
  const row = ((row8 % 64) + 64) % 64;
  const at = 0xe000 + ((row * 64 + col) << 1);
  return ((vram[at] << 8) | vram[at + 1]) & 0xffff;
}
