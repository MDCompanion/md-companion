// Shining in the Darkness companion panels: labyrinth automap and party status. Pure (no Node,
// no browser), never writes the game's memory.
//
// Addresses for the US/Europe build (GM MK-1310 00, SHA-1 4E10C901...09EC), derived from
// ShiningForceCentral/SITDDISASM (sitd-01.asm, sitd-02.asm, sitd-03.asm, sitd-04.asm) and
// confirmed against the running cartridge:
//   - $FF2F28 (word): scene mode (0 town/title/overworld, 2 dungeon/battle, 4 castle).
//   - $FF000F (byte): party facing (0 N, 1 E, 2 S, 3 W).
//   - $FF0010 / $FF0011 (byte each): party x and y (1..30 inside the 32x32 floor grid; y grows south).
//   - $FF0017 (byte): floor index (0..12).
//   - $FF0400..$FF07FF (1024 bytes): live 32x32 floor tile grid (row-major y * 32 + x), decompressed
//     from ROM table $08011C -> $0956EA on floor entry (map loader at $4AEA) with opened chests ($86 -> $8D)
//     and story doors overlaid. Bit 6 ($40) marks walls; $00..$7F are walkable floor cells ($07/$08
//     are trap floors/pits handled at $898E; $1E/$1F are opened doors/gates); $80..$BF are interactive
//     or locked cells ($81/$82/$83 locked doors; $8B unlocked swinging door; $84/$85 stairs; $86/$8D
//     chests; $8F fountain).
//   - $FF1900..$FF1F17 (13 * 120 bytes): the game's own visited-squares bitmap (updated at $C854), kept
//     inside the $FF1600..$FF1FFF SRAM save block. Each floor has 30 rows (y = 1..30) of big-endian
//     u32 words; square (x, y) is bit (31 - x) of row (y - 1). Because it lives in work RAM and SRAM,
//     it automatically follows game saves, saved states and rewind.
//   - $FF1600 (byte): party join mask (slot 0 Hero always active; bit 0 Milo, bit 1 Pyra — from
//     disassembly, not seen set live).
//   - $FF16A4 (u32): gold; $FF16A8 (3x u16): HP now; $FF16AE (3x u16): MP now; $FF16B4 (3x u16):
//     HP max; $FF16BA (3x u16): MP max; $FF16D8 (3x u16): level; $FF16DE (3x u32): EXP;
//     $FF172E (3x 4 bytes): status flags (+0 paralyzed, +1 poisoned, +2 cursed — from disassembly,
//     not seen set live);
//     $FF173A (3x 5 bytes): 0-terminated character names in the game's custom character table.

import { u16, u32 } from "../shared/bytes.ts";
import { readGoal } from "./goals.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";

export const GRID_SIZE = 32;
export const MAX_FLOOR = 12;

export const SCENE_MODE = 0x2f28;
export const DUNGEON_MODE = 2;

export const FACING_ADDR = 0x000f;
export const POS_X_ADDR = 0x0010;
export const POS_Y_ADDR = 0x0011;
export const FLOOR_ADDR = 0x0017;

export const MAP_RAM = 0x0400;
export const VISITED_RAM = 0x1900;
export const VISITED_STRIDE = 120;

export const PARTY_FLAGS = 0x1600;
export const GOLD_ADDR = 0x16a4;
export const HP_ADDR = 0x16a8;
export const MP_ADDR = 0x16ae;
export const HP_MAX_ADDR = 0x16b4;
export const MP_MAX_ADDR = 0x16ba;
export const LEVEL_ADDR = 0x16d8;
export const EXP_ADDR = 0x16de;
export const STATUS_ADDR = 0x172e;
export const NAME_ADDR = 0x173a;

export type Facing = "N" | "E" | "S" | "W";
export const FACING_NAMES: readonly Facing[] = ["N", "E", "S", "W"];

export type UnexploredMode = "shown" | "hidden";

