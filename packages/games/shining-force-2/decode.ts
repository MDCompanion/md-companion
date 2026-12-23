// Turns one 64 KB copy of work RAM into a typed picture of the game. Pure: no I/O, no history.
// Everything is given by index (member 2, item 71, map 3): names of things are game content and
// are not known here, except the member's own name, which the player typed or the game showed.
//
// The spoiler rule this file enforces: the cartridge fills in every ally's record when a new game
// starts, long before that ally is met. Only records whose "joined" flag is set are read. Enemy records
// hold the whole battle from its first frame, including units the camera has not shown; each unit
// therefore says whether it is on screen now, and it is for the caller to remember which ones have been
// seen.

import { BLOCK_PIXELS, SCREEN_TOP, UNITS_PER_BLOCK, mapPlane, viewPixels } from "./map.ts";
import {
  ALLY_COUNT,
  ENEMY_BIT,
  ENTITY,
  ENTITY_COUNT,
  ENTITY_SIZE,
  FLAG,
  ITEM,
  ITEM_SLOTS,
  MAP,
  NAME_LENGTH,
  NO_BATTLE,
  OFF_MAP,
  RECORD,
  RECORD_COUNT,
  RECORD_SIZE,
  SPELL,
  SPELL_SLOTS,
} from "./memory-map.ts";

const GAME_STATE_VERSION = 1;

export interface ItemSlot {
  index: number;
  equipped: boolean;
  broken: boolean;
}

export interface SpellSlot {
  index: number;
  /** 1 to 4. */
  level: number;
}

/** The conditions a status word holds. Counters run down from 3 to 0. */
export interface Condition {
  stunned: boolean;
  poisoned: boolean;
  cursed: boolean;
  confused: boolean;
  asleep: number;
  silenced: number;
  slowed: number;
  defenceUp: number;
  attackUp: number;
  raw: number;
}

export interface Member {
  /** Ally index, 0 = the leader. */
  index: number;
  name: string;
  class: number;
  level: number;
  hp: number;
  hpMax: number;
  mp: number;
  mpMax: number;
  /** What the status screen shows (with equipment); `base` is without. */
  attack: number;
  defence: number;
  agility: number;
  move: number;
  base: { attack: number; defence: number; agility: number; move: number };
  items: ItemSlot[];
  spells: SpellSlot[];
  condition: Condition;
  experience: number;
  kills: number;
  defeats: number;
  /** In the group that fights (as opposed to waiting in reserve). */
  active: boolean;
}

export interface BattleUnit {
  /** Combatant index: allies $00-$1F, enemies $80-$9F. */
  combatant: number;
  side: "ally" | "enemy";
  /** Class index for an ally, enemy type index for an enemy. */
  kind: number;
  /** Square on the battlefield, counted from the battle area's corner. */
  x: number;
  y: number;
  hp: number;
  hpMax: number;
  mp: number;
  mpMax: number;
  level: number;
  attack: number;
  defence: number;
  agility: number;
  move: number;
  items: ItemSlot[];
  spells: SpellSlot[];
  condition: Condition;
  /** The entity that draws it on the map, or null. */
  entity: number | null;
  /** Whether its square is inside the camera's rectangle in this snapshot. */
  onScreen: boolean;
}

export interface Battle {
  index: number;
  /** The rectangle of the map the battle uses, in map squares. The game copies it to the layout's corner, so units, cursor and camera count from its corner. */
  area: { x: number; y: number; width: number; height: number };
  units: BattleUnit[];
  /** This round's order of combatants, first to act first. */
  order: number[];
  /** Whose turn it is, or null between rounds. */
  turn: { place: number; combatant: number; side: "ally" | "enemy" } | null;
  /** The battle cursor's square, counted as the units' are, or null when it is parked. */
  cursor: { x: number; y: number } | null;
}

export interface GameState {
  version: number;
  /** Members who have joined, in index order. Never anyone else. */
  party: Member[];
  money: number;
  /** Items in shared storage, by index. */
  storage: number[];
  map: number;
  /** The leader's place on the map in squares (fractions while walking) and facing 0-3 (right, up, left, down), or null when no leader is on the map. */
  position: { x: number; y: number; facing: number } | null;
  /** Top-left corner of the screen on the map, in map pixels, and which plane the map is on. */
  camera: { x: number; y: number; plane: "A" | "B" };
  battle: Battle | null;
  /** Battles marked as finished, by index. */
  battlesDone: number[];
  /** How many chests and searchable spots have been taken. */
  treasuresTaken: number;
  /** The map the party returns to after a lost battle or a retreat. */
  returnMap: number;
  text: { windowOpen: boolean; typing: boolean; portrait: number | null };
}

const u8 = (ram: Uint8Array, a: number) => ram[a & 0xffff];
const u16 = (ram: Uint8Array, a: number) => (ram[a & 0xffff] << 8) | ram[(a + 1) & 0xffff];
const u32 = (ram: Uint8Array, a: number) => ((u16(ram, a) << 16) | u16(ram, a + 2)) >>> 0;

