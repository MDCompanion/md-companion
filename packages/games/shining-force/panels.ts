// Shining Force's work RAM and ROM tables, read for the panels and the bot. Pure. RAM addresses are
// 16-bit offsets into work RAM ($FF0000 + offset), named as in the public disassembly SF1DISASM
// (sf1const.asm, sf1enums.asm), each checked on the running game.
// ROM tables are at the offsets the disassembly's data files give.

import type { GameStyleView } from "../shared/gamestyle.ts";

/** Byte: the chapter, 0 through the opening, 1 from the first town on. */
export const CURRENT_CHAPTER = 0x9c00;
/** Long: one bit per Force member who has joined, bit n for record n. */
export const FORCE_MEMBER_FLAGS = 0x9c8a;
/** Long: the Force's coins. */
export const CURRENT_GOLD = 0x9c8e;
/** 31 member records of 40 bytes, in the game's fixed order (Max first). */
export const FORCE_MEMBERS_DATA = 0x9c92;
export const FORCE_ENTRY_SIZE = 40;
export const FORCE_MEMBERS = 31;
/** Square x and y of the leader on a town or world map. */
export const MAP_SPRITE_POSITION = 0x5000;
/** Bytes: the battle cursor's square x and y (the unit whose turn it is when a turn starts). */
export const CURSOR_POSITION = 0x9c4a;
/** 32 combatants of 16 bytes: entity (255 empty, bit 7 an enemy), x, y, attack, defence, agility, move, critical, ... */
export const COMBATANT_DATA = 0xa1b6;

/** ROM: length-prefixed names (a tab stands for a space). */
export const ITEM_NAMES = 0x25640;
export const ITEM_NAMES_END = 0x25916;
/** ROM: 16 bytes an item: classes that may equip it (one bit a class), type, equip effect and value, ..., price. */
export const ITEM_DATA = 0x25916;
export const ITEM_COUNT = 63;
/** The first 32 names are the Force's classes; enemies are named by the rest. */
export const CLASS_NAMES = 0x25d6c;
export const SPELL_NAMES = 0x26404;
export const SPELL_NAMES_END = 0x26466;
/** The watcher's event that says whether the Land effect Tweak is on (fields.on "1" or "0"). */
export const LAND_FIX = "force_land";
/** ROM: 8 bytes a class, the first its move type (0-7). The list of names ends where this starts. */
const CLASS_DATA = 0x260bc;
/** ROM: per move type, 16 terrain kinds: move cost (255 blocked), then land effect in percent. */
const MOVE_COST_DATA = 0x26566;
const LAND_EFFECT_DATA = 0x265e6;
/** ROM: 4 bytes a battlefield terrain number, the first its terrain kind. */
const TERRAIN_DEFS = 0x269fe;
const TERRAIN_DEFS_END = 0x26bf2;
/** 40-byte enemy records, laid out as the Force's (class at +10, HP at +18 and +20). */
const ENEMY_DATA = 0xc628;
/** One byte a square, row by row at the battle width: bit 0 may pass, bit 1 may stop (the move prompt's grid). */
const PASSABILITY_FLAGS = 0xa4c0;
/** One byte a square at the battle width: the terrain number; the border squares are 0. */
const TERRAIN_DATA = 0xacc0;
/** Battle width and height in squares, border included. */
const MAP_WIDTH = 0xbc52,
  MAP_HEIGHT = 0xbc54;
/** The slot whose move prompt (or targeting) is up. */
const PROMPT_SLOT = 0xb4c5;

/** An item byte with this bit is equipped; 255 is an empty slot. */
const EQUIPPED = 0x80;
const EMPTY = 0xff;
const WEAPON = 0x100;
const RING = 0x200;

/** The stats an equipped item can change: what equip effects 0-5 add to. */
export type Stat = "attack" | "defence" | "agility" | "move";
const EFFECTS: Record<number, Stat[]> = {
  0: ["attack"],
  1: ["defence"],
  2: ["agility"],
  3: ["move"],
  4: ["attack"],
  5: ["attack", "defence"],
};

export interface ItemDef {
  index: number;
  name: string;
  /** One bit a class (bit 0 SDMN), from the item's own table. */
  classes: number;
  kind: "weapon" | "ring" | "other";
  /** What equipping it adds; empty for items that change no stat. */
  adds: Partial<Record<Stat, number>>;
  price: number;
}

