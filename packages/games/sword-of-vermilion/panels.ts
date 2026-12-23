// Sword of Vermilion's companion views: work RAM in, the automap and the party out. Pure.
//
// Addresses are the disassembly's names (RAMPKORV/sword-of-vermilion-disassembly), each checked.
// The map is the world read from the ROM (world.ts), showing only
// what the hero has seen (the 3 x 3 squares round him that the game's own area map shows; in a dark
// cave only his own square) and the sectors and cave rooms the game's map givers have revealed
// ($FFC820, one byte per sector, cave rooms from $FFC8B0).

import type { GameStyleView } from "../shared/gamestyle.ts";
import type { Explored } from "../shared/explored.ts";
import { CAVE_ROOMS, GROUND_LETTER, SECTOR, SECTORS_X, SECTORS_Y, WORLD_H, WORLD_W, groundOf } from "./world.ts";
import type { World } from "./world.ts";

export const PROGRAM_STATE = 0xc400; // word: $0F while playing
export const GAMEPLAY_STATE = 0xc412; // word: 1-6 in a town and its houses, $13 the overworld
export const FIRST_PERSON = 0xc540; // byte: $FF in the overworld and caves
export const IN_CAVE = 0xc551; // byte: non-zero in a cave
export const CAVE_ROOM = 0xc556; // word
export const WISDOM = 0xc818; // Set during the Peak Cave conversation, tested at $7054.
export const PARMA_ROAD = 0xc861; // Sector (1,4) revealed by the man behind the shop.
export const CAVE_LIGHT = 0xc560; // byte: 0 dark, $FF Candle, 1 Lantern
export const FACING = 0xc60c; // word: 0 north, 2 west, 4 south, 6 east
export const POS_X = 0xc662; // word: square in the sector (in a cave, in the room)
export const POS_Y = 0xc664;
export const SECTOR_X = 0xc666; // word
export const SECTOR_Y = 0xc668;
export const MAP_REVEALED = 0xc820; // bytes: sector y * 16 + x; cave room + $90

/** Map number in the seen record: 0 the overworld, 1 + n cave room n. */
export const OVERWORLD_MAP = 0;
export const caveMap = (room: number) => 1 + room;

const u8 = (ram: Uint8Array, a: number) => ram[a & 0xffff] ?? 0;
const u16 = (ram: Uint8Array, a: number) => (u8(ram, a) << 8) | u8(ram, a + 1);
const u32 = (ram: Uint8Array, a: number) => ((u16(ram, a) << 16) | u16(ram, a + 2)) >>> 0;

/** A BCD number (kims, experience) as a plain number; digits above 9 read as 9. */
export function bcd(value: number, digits = 8): number {
  let out = 0;
  for (let i = digits - 1; i >= 0; i--) out = out * 10 + Math.min(9, (value >>> (i * 4)) & 0xf);
  return out;
}

export type Facing = "north" | "west" | "south" | "east";
const FACINGS: Facing[] = ["north", "west", "south", "east"];

export interface MapView {
  on: boolean;
  /** Where the hero is: the overworld, a town or a cave room. */
  place: "overworld" | "town" | "cave";
  /** A street or indoor map, in town steps instead of world squares. */
  local?: string;
  /** The cave room's number, or null. */
  room: number | null;
  width: number;
  height: number;
  /** One string a row, one letter a square (GROUND_LETTER), " " where nothing is known. */
  rows: string[];
  hero: { x: number; y: number; facing: Facing } | null;
  /** The hero's sector (overworld) or null. */
  sector: { x: number; y: number } | null;
  /** Squares seen on this map. */
  seen: number;
  /** Sectors (overworld) or rooms revealed by the game. */
  revealed: number;
}

export interface PartyView {
  on: boolean;
  /** As the game shows it (it counts from 0 and adds 1). */
  level: number;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  str: number;
  ac: number;
  int: number;
  dex: number;
  luk: number;
  kims: number;
  exp: number;
  /** Experience at which the next level comes. */
  next: number;
  poisoned: boolean;
  sword: string | null;
  shield: string | null;
  armour: string | null;
  readied: string | null;
  items: string[];
  spells: string[];
  equipment: { name: string; worn: boolean; cursed: boolean }[];
}

export interface SovViews {
  gameStyle?: GameStyleView;
  on: boolean;
  map: MapView;
  party: PartyView;
  travel: ReturnType<typeof travel>;
}