/**
 * Single-character cell codes for the 32x32 automap grid (row-major y * 32 + x):
 *   " " hidden (fog of war)
 *   "#" wall (tile & 0x40, including $C0 solid walls and $D3/$DB illusion walls)
 *   "." unvisited walkable floor
 *   "," visited walkable floor
 *   "d" unlocked/open door or exit (Floor 0 (16,31) exit opened at $F852, $8B swinging door, $1E/$1F opened)
 *   "l" locked door ($81 bronze / Dwarf's Key, $82 Rune Key, $83 cell / Cell Key)
 *   "u" stairs up ($84)
 *   "v" stairs down ($85)
 *   "c" closed chest ($86)
 *   "o" opened chest ($8D)
 *   "p" trap floor / open pit ($07, $08 handled at $898E)
 *   "f" fountain ($8F)
 *   "s" other special tile ($90, $92 false wall, $93, $96, $97, $98, $9B, etc.)
 */
export type CellKind = " " | "#" | "." | "," | "d" | "l" | "u" | "v" | "c" | "o" | "p" | "f" | "s";

/**
 * Area names by floor index 0..12, paired with FLOOR_NUMBERS (ROM $CA96) via formatFloorTitle.
 * Derived from the SITDDISASM stair table at $6144, the cave entrance banners at $31CE
 * ($863..$866), RPGClassics Shrine (shrines.rpgclassics.com/genesis/sitd/ walkthroughs and cave
 * maps) and TASVideos Topic 6070 / 8188 (Dammit's minimap for DarkKobold's TAS).
 * Floors 7 and 12 are unnamed in public sources (sharing ROM maps with floors 8 and 11 and
 * absent from the stair table at $6144) and display as "Cave, Level N" using the number at $CA96.
 */
export const FLOOR_NAMES: readonly string[] = [
  "Labyrinth", // 0 -> Level 1
  "Labyrinth", // 1 -> Level 2
  "Labyrinth", // 2 -> Level 3
  "Labyrinth", // 3 -> Level 4
  "Labyrinth", // 4 -> Level 5
  "Cave of Wisdom", // 5 -> Level 1 (Floor 0 (6,8) -> (28,25), banner $866)
  "Cave of Wisdom", // 6 -> Level 2 (5 stairs from Floor 5)
  "Cave", // 7 -> Level 3 (unnamed; shares map $09699E with Floor 8)
  "Cave of Truth", // 8 -> Level 1 (Floor 0 (28,1) -> (1,30), banner $865)
  "Cave of Strength", // 9 -> Level 1 (Floor 0 (28,26) -> (1,1), banner $863)
  "Cave of Strength / Courage", // 10 -> Level 2 (stairs from Floor 9 (6,12) & Floor 11 (24,15)/(22,21))
  "Cave of Courage", // 11 -> Level 1 (Floor 0 (18,22) -> (30,1), banner $864)
  "Cave", // 12 -> Level 2 (unnamed; shares map $096FE8 with Floor 11)
];

/** The floor display at $C9FE reads level numbers from the table at $CA96 (SITDDISASM). */
export const FLOOR_NUMBERS: readonly number[] = [1, 2, 3, 4, 5, 1, 2, 3, 1, 1, 2, 1, 2];

/** Formats the floor title shown on the Map panel using the area name and the level number from $CA96. */
export function formatFloorTitle(floorName: string, floorNumber: number): string {
  return `${floorName}, Level ${floorNumber}`;
}

export interface AutomapView {
  on: boolean;
  floor: number;
  floorName: string;
  floorNumber: number;
  width: number;
  height: number;
  /** 1024-character row-major grid of CellKind codes when on, empty string when off. */
  cells: string;
  party: { x: number; y: number; facing: Facing } | null;
  visitedCount: number;
  unexplored: UnexploredMode;
}

export interface MemberView {
  slot: number;
  name: string;
  level: number;
  hp: number;
  hpMax: number;
  mp: number;
  mpMax: number;
  exp: number;
  condition: string;
}

export interface PartyView {
  on: boolean;
  gold: number;
  members: MemberView[];
  /** What to do next (goals.ts). */
  goal: string;
}

export interface SitdViews {
  on: boolean;
  automap: AutomapView;
  party: PartyView;
  unexplored: UnexploredMode;
  /** The game's look, once a window has shown (gamestyle.ts). */
  gameStyle?: GameStyleView | null;
}