export interface Tables {
  items: ItemDef[];
  classes: string[];
  spells: string[];
  /** Per class: its move type. */
  moveTypes?: number[];
  /** Per move type and terrain kind: land effect in percent, and move cost (255 blocked). */
  landEffect?: number[][];
  moveCost?: number[][];
  /** Per battlefield terrain number: its kind. */
  terrainKinds?: number[];
}

const u16 = (b: Uint8Array, a: number) => (b[a] << 8) | b[a + 1];
const u32 = (b: Uint8Array, a: number) => ((b[a] << 24) | (b[a + 1] << 16) | (b[a + 2] << 8) | b[a + 3]) >>> 0;

function names(rom: Uint8Array, start: number, end: number, max: number): string[] {
  const out: string[] = [];
  for (let a = start; a < end && out.length < max; ) {
    const n = rom[a];
    let s = "";
    // A tab breaks a long name over two lines: a space, or nothing after a hyphen ("Kaku-chan").
    for (let i = 1; i <= n; i++) s += rom[a + i] === 9 ? (s.endsWith("-") ? "" : " ") : String.fromCharCode(rom[a + i]);
    out.push(s);
    a += 1 + n;
  }
  return out;
}

/** The item, class and spell tables, or null when this ROM does not hold them where the verified one does. */
export function readTables(rom: Uint8Array | null): Tables | null {
  if (!rom || rom.length < SPELL_NAMES_END) return null;
  const itemNames = names(rom, ITEM_NAMES, ITEM_NAMES_END, ITEM_COUNT);
  const classes = names(rom, CLASS_NAMES, CLASS_DATA, 255);
  const spells = names(rom, SPELL_NAMES, SPELL_NAMES_END, 16);
  if (itemNames[0] !== "Medical Herb" || classes[0] !== "SDMN" || spells[0] !== "HEAL") return null;
  const items = itemNames.map((name, index): ItemDef => {
    const a = ITEM_DATA + index * 16;
    const type = u16(rom, a + 4);
    const adds: Partial<Record<Stat, number>> = {};
    for (const stat of EFFECTS[rom[a + 6]] ?? []) adds[stat] = rom[a + 7];
    return {
      index,
      name,
      classes: u32(rom, a),
      kind: type & WEAPON ? "weapon" : type & RING ? "ring" : "other",
      adds,
      price: u16(rom, a + 14),
    };
  });
  const rows = (at: number) => Array.from({ length: 8 }, (_, t) => [...rom.subarray(at + t * 16, at + t * 16 + 16)]);
  return {
    items,
    classes,
    spells,
    moveTypes: classes.map((_, c) => rom[CLASS_DATA + c * 8]),
    landEffect: rows(LAND_EFFECT_DATA),
    moveCost: rows(MOVE_COST_DATA),
    terrainKinds: Array.from({ length: (TERRAIN_DEFS_END - TERRAIN_DEFS) / 4 }, (_, i) => rom[TERRAIN_DEFS + i * 4]),
  };
}

export interface Held {
  item: number;
  equipped: boolean;
}

export interface Member {
  /** The record's place in the game's order (0 Max). */
  id: number;
  name: string;
  classId: number;
  level: number;
  /** As the status screen shows them: the record's base figure plus what equipped items add. */
  attack: number;
  defence: number;
  agility: number;
  move: number;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  exp: number;
  items: Held[];
  /** Spell index and level (1-4). */
  spells: { spell: number; level: number }[];
}