export const OFF_MAP: MapView = {
  on: false,
  place: "overworld",
  room: null,
  width: 0,
  height: 0,
  rows: [],
  hero: null,
  sector: null,
  seen: 0,
  revealed: 0,
};
export const OFF_PARTY: PartyView = {
  on: false,
  level: 0,
  hp: 0,
  maxHp: 0,
  mp: 0,
  maxMp: 0,
  str: 0,
  ac: 0,
  int: 0,
  dex: 0,
  luk: 0,
  kims: 0,
  exp: 0,
  next: 0,
  poisoned: false,
  sword: null,
  shield: null,
  armour: null,
  readied: null,
  items: [],
  spells: [],
  equipment: [],
};
export const OFF: SovViews = { on: false, map: OFF_MAP, party: OFF_PARTY, travel: { place: "", hint: "" } };

export const playing = (ram: Uint8Array) => u16(ram, PROGRAM_STATE) === 0x0f;

// The game expands this rectangle into a wrapping 32 x 32 buffer ($160D0, $16138,
// $161E8). Read the original rectangle so a pan never shows a strip from another
// part of town. Only the visible steps are added to the player's record.
function townPlan(ram: Uint8Array) {
  const state = u16(ram, GAMEPLAY_STATE);
  if (u8(ram, FIRST_PERSON) || (state !== 2 && state !== 4 && state !== 6)) return null;
  const id = u16(ram, 0xc126);
  const width = u16(ram, 0x6380);
  const height = u16(ram, 0x6382);
  const x = u16(ram, 0xc606);
  const y = u16(ram, 0xc608);
  const left = u16(ram, 0xc40e);
  const top = u16(ram, 0xc410);
  if (
    width !== u16(ram, 0xc110) ||
    height !== u16(ram, 0xc112) ||
    width * height !== u16(ram, 0xc118) ||
    0x6384 + 2 * width * height > 0x9000 ||
    x >= width ||
    y >= height ||
    left + 320 > width * 16 ||
    top + 224 > height * 16
  )
    return null;
  // The town gate numbers are 0..15. House layouts may repeat. Only show a
  // house if the whole floor fits the console, and never keep marks for it.
  if (state === 2 ? id >= 16 : width !== 20 || height !== 14) return null;
  const name = state === 2 ? (id === 0 ? "Wyclif" : id === 1 ? "Parma" : "Town") : state === 4 ? "Indoors" : "Upstairs";
  const visible = {
    x0: Math.ceil(left / 16),
    y0: Math.ceil(top / 16),
    x1: Math.floor((left + 320) / 16) - 1,
    y1: Math.floor((top + 224) / 16) - 1,
  };
  return { width, height, x, y, name, visible, record: state === 2 ? 1 + CAVE_ROOMS + id : null };
}

// The step test at $39C0 accepts high nibbles 0,2,3,E,F. The open
// doorway in Wyclif is 2, its closed shops 9 and its exit F.
function street(kind: number): string {
  switch (kind) {
    case 0:
    case 3:
    case 14:
      return ".";
    case 2:
      return "D";
    case 9:
      return "L";
    case 15:
      return "X";
    default:
      return "#";
  }
}

function townMap(ram: Uint8Array, seen: Explored, plan: NonNullable<ReturnType<typeof townPlan>>): MapView {
  const { width, height, x, y, name, record } = plan;
  const rows: string[] = [];
  for (let r = 0; r < height; r++) {
    let row = "";
    for (let c = 0; c < width; c++)
      row += record === null || seen.has(record, c, r) ? street(u8(ram, 0x6384 + 2 * (r * width + c)) >> 4) : " ";
    rows.push(row);
  }
  return {
    on: true,
    place: "town",
    local: name,
    room: null,
    width,
    height,
    rows,
    hero: { x, y, facing: facingOf(ram) },
    sector: null,
    seen: record === null ? width * height : seen.count(record),
    revealed: 0,
  };
}

/**
 * Marks what the hero sees now in `seen`; returns how many squares were new. In town,
 * mark only complete steps in the picture. In a cave, respect the light.
 */