/** True when progress flag n is set. */
export function flag(ram: Uint8Array, n: number): boolean {
  return (u8(ram, MAP.flags.addr + (n >> 3)) & (0x80 >> (n & 7))) !== 0;
}

export function condition(word: number): Condition {
  return {
    stunned: (word & 0x0001) !== 0,
    poisoned: (word & 0x0002) !== 0,
    cursed: (word & 0x0004) !== 0,
    confused: (word & 0x0038) !== 0,
    asleep: (word >> 6) & 3,
    silenced: (word >> 8) & 3,
    slowed: (word >> 10) & 3,
    defenceUp: (word >> 12) & 3,
    attackUp: (word >> 14) & 3,
    raw: word,
  };
}

function nameAt(ram: Uint8Array, a: number): string {
  let s = "";
  for (let i = 0; i < NAME_LENGTH; i++) {
    const c = u8(ram, a + i);
    if (c === 0) break;
    s += c >= 32 && c < 127 ? String.fromCharCode(c) : "?";
  }
  return s;
}

function items(ram: Uint8Array, a: number): ItemSlot[] {
  const out: ItemSlot[] = [];
  for (let i = 0; i < ITEM_SLOTS; i++) {
    const w = u16(ram, a + RECORD.items + i * 2);
    if ((w & ITEM.index) === ITEM.empty) continue;
    out.push({ index: w & ITEM.index, equipped: (w & ITEM.equipped) !== 0, broken: (w & ITEM.broken) !== 0 });
  }
  return out;
}

function spells(ram: Uint8Array, a: number): SpellSlot[] {
  const out: SpellSlot[] = [];
  for (let i = 0; i < SPELL_SLOTS; i++) {
    const b = u8(ram, a + RECORD.spells + i);
    if ((b & SPELL.index) === SPELL.empty) continue;
    out.push({ index: b & SPELL.index, level: (b >> SPELL.levelShift) + 1 });
  }
  return out;
}

/** One joined member's record. The caller has checked the "joined" flag. */
export function member(ram: Uint8Array, index: number): Member {
  const a = MAP.allies.addr + index * RECORD_SIZE;
  return {
    index,
    name: nameAt(ram, a + RECORD.name),
    class: u8(ram, a + RECORD.class),
    level: u8(ram, a + RECORD.level),
    hp: u16(ram, a + RECORD.hp),
    hpMax: u16(ram, a + RECORD.hpMax),
    mp: u8(ram, a + RECORD.mp),
    mpMax: u8(ram, a + RECORD.mpMax),
    attack: u8(ram, a + RECORD.attack),
    defence: u8(ram, a + RECORD.defence),
    agility: u8(ram, a + RECORD.agility) & 0x7f,
    move: u8(ram, a + RECORD.move),
    base: {
      attack: u8(ram, a + RECORD.attackBase),
      defence: u8(ram, a + RECORD.defenceBase),
      agility: u8(ram, a + RECORD.agilityBase) & 0x7f,
      move: u8(ram, a + RECORD.moveBase),
    },
    items: items(ram, a),
    spells: spells(ram, a),
    condition: condition(u16(ram, a + RECORD.status)),
    experience: u8(ram, a + RECORD.experience),
    kills: u16(ram, a + RECORD.kills),
    defeats: u16(ram, a + RECORD.defeats),
    active: flag(ram, FLAG.active + index),
  };
}

/** The members who have joined, and nobody else. */
export function party(ram: Uint8Array): Member[] {
  const out: Member[] = [];
  for (let i = 0; i < ALLY_COUNT; i++) if (flag(ram, FLAG.joined + i)) out.push(member(ram, i));
  return out;
}

/** An entity's map square (with fractions while it moves), or null when it is parked off the map. */
function entitySquare(ram: Uint8Array, entity: number): { x: number; y: number } | null {
  const a = entity === ENTITY_COUNT ? MAP.cursor.addr : MAP.entities.addr + entity * ENTITY_SIZE;
  const x = u16(ram, a + ENTITY.x) / UNITS_PER_BLOCK;
  const y = u16(ram, a + ENTITY.y) / UNITS_PER_BLOCK;
  if (x >= OFF_MAP || y >= OFF_MAP) return null;
  return { x, y };
}

export function camera(ram: Uint8Array): { x: number; y: number; plane: "A" | "B" } {
  const plane = mapPlane(ram);
  const view = viewPixels(ram, plane);
  return { x: view.x, y: view.y + SCREEN_TOP, plane: plane === 1 ? "A" : "B" };
}

/** Whether a map square lies inside the 256 x 224 picture whose corner is the camera. */
export function squareOnScreen(cam: { x: number; y: number }, x: number, y: number): boolean {
  const px = x * BLOCK_PIXELS;
  const py = y * BLOCK_PIXELS;
  return px + BLOCK_PIXELS > cam.x && px < cam.x + 256 && py + BLOCK_PIXELS > cam.y && py < cam.y + 224;
}