/** Every joined member, in the game's order. Stats include equipped items when the tables are known. */
export function readMembers(ram: Uint8Array, tables: Tables | null): Member[] {
  const flags = u32(ram, FORCE_MEMBER_FLAGS);
  const out: Member[] = [];
  for (let id = 0; id < FORCE_MEMBERS; id++) {
    if (!(flags & (1 << id))) continue;
    const a = FORCE_MEMBERS_DATA + id * FORCE_ENTRY_SIZE;
    let name = "";
    for (let i = 0; i < 10 && ram[a + i] >= 0x20 && ram[a + i] < 0x7f; i++) name += String.fromCharCode(ram[a + i]);
    const items: Held[] = [];
    for (let i = 0; i < 4; i++) {
      const b = ram[a + 26 + i];
      if (b !== EMPTY) items.push({ item: b & 0x7f, equipped: (b & EQUIPPED) !== 0 });
    }
    const spells: { spell: number; level: number }[] = [];
    for (let i = 0; i < 4; i++) {
      const b = ram[a + 30 + i];
      if (b !== EMPTY) spells.push({ spell: b & 0x3f, level: (b >> 6) + 1 });
    }
    const m: Member = {
      id,
      name,
      classId: ram[a + 10],
      level: ram[a + 11],
      attack: ram[a + 12],
      defence: ram[a + 13],
      agility: ram[a + 14],
      move: ram[a + 15],
      exp: ram[a + 17],
      maxHp: u16(ram, a + 18),
      hp: u16(ram, a + 20),
      maxMp: ram[a + 22],
      mp: ram[a + 23],
      items,
      spells,
    };
    for (const h of items) if (h.equipped) for (const [stat, v] of Object.entries(tables?.items[h.item]?.adds ?? {})) m[stat as Stat] += v;
    out.push(m);
  }
  return out;
}

/** The game is past its opening: chapter 1 or later, and the leader's record written. */
export function inGame(ram: Uint8Array): boolean {
  return ram[CURRENT_CHAPTER] >= 1 && ram[CURRENT_CHAPTER] <= 8 && (ram[FORCE_MEMBER_FLAGS + 3] & 1) === 1;
}

/** What equipping `item` would change for `m`, against what m has equipped of the same kind; null when m cannot equip it. */
export function equipChange(m: Member, item: ItemDef, tables: Tables): Partial<Record<Stat, number>> | null {
  if (item.kind === "other" || !(item.classes & (1 << m.classId))) return null;
  const now = m.items.find((h) => h.equipped && tables.items[h.item]?.kind === item.kind);
  const old = now ? tables.items[now.item].adds : {};
  const change: Partial<Record<Stat, number>> = {};
  for (const stat of ["attack", "defence", "agility", "move"] as Stat[]) {
    const d = (item.adds[stat] ?? 0) - (old[stat] ?? 0);
    if (d) change[stat] = d;
  }
  return change;
}

export interface Combatant {
  /** The combatant table's slot, as the turn order names it. */
  slot: number;
  entity: number;
  enemy: boolean;
  x: number;
  y: number;
  attack: number;
  defence: number;
  agility: number;
  move: number;
  /** From the member's or the enemy's own record. */
  classId: number;
  hp: number;
  maxHp: number;
}

function record(ram: Uint8Array, entity: number) {
  const r = entity & 0x80 ? ENEMY_DATA + (entity & 0x7f) * FORCE_ENTRY_SIZE : FORCE_MEMBERS_DATA + entity * FORCE_ENTRY_SIZE;
  return { classId: ram[r + 10], maxHp: u16(ram, r + 18), hp: u16(ram, r + 20) };
}

/** Towns park the leader off the board. The march also keeps reserve units beyond its edge. */
export function readCombatants(ram: Uint8Array): Combatant[] {
  const out: Combatant[] = [];
  for (let i = 0; i < 32; i++) {
    const a = COMBATANT_DATA + i * 16;
    if (ram[a] === EMPTY || ram[a + 1] === EMPTY) continue;
    out.push({
      slot: i,
      entity: ram[a] & 0x7f,
      enemy: (ram[a] & 0x80) !== 0,
      x: ram[a + 1],
      y: ram[a + 2],
      attack: ram[a + 3],
      defence: ram[a + 4],
      agility: ram[a + 5],
      move: ram[a + 6],
      ...record(ram, ram[a]),
    });
  }
  return out;
}

// Check the chapter, region and map version before interpreting the story bits.
function nextStop(r: Uint8Array): string | null {
  if (r[CURRENT_CHAPTER] !== 1) return null;
  if (r[0x9c01] === 6 && r[0x9c03] === 255) return "Follow the journey to the Ancients' Gate.";
  if (r[0x9c01] === 1 && r[0x9c03] === 0) return "Leave the gate by the south road to Guardiana.";
  if (r[0x9c01] !== 3 || r[0x9c03] !== 255) return null;
  if (r[0x9c56] & 64) return "Leave through the south gate.";
  if (r[0x9c5b] & 8) return "Return to the king for permission to leave.";
  if (r[0x9c5b] & 4) return "Follow the road south into town to meet the Force.";
  if (r[0x9c59] & 1) return "Take the north road and speak to the king.";
  return "Visit Lowe upstairs, head down to Varios and go back up to Lowe.";
}