export function markSeen(ram: Uint8Array, seen: Explored): number {
  if (!playing(ram)) return 0;
  if (u8(ram, FIRST_PERSON) !== 0xff) {
    const plan = townPlan(ram);
    if (!plan || plan.record === null || u16(ram, 0xc416)) return 0;
    return seen.mark(plan.record, plan.width, plan.height, plan.visible);
  }
  const x = u16(ram, POS_X);
  const y = u16(ram, POS_Y);
  if (x >= SECTOR || y >= SECTOR) return 0;
  if (u8(ram, IN_CAVE)) {
    const room = u16(ram, CAVE_ROOM);
    if (room >= CAVE_ROOMS) return 0;
    const r = u8(ram, CAVE_LIGHT) ? 1 : 0;
    return seen.mark(caveMap(room), SECTOR, SECTOR, {
      x0: Math.max(0, x - r),
      y0: Math.max(0, y - r),
      x1: Math.min(SECTOR - 1, x + r),
      y1: Math.min(SECTOR - 1, y + r),
    });
  }
  const sx = u16(ram, SECTOR_X);
  const sy = u16(ram, SECTOR_Y);
  if (sx >= SECTORS_X || sy >= SECTORS_Y) return 0;
  const gx = sx * SECTOR + x;
  const gy = sy * SECTOR + y;
  return seen.mark(OVERWORLD_MAP, WORLD_W, WORLD_H, {
    x0: Math.max(0, gx - 1),
    y0: Math.max(0, gy - 1),
    x1: Math.min(WORLD_W - 1, gx + 1),
    y1: Math.min(WORLD_H - 1, gy + 1),
  });
}

const facingOf = (ram: Uint8Array): Facing => FACINGS[(u16(ram, FACING) >> 1) & 3];

/** The automap now: the hero's map with what was seen and what the game revealed. */
export function readMap(ram: Uint8Array, world: World, seen: Explored): MapView {
  if (!playing(ram)) return OFF_MAP;
  const plan = townPlan(ram);
  if (plan) return townMap(ram, seen, plan);
  if ([1, 3, 5, 0x1f].includes(u16(ram, GAMEPLAY_STATE))) return OFF_MAP;
  const x = u16(ram, POS_X);
  const y = u16(ram, POS_Y);
  if (u8(ram, IN_CAVE)) {
    const room = u16(ram, CAVE_ROOM);
    const squares = world.caves[room];
    if (!squares) return OFF_MAP;
    const open = u8(ram, MAP_REVEALED + 0x90 + room) !== 0;
    const rows: string[] = [];
    for (let r = 0; r < SECTOR; r++) {
      let s = "";
      for (let c = 0; c < SECTOR; c++) s += open || seen.has(caveMap(room), c, r) ? GROUND_LETTER[groundOf(squares[r * SECTOR + c])] : " ";
      rows.push(s);
    }
    return {
      on: true,
      place: "cave",
      room,
      width: SECTOR,
      height: SECTOR,
      rows,
      hero: { x, y, facing: facingOf(ram) },
      sector: null,
      seen: seen.count(caveMap(room)),
      revealed: open ? 1 : 0,
    };
  }
  const sx = u16(ram, SECTOR_X);
  const sy = u16(ram, SECTOR_Y);
  let revealed = 0;
  const openSector = new Uint8Array(SECTORS_X * SECTORS_Y);
  for (let i = 0; i < openSector.length; i++)
    if (u8(ram, MAP_REVEALED + i)) {
      openSector[i] = 1;
      revealed++;
    }
  const rows: string[] = [];
  for (let r = 0; r < WORLD_H; r++) {
    let s = "";
    const sectorRow = (r >> 4) * SECTORS_X;
    for (let c = 0; c < WORLD_W; c++) {
      const square = world.overworld[r * WORLD_W + c];
      s += square !== 0xfe && (openSector[sectorRow + (c >> 4)] || seen.has(OVERWORLD_MAP, c, r)) ? GROUND_LETTER[groundOf(square)] : " ";
    }
    rows.push(s);
  }
  const state = u16(ram, GAMEPLAY_STATE);
  const inTown = u8(ram, FIRST_PERSON) !== 0xff && state >= 1 && state <= 6;
  const hero =
    x < SECTOR && y < SECTOR && sx < SECTORS_X && sy < SECTORS_Y ? { x: sx * SECTOR + x, y: sy * SECTOR + y, facing: facingOf(ram) } : null;
  return {
    on: true,
    place: inTown ? "town" : "overworld",
    room: null,
    width: WORLD_W,
    height: WORLD_H,
    rows,
    hero,
    sector: hero ? { x: sx, y: sy } : null,
    seen: seen.count(OVERWORLD_MAP),
    revealed,
  };
}

function list(ram: Uint8Array, lengthAt: number, most: number): number[] {
  const n = Math.min(most, u16(ram, lengthAt));
  return Array.from({ length: n }, (_, i) => u16(ram, lengthAt + 2 + i * 2));
}

const named = (names: string[], id: number) => names[id] ?? `#${id}`;
const worn = (ram: Uint8Array, at: number, names: string[]) => {
  const v = u16(ram, at);
  return v === 0xffff || (v & 0x8000) !== 0 ? null : named(names, v & 0xff);
};

