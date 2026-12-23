// Light Crusader's companion readers: jump helper (height above floor, landing time, floor under
// the landing point, local elevation around David) and status panel (room/floor, life, max life,
// gold, equipped gear, carried items, four element counts and active spell). Pure, no Node or DOM.
//
// Every work-RAM offset and both ROM name tables are identical on the US and European builds.
// Item, equipment, element and spell names are read from a ROM in
// the library at runtime so no game text lives in the repository.

import { s32, u16 } from "../shared/bytes.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";

/** Room floor height grid: 40x40 bytes (16x16-px cells). `byte & $F8` is height in pixels ($F0 wall, $00 pit). */
export const FLOOR_GRID = 0x0000;
export const GRID_COLS = 40;
export const GRID_ROWS = 40;

/** Sorted active objects for standable-surface checks (count word at $FFCB92, 4-byte entries at $FFCC00). */
export const SOLID_COUNT = 0xcb92;
export const SOLID_LIST = 0xcc00;

/** Hero object record (a5 = $FFD020, header $8060 when active). */
export const HERO_BASE = 0xd020;
export const HERO_FLAGS = 0xd026; // bit 11 ($0800) = grounded, 0 = airborne
export const HERO_X = 0xd02a; // 16.16 fixed-point
export const HERO_Y = 0xd02e; // 16.16 fixed-point
export const HERO_Z = 0xd032; // 16.16 fixed-point
export const HERO_HALFX = 0xd042; // word (8)
export const HERO_HALFY = 0xd044; // word (8)
export const HERO_FOOT = 0xd046; // word ($15 = 21 px; grounded Z = floor + foot)
export const HERO_VX = 0xd048; // signed 16.16
export const HERO_VY = 0xd04c; // signed 16.16
export const HERO_VZ = 0xd050; // signed 16.16 (+$30000 normal, +$58000 high jump, -$70000 terminal)
export const HERO_FACING = 0xd054; // byte (8-way facing)
export const HERO_HP = 0xd058; // word (live current life)

/** Main loop state ($0004 boot/title/load, $0012 in play, $001A pause menu). */
export const GAME_STATE = 0xea06;

export const MAX_HP_TENS = 0xeb00; // byte: Max HP = value * 10
export const ATTACK = 0xeb06; // byte
export const DEFENCE = 0xeb07; // byte
export const GRAVITY = 0xeb40; // signed 16.16 ($00002000 normal)

/** Player persistent state ($FFF0xx-$FFF1xx). */
export const ROOM = 0xf016; // word: high byte = floor (0 village, 1-6 B1-B6), low byte = room
export const PLAY_TIME = 0xf01c; // long: value >>> 6 = seconds
export const ACTIVE_SPELL = 0xf022; // word: bits 0..3 (Air, Fire, Earth, Water) -> spell 0..15
export const GOLD = 0xf028; // word (unsigned)
export const STATUS_FLAGS = 0xf030; // byte: bit 3 = high jump (+$58000)
export const EQUIP_SWORD = 0xf0e0; // byte 0..7 -> item $40 + n
export const EQUIP_ARMOUR = 0xf0e1; // byte 0..7 -> item $48 + n
export const EQUIP_GLOVES = 0xf0e2; // byte 0..7 -> item $50 + n
export const ITEMS = 0xf100; // 48 bytes, each non-zero byte is an item ID ($05..$3F)
export const ITEMS_LEN = 48;
export const ELEMENTS = 0xf130; // 4 bytes: Air, Fire, Earth, Water (0..99)

/** 88 sequential entries ($01..$58), each four NUL-terminated ASCII strings (DE, ES, FR, EN). */
export const ITEM_NAMES_ROM = 0x57a4d;
export const ITEM_NAME_COUNT = 0x58;
/** 16 self-relative big-endian word offsets for spell masks 0..15 (string at base + i*2 + rel). */
export const SPELL_TABLE_ROM = 0x163e5e;

const DEFAULT_GRAVITY = 0x2000;
const TERMINAL_VZ = -0x70000;
const MAX_PREDICT_FRAMES = 180;
/** Normal jump peak (+37 px) and high-jump peak (+96 px), for colouring reachable ledges. */
export const NORMAL_JUMP_REACH = 37;
export const HIGH_JUMP_REACH = 96;
/** Side length of the local elevation grid around David (odd, centred on David's cell). */
export const LOCAL_GRID_SIZE = 9;
const LOCAL_RADIUS = (LOCAL_GRID_SIZE - 1) >> 1;