function battleObjective(r: Uint8Array) {
  if (r[CURRENT_CHAPTER] !== 1) return null;
  if (r[0x9c01] === 1 && r[0x9c03] === 0) return "Defeat the Rune Knight at the gate.";
  if (r[0x9c01] === 0 && r[0x9c03] === 1) return "Go north around the mountains, then west to Guardiana.";
  return null;
}

// Towns park Max's combatant off the board, even on a return after
// defeat. During a scripted march the version can still say town.
export function fieldLayout(r: Uint8Array): boolean {
  return r[COMBATANT_DATA] === 0 && r[COMBATANT_DATA + 1] !== 255 && r[COMBATANT_DATA + 2] !== 255;
}

export function areaKey(r: Uint8Array): number {
  const size = fieldLayout(r) ? u16(r, 0xbc52) * 256 + u16(r, 0xbc54) : u16(r, 0xf800);
  return u16(r, CURRENT_CHAPTER) * 65536 + size;
}

export interface Field {
  width: number;
  height: number;
  objective: string | null;
  x: number;
  y: number;
  units: Combatant[];
  /** The slots still to act this round, the one acting now first; empty until the round is known. */
  turns: number[];
  /** While the game shows a move range: the slot moving, and per square bit 0 may pass, bit 1 may stop. */
  reach: { slot: number; squares: number[] } | null;
  /** Per square, for the unit acting now: land effect in percent, or -1 where it cannot go. Null without the ROM's tables. */
  land: number[] | null;
  /** The acting unit's plain attack on the unit under the cursor, and the strike back. */
  forecast: Forecast | null;
}

export interface Forecast {
  attacker: number;
  target: number;
  /** Damage from the lowest to the highest roll, or null when the game would read a land effect we cannot know. */
  hit: [number, number] | null;
  back: [number, number] | null;
}

// $8EBC rolls the round's order into 32 pairs at $9C08 (slot, agility with a random spread; $FF
// for an empty slot) and sorts them; $81D4 takes the pair at $9C07 into $B53B and acts it,
// skipping $FF and the fallen. Before the first full round the list holds no $FF and is not shown.
const TURN_ORDER = 0x9c08,
  CURRENT_TURN = 0x9c07,
  MOVING = 0xb53b;
export function readTurns(ram: Uint8Array, units: Combatant[]): number[] {
  const at = ram[CURRENT_TURN];
  if (at >= 32 || ram[TURN_ORDER + 2 * at] !== ram[MOVING]) return [];
  const list = Array.from({ length: 32 }, (_, i) => ram[TURN_ORDER + 2 * i]);
  if (!list.includes(EMPTY)) return [];
  return list.slice(at).filter((slot) => units.some((u) => u.slot === slot));
}

/** Fields are at most 32 by 32 squares (the grids at $A4C0 and $ACC0 hold 1024 bytes). */
const grid = (ram: Uint8Array, at: number, w: number, h: number) => (w * h <= 1024 ? [...ram.subarray(at, at + w * h)] : []);

// The move prompt paints its range by setting palette line 1 on the tiles of every square with bit 0,
// at the map's expanded tile words ($5000, three tiles a square). With the mover's own square painted
// and marked as a stop, the range is on screen; enemies' ranges flash the same way.
function readReach(ram: Uint8Array, w: number, h: number): Field["reach"] {
  const slot = ram[PROMPT_SLOT];
  if (slot >= 32) return null;
  const x = ram[COMBATANT_DATA + slot * 16 + 1],
    y = ram[COMBATANT_DATA + slot * 16 + 2];
  if (x >= w || y >= h || !(ram[PASSABILITY_FLAGS + y * w + x] & 2)) return null;
  if ((u16(ram, MAP_SPRITE_POSITION + y * 3 * w * 6 + x * 6) & 0x6000) !== 0x2000) return null;
  return { slot, squares: grid(ram, PASSABILITY_FLAGS, w, h).map((b) => b & 3) };
}