export const OFF_AUTOMAP: AutomapView = {
  on: false,
  floor: -1,
  floorName: "",
  floorNumber: 0,
  width: GRID_SIZE,
  height: GRID_SIZE,
  cells: "",
  party: null,
  visitedCount: 0,
  unexplored: "shown",
};

export const OFF_PARTY: PartyView = {
  on: false,
  gold: 0,
  members: [],
  goal: "",
};

export const OFF: SitdViews = {
  on: false,
  automap: OFF_AUTOMAP,
  party: OFF_PARTY,
  unexplored: "shown",
};

/** Name character codes from the tables at $2DC6 and $CAA3 (SITDDISASM). */
const EXTRA_CHARS: Record<number, string> = {
  0x3f: " ",
  0x40: "-",
  0x41: "!",
  0x42: "?",
  0x43: ".",
  0x44: ",",
  0x45: "'",
  0x46: "/",
  0x47: ":",
};

export function decodeName(ram: Uint8Array, offset: number, maxLen = 5): string {
  let out = "";
  for (let i = 0; i < maxLen; i++) {
    const b = ram[offset + i];
    if (b === 0) break;
    if (b >= 0x01 && b <= 0x0a) out += String.fromCharCode(0x30 + (b - 0x01));
    else if (b >= 0x0b && b <= 0x24) out += String.fromCharCode(0x61 + (b - 0x0b));
    else if (b >= 0x25 && b <= 0x3e) out += String.fromCharCode(0x41 + (b - 0x25));
    else if (EXTRA_CHARS[b] !== undefined) out += EXTRA_CHARS[b];
  }
  return out.trim();
}

export function classifyTile(byte: number, visited: boolean): CellKind {
  if ((byte & 0x40) !== 0) return "#";
  if (byte === 0x07 || byte === 0x08) return "p";
  if (byte === 0x1e || byte === 0x1f) return "d";
  if ((byte & 0x80) === 0) return visited ? "," : ".";
  switch (byte) {
    case 0x81:
    case 0x82:
    case 0x83:
      return "l";
    case 0x8b:
      return "d";
    case 0x84:
      return "u";
    case 0x85:
      return "v";
    case 0x86:
      return "c";
    case 0x8d:
      return "o";
    case 0x8f:
      return "f";
    default:
      return "s";
  }
}

/** True when square (x, y) (1..30) is marked in the game's visited bitmap at $FF1900 (updated at $C854). */
export function isVisited(ram: Uint8Array, floor: number, x: number, y: number): boolean {
  if (floor < 0 || floor > MAX_FLOOR || x < 1 || x > 30 || y < 1 || y > 30) return false;
  const row = u32(ram, VISITED_RAM + floor * VISITED_STRIDE + (y - 1) * 4);
  return ((row >>> (31 - x)) & 1) !== 0;
}

function readVisited(ram: Uint8Array, floor: number, out?: Uint8Array): number {
  if (floor < 0 || floor > MAX_FLOOR) return 0;
  let total = 0;
  const base = VISITED_RAM + floor * VISITED_STRIDE;
  for (let y = 1; y <= 30; y++) {
    const row = u32(ram, base + (y - 1) * 4);
    for (let x = 1; x <= 30; x++) {
      if ((row >>> (31 - x)) & 1) {
        if (out) out[y * GRID_SIZE + x] = 1;
        total++;
      }
    }
  }
  return total;
}

export function countVisited(ram: Uint8Array, floor: number): number {
  return readVisited(ram, floor);
}

export function inDungeon(ram: Uint8Array): boolean {
  if (ram.length < 0x3000) return false;
  if (u16(ram, SCENE_MODE) !== DUNGEON_MODE) return false;
  const floor = ram[FLOOR_ADDR];
  const x = ram[POS_X_ADDR];
  const y = ram[POS_Y_ADDR];
  return floor <= MAX_FLOOR && x >= 1 && x <= 30 && y >= 1 && y <= 30;
}