export interface RomNames {
  /** Indexed by item ID (1..88); index 0 is "". */
  items: string[];
  /** Indexed by spell bitmask (0..15). */
  spells: string[];
}

export interface JumpView {
  airborne: boolean;
  x: number;
  y: number;
  z: number;
  footOffset: number;
  floorUnder: number;
  heightAbove: number;
  vz: number;
  highJump: boolean;
  landingFrames: number;
  landingX: number;
  landingY: number;
  landingFloor: number;
  /** Landing floor minus current floor under feet (positive = higher, negative = drop). */
  landingDelta: number;
  landingPit: boolean;
  hitWall: boolean;
  /** 9x9 row-major floor heights (cx-4..cx+4, cy-4..cy+4), including standable solid objects. */
  gridSize: number;
  grid: number[];
  /** Hero sub-cell offset inside the centre cell (0..1). */
  heroSubX: number;
  heroSubY: number;
  /** Landing point in local grid coordinates (0..gridSize). */
  landRelX: number;
  landRelY: number;
}

export interface HeldItem {
  id: number;
  name: string;
  count: number;
}

export interface StatusView {
  floor: number;
  room: number;
  roomCode: string;
  hp: number;
  hpMax: number;
  gold: number;
  attack: number;
  defence: number;
  sword: string;
  armour: string;
  gloves: string;
  elements: [number, number, number, number];
  elementNames: [string, string, string, string];
  spellMask: number;
  spellName: string;
  spellCasts: number;
  items: HeldItem[];
  itemCount: number;
  paused: boolean;
}

export interface LcViews {
  on: boolean;
  map?: number[];
  goal?: string;
  jump: JumpView | null;
  status: StatusView | null;
  /** The game's look for the Game theme, once the watcher has read it. */
  gameStyle?: GameStyleView | null;
}

export const OFF: LcViews = { on: false, jump: null, status: null };

/** Title-case uppercase ROM names cleanly ("BLUE POTION" -> "Blue Potion", "L. CRUSADER" -> "L. Crusader"). */
function formatName(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, " ");
  if (!trimmed) return "";
  return trimmed.toLowerCase().replace(/(^|[\s.-])([a-z])/g, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}

function isPrintableAscii(s: string): boolean {
  if (!s.length) return false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || c > 0x7e) return false;
  }
  return true;
}

const FALLBACK_ELEMENTS: [string, string, string, string] = ["Elem 1", "Elem 2", "Elem 3", "Elem 4"];

/** Read English item, equipment, element and spell names from the cartridge ROM. */
export function readNames(rom: Uint8Array | null): RomNames {
  const items: string[] = [""];
  const spells: string[] = [];

  if (rom && rom.length > ITEM_NAMES_ROM + 0x800) {
    let off = ITEM_NAMES_ROM;
    let ok = true;
    for (let id = 1; id <= ITEM_NAME_COUNT && ok; id++) {
      let en = "";
      for (let lang = 0; lang < 4; lang++) {
        let s = "";
        while (off < rom.length && rom[off] !== 0 && s.length < 32) {
          s += String.fromCharCode(rom[off++]);
        }
        if (off >= rom.length || rom[off] !== 0) {
          ok = false;
          break;
        }
        off++;
        if (lang === 3) en = s;
      }
      if (!ok || !isPrintableAscii(en)) {
        ok = false;
        break;
      }
      items.push(formatName(en));
    }
    if (!ok) items.length = 1;
  }

  if (rom && rom.length > SPELL_TABLE_ROM + 0x100) {
    let ok = true;
    for (let i = 0; i < 16; i++) {
      const rel = (rom[SPELL_TABLE_ROM + i * 2] << 8) | rom[SPELL_TABLE_ROM + i * 2 + 1];
      const srel = rel >= 0x8000 ? rel - 0x10000 : rel;
      let p = SPELL_TABLE_ROM + i * 2 + srel;
      let s = "";
      while (p >= 0 && p < rom.length && rom[p] !== 0 && s.length < 32) {
        s += String.fromCharCode(rom[p++]);
      }
      if (!isPrintableAscii(s)) {
        ok = false;
        break;
      }
      spells.push(formatName(s));
    }
    if (!ok) spells.length = 0;
  }

  return { items, spells };
}

function itemLabel(names: RomNames, id: number, prefix = "Item"): string {
  return (id > 0 && names.items[id]) || `${prefix} #${id}`;
}