function moveType(t: Tables, u: Combatant) {
  return t.moveTypes![u.classId] ?? 1;
}

function readLand(ram: Uint8Array, t: Tables, mover: Combatant | undefined, w: number, h: number): number[] {
  const mt = mover ? moveType(t, mover) : 1;
  return grid(ram, TERRAIN_DATA, w, h).map((n) => {
    const kind = t.terrainKinds![n] ?? 0;
    return t.moveCost![mt][kind] === 255 ? -1 : t.landEffect![mt][kind];
  });
}

/** Damage of a plain attack, lowest to highest roll, as the game works it out (CalculateDamage in the disassembly). */
export function attackRange(
  ram: Uint8Array,
  t: Tables,
  units: Combatant[],
  from: Combatant,
  to: Combatant,
  w: number,
  /** The Land effect Tweak is on: the target's own square counts. */
  fixed = false,
): [number, number] | null {
  // The game means to take the target's land effect but reads it for the slot numbered as the target's
  // defence (a known bug), from where that unit stands and by its move type.
  const stand = fixed ? to : units.find((u) => u.slot === to.defence);
  if (!stand) return null;
  const le = t.landEffect![moveType(t, stand)][t.terrainKinds![ram[TERRAIN_DATA + stand.y * w + stand.x]] ?? 0];
  const base = Math.trunc(((from.attack - to.defence) * (100 - le)) / 100);
  // Two rolls of 0-20 averaged, plus 80: 80% to 100%, never below 1. Criticals and resistances not counted.
  return [Math.max(1, Math.trunc((base * 80) / 100)), Math.max(1, base)];
}

function readForecast(ram: Uint8Array, t: Tables, units: Combatant[], w: number, x: number, y: number, fixed: boolean): Forecast | null {
  const from = units.find((u) => u.slot === ram[MOVING]),
    to = units.find((u) => u.x === x && u.y === y);
  if (!from || !to || from.enemy === to.enemy) return null;
  return {
    attacker: from.slot,
    target: to.slot,
    hit: attackRange(ram, t, units, from, to, w, fixed),
    back: attackRange(ram, t, units, to, from, w, fixed),
  };
}

export interface SfViews {
  town?: import("./townmap.ts").TownMap;
  goal: string | null;
  field: Field | null;
  on: boolean;
  gold: number;
  members: Member[];
  /** Names by index, or null when the ROM's tables are not there. */
  items: ItemDef[] | null;
  classes: string[] | null;
  spells: string[] | null;
  /** The game window look for the Game theme, once the watcher has read it. */
  gameStyle?: GameStyleView | null;
}

export const OFF: SfViews = { goal: null, field: null, on: false, gold: 0, members: [], items: null, classes: null, spells: null };

function battleField(ram: Uint8Array, t: Tables | null, units: Combatant[], landFixed: boolean): Field {
  const width = u16(ram, MAP_WIDTH),
    height = u16(ram, MAP_HEIGHT),
    x = ram[CURSOR_POSITION],
    y = ram[CURSOR_POSITION + 1];
  const tables = t?.moveTypes ? t : null;
  return {
    units,
    turns: readTurns(ram, units),
    width,
    height,
    objective: battleObjective(ram),
    x,
    y,
    reach: readReach(ram, width, height),
    land:
      tables &&
      readLand(
        ram,
        tables,
        units.find((u) => u.slot === ram[MOVING]),
        width,
        height,
      ),
    forecast: tables && readForecast(ram, tables, units, width, x, y, landFixed),
  };
}

export function readViews(ram: Uint8Array, tables: Tables | null, landFixed = false): SfViews {
  if (!inGame(ram)) return OFF;
  const units = readCombatants(ram);
  const members = readMembers(ram, tables);
  const field =
    units.some((u) => u.enemy) &&
    units.some((u) => !u.enemy) &&
    units.every((u) => u.y !== EMPTY && (u.enemy || members.some((m) => m.id === u.entity)))
      ? battleField(ram, tables, units, landFixed)
      : null;
  return {
    field,
    goal: field ? null : nextStop(ram),
    on: true,
    gold: u32(ram, CURRENT_GOLD),
    members,
    items: tables?.items ?? null,
    classes: tables?.classes ?? null,
    spells: tables?.spells ?? null,
  };
}