export function readAutomap(ram: Uint8Array, unexplored: UnexploredMode = "shown"): AutomapView {
  if (!inDungeon(ram)) return { ...OFF_AUTOMAP, unexplored };
  const floor = ram[FLOOR_ADDR];
  const px = ram[POS_X_ADDR];
  const py = ram[POS_Y_ADDR];
  const facing = FACING_NAMES[ram[FACING_ADDR] & 3] ?? "N";

  const visited = new Uint8Array(GRID_SIZE * GRID_SIZE);
  const visitedCount = readVisited(ram, floor, visited);

  let cells = "";
  for (let y = 0; y < GRID_SIZE; y++) {
    for (let x = 0; x < GRID_SIZE; x++) {
      const idx = y * GRID_SIZE + x;
      const v = visited[idx] === 1;
      if (unexplored === "hidden") {
        const revealed =
          v ||
          (x === px && y === py) ||
          (x > 0 && (visited[idx - 1] === 1 || (x - 1 === px && y === py))) ||
          (x + 1 < GRID_SIZE && (visited[idx + 1] === 1 || (x + 1 === px && y === py))) ||
          (y > 0 && (visited[idx - GRID_SIZE] === 1 || (x === px && y - 1 === py))) ||
          (y + 1 < GRID_SIZE && (visited[idx + GRID_SIZE] === 1 || (x === px && y + 1 === py)));
        if (!revealed) {
          cells += " ";
          continue;
        }
      }
      const byte = ram[MAP_RAM + idx];
      // Floor 0 (16, 31) uses tile $81 for the Labyrinth exit, which the exit check at $F852 opens automatically
      // when standing at (16, 30) facing South without a key (replacing it with $1E).
      cells += floor === 0 && x === 16 && y === 31 && byte === 0x81 ? "d" : classifyTile(byte, v);
    }
  }

  return {
    on: true,
    floor,
    floorName: FLOOR_NAMES[floor] ?? "Cave",
    floorNumber: FLOOR_NUMBERS[floor] ?? floor + 1,
    width: GRID_SIZE,
    height: GRID_SIZE,
    cells,
    party: { x: px, y: py, facing },
    visitedCount,
    unexplored,
  };
}

function readCondition(ram: Uint8Array, slot: number, hp: number): string {
  if (hp === 0) return "Dead";
  const base = STATUS_ADDR + slot * 4;
  const notes: string[] = [];
  if (ram[base] !== 0) notes.push("Paralyzed");
  if (ram[base + 1] !== 0) notes.push("Poisoned");
  if (ram[base + 2] !== 0) notes.push("Cursed");
  return notes.length ? notes.join(", ") : "Good";
}

const DEFAULT_NAMES = ["Hero", "Milo", "Pyra"];

export function readParty(ram: Uint8Array): PartyView {
  if (ram.length < 0x1750) return OFF_PARTY;
  const heroMaxHp = u16(ram, HP_MAX_ADDR);
  const heroLevel = u16(ram, LEVEL_ADDR);
  if (heroMaxHp === 0 || heroLevel === 0) return OFF_PARTY;

  const flags = ram[PARTY_FLAGS];
  const members: MemberView[] = [];
  for (let slot = 0; slot < 3; slot++) {
    // Slot 0 (Hero) is always present; slots 1 (Milo) and 2 (Pyra) join via $FF1600 bits 0 and 1.
    if (slot === 1 && (flags & 1) === 0) continue;
    if (slot === 2 && (flags & 2) === 0) continue;
    const hp = u16(ram, HP_ADDR + slot * 2);
    const hpMax = u16(ram, HP_MAX_ADDR + slot * 2);
    const mp = u16(ram, MP_ADDR + slot * 2);
    const mpMax = u16(ram, MP_MAX_ADDR + slot * 2);
    const level = u16(ram, LEVEL_ADDR + slot * 2);
    const exp = u32(ram, EXP_ADDR + slot * 4);
    const name = decodeName(ram, NAME_ADDR + slot * 5) || DEFAULT_NAMES[slot];
    members.push({
      slot,
      name,
      level,
      hp,
      hpMax,
      mp,
      mpMax,
      exp,
      condition: readCondition(ram, slot, hp),
    });
  }

  return {
    on: members.length > 0,
    gold: u32(ram, GOLD_ADDR),
    members,
    goal: readGoal(ram),
  };
}