/** The hero's figures, kit and spells. */
export function readParty(ram: Uint8Array, world: World): PartyView {
  if (!playing(ram)) return OFF_PARTY;
  const readied = u16(ram, 0xc4d6);
  return {
    on: true,
    level: u16(ram, 0xc640) + 1,
    hp: u16(ram, 0xc62c),
    maxHp: u16(ram, 0xc62e),
    mp: u16(ram, 0xc632),
    maxMp: u16(ram, 0xc630),
    str: u16(ram, 0xc634),
    ac: u16(ram, 0xc636),
    int: u16(ram, 0xc638),
    dex: u16(ram, 0xc63a),
    luk: u16(ram, 0xc63c),
    kims: bcd(u32(ram, 0xc620) & 0xffffff, 6),
    exp: bcd(u32(ram, 0xc624)),
    next: bcd(u32(ram, 0xc628)),
    poisoned: u16(ram, 0xc642) !== 0,
    sword: worn(ram, 0xc4d0, world.equipment),
    shield: worn(ram, 0xc4d2, world.equipment),
    armour: worn(ram, 0xc4d4, world.equipment),
    readied: readied === 0xffff || (readied & 0x8000) !== 0 ? null : named(world.spells, readied & 0xff),
    items: list(ram, 0xc442, 10).map((v) => named(world.items, v & 0xff)),
    spells: list(ram, 0xc462, 15).map((v) => named(world.spells, v & 0xff)),
    equipment: list(ram, 0xc482, 10).map((v) => ({
      name: named(world.equipment, v & 0xff),
      worn: (v & 0x8000) !== 0,
      cursed: (v & 0x0200) !== 0,
    })),
  };
}

/** A direction for the opening visit, not an attempt to infer a quest from
 * the hero's level. $C720 changes during the conversation upstairs. */
export function travel(ram: Uint8Array, map: MapView, p: PartyView) {
  const state = u16(ram, GAMEPLAY_STATE);
  const battle = state === 0x0f || state === 0x10;
  const place = battle
    ? "Battle"
    : (map.local ?? (map.place === "cave" ? `Cave ${map.room}` : map.place === "overworld" && map.on ? "Overworld" : ""));
  let hint = "";
  if (!p.on || (!battle && !map.local && u8(ram, FIRST_PERSON) !== 0xff)) return { place: "", hint: "" };
  if (battle) hint = "Tap C to strike.";
  else if (map.local && !u8(ram, 0xc720)) {
    if (map.local === "Wyclif") hint = "Visit Blade in the northwest house.";
    else if (u16(ram, 0xc126) === 0x28) hint = "Take the stairs in the northwest.";
    else if (u16(ram, 0xc126) === 0x2a) hint = "Face Blade by the bed and choose Talk.";
  } else if (u8(ram, WISDOM) && map.local === "Wyclif") {
    hint = u8(ram, PARMA_ROAD) ? "Follow the map north to Parma." : "Talk to the man behind the equipment shop.";
  } else if (map.local === "Parma" && u8(ram, WISDOM) && map.hero?.x === 30 && map.hero.y === 38) {
    hint = "Visit the king in Parma Castle.";
  } else if (map.local === "Wyclif" && !p.sword) {
    hint = p.equipment.length ? "Check your equipment before leaving." : "Visit the equipment shop near the south gate.";
  } else if (map.place === "cave" && u8(ram, FIRST_PERSON) === 0xff) {
    const light = u8(ram, CAVE_LIGHT);
    hint = light === 0 ? "Dark. Use a candle or lantern." : "The cave is lit.";
    if (map.room === 0) {
      const goal = u8(ram, WISDOM)
        ? "Return to Wyclif."
        : map.revealed
          ? "Find the old man northwest."
          : "Left at the fork. Open, then Take the map.";
      hint = (light ? "" : "Dark. Use a candle or lantern. ") + goal;
    }
  } else if (state === 0x13 && map.sector && p.sword && u8(ram, 0xc720)) {
    const { x, y } = map.sector;
    if (u8(ram, WISDOM) && u8(ram, PARMA_ROAD) && [0x60, 0x70, 0x50, 0x51, 0x41].includes(y * 16 + x))
      hint = "Follow the map north to Parma.";
    else if (x === 0 && y >= 6) hint = u8(ram, WISDOM) ? "Return to Wyclif for the Parma map." : "Go south to Peak Cave.";
  }
  return { place, hint };
}