function spellLabel(names: RomNames, mask: number): string {
  if (names.spells[mask]) return names.spells[mask];
  return mask === 0 ? "None" : `Spell #${mask}`;
}

/**
 * Room terrain floor height at (x, y) for a footprint of half-widths (hx, hy), the same height as
 * the game's lookup routine gives (US $0052EC / $005106, EU $0052BE / $0050D8).
 */
export function terrainFloor(ram: Uint8Array, x: number, y: number, hx: number, hy: number): number {
  const x0 = x - hx;
  const y0 = y - hy;
  const cx0 = x0 >> 4;
  const cy0 = y0 >> 4;
  const dx = ((x0 & 15) + (hx << 1)) >> 4;
  const dy = ((y0 & 15) + (hy << 1)) >> 4;
  let best = 0;
  for (let cy = cy0; cy <= cy0 + dy; cy++) {
    if (cy < 0 || cy >= GRID_ROWS) continue;
    const row = FLOOR_GRID + cy * GRID_COLS;
    for (let cx = cx0; cx <= cx0 + dx; cx++) {
      if (cx < 0 || cx >= GRID_COLS) continue;
      const v = ram[row + cx] & 0xf8;
      if (v > best) best = v;
    }
  }
  return best;
}

/** The standable solid objects ($FFCC00, bit 7 of +$20 set; not the hero): place, half sizes and top. */
function* solids(ram: Uint8Array): Generator<{ ox: number; oy: number; ohx: number; ohy: number; top: number }> {
  const count = u16(ram, SOLID_COUNT);
  if (count <= 0 || count >= 128) return;
  for (let i = 0; i < count; i++) {
    const ptr = u16(ram, SOLID_LIST + i * 4 + 2);
    if (ptr === HERO_BASE || ptr < 0xd000 || ptr > 0xe800) continue;
    if ((ram[ptr + 0x20] & 0x80) === 0) continue;
    yield {
      ox: u16(ram, ptr + 0x0a),
      oy: u16(ram, ptr + 0x0e),
      ohx: u16(ram, ptr + 0x22),
      ohy: u16(ram, ptr + 0x24),
      top: u16(ram, ptr + 0x12) + u16(ram, ptr + 0x26),
    };
  }
}

/**
 * Total floor height under (x, y), taking both the 40x40 terrain height grid and standable solid
 * objects ($FFCC00 with bit 7 of +$20 set, US $005296-$0052DC) into account.
 */
export function floorHeight(ram: Uint8Array, x: number, y: number, hx: number, hy: number, heroFeetZ?: number): number {
  let best = terrainFloor(ram, x, y, hx, hy);
  for (const { ox, oy, ohx, ohy, top } of solids(ram)) {
    if (Math.abs(ox - x) <= ohx + hx && Math.abs(oy - y) <= ohy + hy && (heroFeetZ === undefined || heroFeetZ + 4 >= top) && top > best)
      best = top;
  }
  return best;
}

/** A window onto the terrain, with the same solid platforms at either scale. */
function elevationGrid(ram: Uint8Array, left: number, topRow: number, size: number): number[] {
  const grid = new Array<number>(size * size);
  for (let row = 0; row < size; row++) {
    const y = topRow + row;
    for (let col = 0; col < size; col++) {
      const x = left + col;
      grid[row * size + col] = x < 0 || x >= GRID_COLS || y < 0 || y >= GRID_ROWS ? 0xf0 : ram[FLOOR_GRID + y * GRID_COLS + x] & 0xf8;
    }
  }
  for (const { ox, oy, ohx, ohy, top } of solids(ram)) {
    const x0 = Math.max(0, ((ox - ohx) >> 4) - left),
      x1 = Math.min(size - 1, ((ox + ohx) >> 4) - left);
    const y0 = Math.max(0, ((oy - ohy) >> 4) - topRow),
      y1 = Math.min(size - 1, ((oy + ohy) >> 4) - topRow);
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = y * size + x;
        if (grid[i] < 0xf0) grid[i] = Math.max(grid[i], top);
      }
  }
  // A platform can overlap the marker without supporting David. Use his actual
  // footprint and height at that cell, including when he stands below a ledge.
  const x = u16(ram, HERO_X),
    y = u16(ram, HERO_Y);
  const col = (x >> 4) - left,
    row = (y >> 4) - topRow;
  if (col >= 0 && row >= 0 && col < size && row < size)
    grid[row * size + col] = floorHeight(ram, x, y, u16(ram, HERO_HALFX), u16(ram, HERO_HALFY), u16(ram, HERO_Z) - u16(ram, HERO_FOOT));
  return grid;
}