function battle(ram: Uint8Array, cam: { x: number; y: number }): Battle | null {
  const index = u8(ram, MAP.battle.addr);
  if (index === NO_BATTLE) return null;
  const area = {
    x: u8(ram, MAP.battleArea.addr),
    y: u8(ram, MAP.battleArea.addr + 1),
    width: u8(ram, MAP.battleArea.addr + 2),
    height: u8(ram, MAP.battleArea.addr + 3),
  };
  // Before a game starts the memory is blank, which reads as "battle 0": a battle has an area.
  if (area.width === 0 || area.height === 0) return null;
  const units: BattleUnit[] = [];
  const add = (side: "ally" | "enemy", n: number) => {
    const a = (side === "ally" ? MAP.allies.addr : MAP.enemies.addr) + n * RECORD_SIZE;
    const x = u8(ram, a + RECORD.x);
    const hpMax = u16(ram, a + RECORD.hpMax);
    // Off the field ($FF), or a bystander the battle only places on the map (no hit points).
    if (x === 0xff || hpMax === 0) return;
    if (side === "ally" && !flag(ram, FLAG.joined + n)) return;
    const y = u8(ram, a + RECORD.y);
    const entity = u8(ram, (side === "ally" ? MAP.allyEntity.addr : MAP.enemyEntity.addr) + n);
    units.push({
      combatant: side === "ally" ? n : ENEMY_BIT | n,
      side,
      kind: u8(ram, a + (side === "ally" ? RECORD.class : RECORD.enemyType)),
      x,
      y,
      hp: u16(ram, a + RECORD.hp),
      hpMax,
      mp: u8(ram, a + RECORD.mp),
      mpMax: u8(ram, a + RECORD.mpMax),
      level: u8(ram, a + RECORD.level),
      attack: u8(ram, a + RECORD.attack),
      defence: u8(ram, a + RECORD.defence),
      agility: u8(ram, a + RECORD.agility) & 0x7f,
      move: u8(ram, a + RECORD.move),
      items: items(ram, a),
      spells: spells(ram, a),
      condition: condition(u16(ram, a + RECORD.status)),
      entity: entity === 0xff ? null : entity,
      // Units, the cursor and the camera count in the same squares: the battle area's corner.
      onScreen: squareOnScreen(cam, x, y),
    });
  };
  for (let n = 0; n < ALLY_COUNT; n++) add("ally", n);
  for (let n = 0; n < RECORD_COUNT; n++) add("enemy", n);
  const order: number[] = [];
  for (let i = 0; i < 64; i++) {
    const c = u8(ram, MAP.turnOrder.addr + i * 2);
    if (c === 0xff) break;
    order.push(c);
  }
  // The position is kept as entry number times two.
  const place = u8(ram, MAP.turnPosition.addr) >> 1;
  const now = place < order.length ? order[place] : -1;
  const cursor = entitySquare(ram, ENTITY_COUNT);
  return {
    index,
    area,
    units,
    order,
    turn: now < 0 ? null : { place, combatant: now, side: now & ENEMY_BIT ? "enemy" : "ally" },
    cursor,
  };
}

/** Decodes a work-RAM snapshot (65,536 bytes). */
export function decodeState(ram: Uint8Array): GameState {
  if (ram.length !== 0x10000) throw new Error(`work RAM is 65,536 bytes, got ${ram.length}`);
  const cam = camera(ram);
  const storage: number[] = [];
  const stored = Math.min(64, u16(ram, MAP.storageCount.addr));
  for (let i = 0; i < stored; i++) storage.push(u8(ram, MAP.storage.addr + i) & ITEM.index);
  const battlesDone: number[] = [];
  for (let b = 0; b < 45; b++) if (flag(ram, FLAG.battleDone + b)) battlesDone.push(b);
  let treasuresTaken = 0;
  for (let n = FLAG.treasure; n < FLAG.treasureEnd; n++) if (flag(ram, n)) treasuresTaken++;
  const leader = entitySquare(ram, 0);
  const portraitShown = u16(ram, MAP.portraitWindow.addr) !== 0;
  return {
    version: GAME_STATE_VERSION,
    party: party(ram),
    money: u32(ram, MAP.money.addr),
    storage,
    map: u8(ram, MAP.map.addr),
    position: leader ? { ...leader, facing: u8(ram, MAP.entities.addr + ENTITY.facing) & 3 } : null,
    camera: cam,
    battle: battle(ram, cam),
    battlesDone,
    treasuresTaken,
    returnMap: u8(ram, MAP.returnMap.addr),
    text: {
      windowOpen: u16(ram, MAP.textWindow.addr) !== 0,
      typing: u8(ram, MAP.typing.addr) !== 0,
      portrait: portraitShown ? u16(ram, MAP.portrait.addr) : null,
    },
  };
}

/**
 * The list a shop shows while its buy list is open: shop index and item indexes. Only
 * meaningful while the scene is "shop (buy list)": the same memory holds the member list while
 * choosing who gets an item, and the last list shown while a keeper's menu is up.
 */
export function shopList(ram: Uint8Array): { shop: number; items: number[] } {
  const length = Math.min(128, u16(ram, MAP.listLength.addr));
  const list: number[] = [];
  for (let i = 0; i < length; i++) list.push(u8(ram, MAP.list.addr + i) & ITEM.index);
  return { shop: u8(ram, MAP.shop.addr), items: list };
}