export function roomMap(ram: Uint8Array) {
  return elevationGrid(ram, 0, 0, GRID_COLS);
}

// Only the opening flag witnessed in the throne room and shop. Clear on the dungeon side.
export function openingGoal(ram: Uint8Array) {
  return ram[ROOM] === 0 && ram[0xf040] === 2 ? "Find the graveyard. Push the gravestone south to reveal the stairs." : "";
}

/** True when David is active in play or in the pause menu (false on boot, logos, title and load). */
export function inPlay(ram: Uint8Array): boolean {
  if (ram.length < 0x10000) return false;
  const state = u16(ram, GAME_STATE);
  if (state !== 0x0012 && state !== 0x001a) return false;
  if ((u16(ram, HERO_BASE) & 0x8000) === 0) return false;
  const maxTens = ram[MAX_HP_TENS];
  if (maxTens < 1 || maxTens > 40) return false;
  const hp = u16(ram, HERO_HP);
  if (hp > maxTens * 10 + 10) return false;
  return true;
}

/** Read hero height, landing time, landing floor height, and local elevation around David. */
export function readJump(ram: Uint8Array): JumpView {
  const flags = u16(ram, HERO_FLAGS);
  const airborne = (flags & 0x0800) === 0;
  let x32 = s32(ram, HERO_X);
  let y32 = s32(ram, HERO_Y);
  let z32 = s32(ram, HERO_Z);
  const hx = u16(ram, HERO_HALFX) || 8;
  const hy = u16(ram, HERO_HALFY) || 8;
  const foot = u16(ram, HERO_FOOT);
  let vx = s32(ram, HERO_VX);
  let vy = s32(ram, HERO_VY);
  let vz = s32(ram, HERO_VZ);
  const gravRaw = s32(ram, GRAVITY);
  const grav = gravRaw > 0 && gravRaw < 0x40000 ? gravRaw : DEFAULT_GRAVITY;

  const curX = x32 >> 16;
  const curY = y32 >> 16;
  const curZ = z32 >> 16;
  const floorUnder = floorHeight(ram, curX, curY, hx, hy, curZ - foot);
  const heightAbove = airborne ? Math.max(0, curZ - (floorUnder + foot)) : 0;
  const highJump = (ram[STATUS_FLAGS] & 0x08) !== 0;

  const centerCx = curX >> 4;
  const centerCy = curY >> 4;
  const grid = elevationGrid(ram, centerCx - LOCAL_RADIUS, centerCy - LOCAL_RADIUS, LOCAL_GRID_SIZE);
  const heroSubX = (curX & 15) / 16;
  const heroSubY = (curY & 15) / 16;
  const originX = (centerCx - LOCAL_RADIUS) << 4;
  const originY = (centerCy - LOCAL_RADIUS) << 4;

  let landingFrames = 0;
  let landingX = curX;
  let landingY = curY;
  let landingFloor = floorUnder;
  let hitWall = false;

  if (airborne) {
    let frames = 0;
    let landed = false;
    while (frames < MAX_PREDICT_FRAMES) {
      frames++;
      const nx32 = x32 + vx;
      const ny32 = y32 + vy;
      const nx = nx32 >> 16;
      const ny = ny32 >> 16;
      const curZi = z32 >> 16;
      const tf = terrainFloor(ram, nx, ny, hx, hy);
      if (tf + foot > curZi + 4) {
        const tfX = terrainFloor(ram, nx, y32 >> 16, hx, hy);
        const tfY = terrainFloor(ram, x32 >> 16, ny, hx, hy);
        if (vx !== 0 && tfX + foot <= curZi + 4) {
          x32 = nx32;
          vy = 0;
        } else if (vy !== 0 && tfY + foot <= curZi + 4) {
          y32 = ny32;
          vx = 0;
        } else {
          vx = 0;
          vy = 0;
          hitWall = true;
        }
      } else {
        x32 = nx32;
        y32 = ny32;
      }

      // Game subtracts gravity first, clamps at terminal speed, then adds vz to z.
      vz -= grav;
      if (vz < TERMINAL_VZ) vz = TERMINAL_VZ;
      z32 += vz;

      const px = x32 >> 16;
      const py = y32 >> 16;
      const pz = z32 >> 16;
      const fl = floorHeight(ram, px, py, hx, hy, pz - foot);
      if (vz <= 0 && pz <= fl + foot) {
        landingFrames = frames;
        landingX = px;
        landingY = py;
        landingFloor = fl;
        landed = true;
        break;
      }
    }
    if (!landed) {
      landingFrames = MAX_PREDICT_FRAMES;
      landingX = x32 >> 16;
      landingY = y32 >> 16;
      landingFloor = floorHeight(ram, landingX, landingY, hx, hy);
    }
  }

  return {
    airborne,
    x: curX,
    y: curY,
    z: curZ,
    footOffset: foot,
    floorUnder,
    heightAbove,
    vz: Math.round((s32(ram, HERO_VZ) / 65536) * 100) / 100,
    highJump,
    landingFrames,
    landingX,
    landingY,
    landingFloor,
    landingDelta: landingFloor - floorUnder,
    landingPit: airborne && landingFloor === 0,
    hitWall,
    gridSize: LOCAL_GRID_SIZE,
    grid,
    heroSubX,
    heroSubY,
    landRelX: (landingX - originX) / 16,
    landRelY: (landingY - originY) / 16,
  };
}

/** Plain floor and room label from `$FFF016` (high byte = floor 0..6, low byte = room). */
export function roomLabel(roomWord: number): string {
  const floor = (roomWord >> 8) & 0xff;
  const num = roomWord & 0xff;
  const hex = num.toString(16).toUpperCase().padStart(2, "0");
  return floor === 0 ? `Village $${hex}` : `Floor B${floor} $${hex}`;
}

/** Read room, life, max life, gold, equipped gear, elements, active spell and carried items. */
export function readStatus(ram: Uint8Array, names: RomNames): StatusView {
  const room = u16(ram, ROOM);
  const floor = (room >> 8) & 0xff;
  const hpMax = ram[MAX_HP_TENS] * 10;
  const hp = Math.min(u16(ram, HERO_HP), hpMax || u16(ram, HERO_HP));
  const gold = u16(ram, GOLD);
  const attack = ram[ATTACK];
  const defence = ram[DEFENCE];

  const sword = itemLabel(names, 0x40 + ram[EQUIP_SWORD], "Sword");
  const armour = itemLabel(names, 0x48 + ram[EQUIP_ARMOUR], "Armour");
  const gloves = itemLabel(names, 0x50 + ram[EQUIP_GLOVES], "Gloves");

  const elements: [number, number, number, number] = [ram[ELEMENTS], ram[ELEMENTS + 1], ram[ELEMENTS + 2], ram[ELEMENTS + 3]];
  const elementNames: [string, string, string, string] = [
    names.items[1] || FALLBACK_ELEMENTS[0],
    names.items[2] || FALLBACK_ELEMENTS[1],
    names.items[3] || FALLBACK_ELEMENTS[2],
    names.items[4] || FALLBACK_ELEMENTS[3],
  ];

  const spellMask = u16(ram, ACTIVE_SPELL) & 0x0f;
  const spellName = spellLabel(names, spellMask);
  let spellCasts = 0;
  if (spellMask !== 0) {
    let minCount = Infinity;
    for (let b = 0; b < 4; b++) {
      if ((spellMask & (1 << b)) !== 0 && elements[b] < minCount) minCount = elements[b];
    }
    spellCasts = Number.isFinite(minCount) ? minCount : 0;
  }

  // Group carried items in bag order so duplicates read as "Blue Potion x2".
  const items: HeldItem[] = [];
  const byId = new Map<number, HeldItem>();
  let itemCount = 0;
  for (let i = 0; i < ITEMS_LEN; i++) {
    const id = ram[ITEMS + i];
    if (id === 0) continue;
    itemCount++;
    const existing = byId.get(id);
    if (existing) {
      existing.count++;
    } else {
      const entry: HeldItem = { id, name: itemLabel(names, id), count: 1 };
      byId.set(id, entry);
      items.push(entry);
    }
  }

  return {
    floor,
    room,
    roomCode: roomLabel(room),
    hp,
    hpMax,
    gold,
    attack,
    defence,
    sword,
    armour,
    gloves,
    elements,
    elementNames,
    spellMask,
    spellName,
    spellCasts,
    items,
    itemCount,
    paused: u16(ram, GAME_STATE) === 0x001a,
  };
}
