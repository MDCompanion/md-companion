// What the cartridge says about items, spells, classes, battles and places, for the panels: read
// from the player's own ROM at run time, with plain names of our own for places and battles. Pure.
//
// Where things are and what each byte means: the public disassembly SF2DISASM (its tables of item,
// spell, class, battle and map data), each read in this ROM and checked against the running game.
//
//   items     $16EA6, 128 of 16 bytes: long of classes that may equip it, longest and shortest
//             reach, (byte), price word, type, use-spell, three (effect, value) pairs at the end
//   spells    $176A6, 89 of 8 bytes: number and level, magic cost, animation, properties, longest
//             and shortest reach, radius, power
//   elements  $C24E, 44 bytes: how far a target's resistance word is turned for this spell
//   battles   $7A36, 45 of 7 bytes: map, x, y, width, height, and the square that starts it
//   leaders   $47C8E, 45 bytes: $FF when the battle is won by defeating enemy number 0
//   chests    $94B8A, a long per map to its header; the header's long at +34 lists its chests

import { u16, u32 } from "../shared/bytes.ts";
import { BATTLE_COUNT, ENEMY_BIT, MAP_COUNT } from "./memory-map.ts";

const ITEMS = 0x16ea6;
const ITEM_BYTES = 16;
const SPELLS = 0x176a6;
const SPELL_ENTRIES = 89;
const ELEMENTS = 0xc24e;
const CRITICALS = 0xacca;
const BATTLE_AREAS = 0x7a36;
const LEADERS = 0x47c8e;
const MAP_DATA = 0x94b8a;
const GOLD = 0x239ae;

/** True when the tables are where this file expects them (the US version). */
export const tablesFit = (rom: Uint8Array): boolean =>
  rom.length >= 0x100000 && rom[SPELLS] === 0 && rom[SPELLS + (SPELL_ENTRIES - 1) * 8] < 0xff && u32(rom, MAP_DATA) > MAP_DATA;

export interface ItemInfo {
  kind: "weapon" | "ring" | "item";
  price: number;
  /** What it adds while equipped. */
  attack: number;
  defence: number;
  agility: number;
  move: number;
  /** Other things it does while equipped, in words. */
  also: string[];
  /** Nearest and farthest square a weapon reaches. */
  reach: [number, number];
  /** The spell it casts when used, or null. */
  use: { spell: number; level: number } | null;
  /** Bit n set: class n may equip it. */
  classes: number;
  cursed: boolean;
  /** Shops do not buy it back, or it cannot be dropped. */
  keep: boolean;
}

const SETTING = ["Critical hits", "Double attacks", "Counters"];

export function itemInfo(rom: Uint8Array, n: number): ItemInfo | null {
  if (!tablesFit(rom) || !Number.isInteger(n) || n < 0 || n > 126) return null;
  const a = ITEMS + n * ITEM_BYTES;
  const type = rom[a + 8];
  const add = [0, 0, 0, 0];
  const also: string[] = [];
  for (let i = 0; i < 3; i++) {
    const effect = rom[a + 10 + i * 2],
      value = rom[a + 11 + i * 2];
    if (effect >= 6 && effect <= 9) add[effect - 6] += value;
    else if (effect >= 10 && effect <= 13) add[effect - 10] -= value;
    else if (effect >= 2 && effect <= 4) also.push(`${SETTING[effect - 2]} more often`);
    else if (effect >= 14 && effect <= 16) also.push(`${SETTING[effect - 14]} changed`);
  }
  const spell = rom[a + 9];
  return {
    kind: type & 2 ? "weapon" : type & 4 ? "ring" : "item",
    price: u16(rom, a + 6),
    attack: add[0],
    defence: add[1],
    agility: add[2],
    move: add[3],
    also,
    reach: [rom[a + 5], rom[a + 4]],
    use: (spell & 63) === 63 ? null : { spell: spell & 63, level: (spell >> 6) + 1 },
    classes: u32(rom, a),
    cursed: (type & 0x40) !== 0,
    keep: (type & 0x10) !== 0,
  };
}

export interface SpellInfo {
  cost: number;
  kind: "attack" | "heal" | "support" | "other";
  /** Cast on the caster's own side. */
  friends: boolean;
  reach: [number, number];
  /** Squares around the target it also covers. */
  radius: number;
  /** 255 heals everything. */
  power: number;
}

export function spellInfo(rom: Uint8Array, n: number, level: number): SpellInfo | null {
  if (!tablesFit(rom)) return null;
  const id = (n & 63) | ((level - 1) << 6);
  for (let i = 0; i < SPELL_ENTRIES; i++) {
    const a = SPELLS + i * 8;
    if (rom[a] !== id) continue;
    const p = rom[a + 3];
    return {
      cost: rom[a + 1],
      kind: (["attack", "heal", "support", "other"] as const)[p & 3],
      friends: (p & 0x40) !== 0,
      reach: [rom[a + 5], rom[a + 4]],
      radius: rom[a + 6],
      power: rom[a + 7],
    };
  }
  return null;
}

/** How a combatant takes a spell's element: 0 as it is, 1 a quarter less, 2 half, 3 a quarter more. */
export function resistance(rom: Uint8Array, word: number, spell: number): number {
  const turn = rom[ELEMENTS + (spell & 63)] & 15;
  const w = word & 0xffff;
  return ((w >> turn) | (w << (16 - turn))) & 3;
}

/** A critical setting (the low four bits of the prowess byte): one chance in `one`, and the damage it adds in percent. */
export function critical(rom: Uint8Array, setting: number): { one: number; more: number } | null {
  const a = CRITICALS + (setting & 15) * 2;
  // Settings from 9 on bring a condition instead (poison, sleep ...).
  return (setting & 15) < 8 ? { one: rom[a], more: Math.round(100 / 2 ** rom[a + 1]) } : null;
}

/** The part of its map battle n is fought on. The game copies that part to the corner, so everything in a battle counts from it. */
export function battleArea(rom: Uint8Array, n: number): { map: number; x: number; y: number; width: number; height: number } | null {
  if (!tablesFit(rom) || !Number.isInteger(n) || n < 0 || n >= BATTLE_COUNT) return null;
  const [map, x, y, width, height] = rom.subarray(BATTLE_AREAS + n * 7, BATTLE_AREAS + n * 7 + 5);
  return { map, x, y, width, height };
}

/** The enemy whose fall wins battle n, or null when every enemy must fall. */
export const battleLeader = (rom: Uint8Array, n: number): number | null =>
  tablesFit(rom) && n >= 0 && n < BATTLE_COUNT && rom[LEADERS + n] === 0xff ? ENEMY_BIT : null;

export interface Chest {
  x: number;
  y: number;
  /** Set once taken. */
  flag: number;
  /** Its item, or null for gold (`gold` coins). */
  item: number | null;
  gold: number;
}

/** The chests of a map. */
export function chests(rom: Uint8Array, map: number): Chest[] {
  if (!tablesFit(rom) || !Number.isInteger(map) || map < 0 || map >= MAP_COUNT) return [];
  const header = u32(rom, MAP_DATA + map * 4);
  if (header + 40 > rom.length) return [];
  const out: Chest[] = [];
  let a = u32(rom, header + 34);
  for (let i = 0; i < 32 && a + 4 <= rom.length && u16(rom, a) !== 0xffff; i++, a += 4) {
    const item = rom[a + 3];
    if (item === 127) continue; // an empty one
    out.push({
      x: rom[a],
      y: rom[a + 1],
      flag: 128 + (rom[a + 2] & 127),
      item: item < 127 ? item : null,
      gold: item >= 128 ? u16(rom, GOLD + (item - 128) * 2) : 0,
    });
  }
  return out;
}

/** Classes in full, by number (the game's menus show four letters). */
export const CLASS_NAMES: readonly string[] = [
  "Swordsman",
  "Knight",
  "Warrior",
  "Mage",
  "Priest",
  "Archer",
  "Birdman",
  "Wolfman",
  "Ranger",
  "Phoenik",
  "Thief",
  "Tortoise",
  "Hero",
  "Paladin",
  "Pegasus Knight",
  "Gladiator",
  "Baron",
  "Wizard",
  "Sorcerer",
  "Vicar",
  "Master Monk",
  "Sniper",
  "Brass Gunner",
  "Bird Battler",
  "Wolf Baron",
  "Bow Knight",
  "Phoenix",
  "Ninja",
  "Monster",
  "Robot",
  "Golem",
  "Red Baron",
];
/** Classes from this number on are promoted ones; the rest may be promoted from level 20. */
export const FIRST_PROMOTED = 12;
export const PROMOTION_LEVEL = 20;

/** Battles by number. */
export const BATTLE_NAMES: readonly string[] = [
  "All the bosses",
  "Inside the Ancient Tower",
  "Road to Yeel",
  "Road to Hawel's house",
  "Galam ambush",
  "Galam Castle",
  "Road to Granseal",
  "Dark Smokes",
  "North Cliff",
  "Road to Ribble",
  "Road east",
  "Cave of Darkness",
  "Mt. Volcano",
  "Polca",
  "Southeast desert",
  "Shrine south of Ribble",
  "Kraken",
  "Road to Taros's shrine",
  "Taros",
  "Outside the Elven Village",
  "Harpies' Pond",
  "Devil's Tail",
  "Chessboard",
  "Willard",
  "Road to North Parmecia",
  "North cave",
  "Outside Ketto",
  "Road to Tristan",
  "Pangoat Valley bridge",
  "Outside Mitula's Shrine",
  "Zalbard",
  "Pacalon",
  "Road to Moun",
  "Inside Moun",
  "Cameela",
  "Road to Roft",
  "Prism Flowers",
  "Red Baron",
  "Geshp",
  "Road to the Ancient Shrine",
  "Odd Eye",
  "Outside the Ancient Tower",
  "Galam",
  "Zeon",
  "Fairy Woods",
];

/** Places by map number. */
export const PLACE_NAMES: readonly string[] = [
  "Mitula Shrine, outside",
  "Mitula Shrine",
  "Pacalon",
  "Granseal",
  "Granseal (earthquake)",
  "Yeel",
  "New Granseal",
  "New Granseal Castle",
  "Ribble",
  "Hassan",
  "Bedoe",
  "Volcanon Shrine",
  "Taros Shrine",
  "Polca",
  "Damaged ship",
  "Tristan",
  "Galam Castle",
  "Galam, indoors",
  "Galam drawbridge",
  "Granseal Castle, 2nd floor",
  "Granseal Castle, 1st floor",
  "Granseal Castle, 3rd floor",
  "Desktop Kingdom",
  "Elven Village",
  "Elven Village battlefield",
  "Ketto",
  "Floor World",
  "Willard's burrow",
  "Devil's Head labyrinth",
  "Dwarven Village",
  "Dwarven Village, indoors",
  "Moun",
  "Fairy Cave",
  "Creed's Mansion",
  "Evil Spirit Shrine",
  "Tristan caves",
  "Pacalon Castle",
  "Nazca Ship",
  "Roft",
  "Moun, underground",
  "Ancient Tower, outside",
  "Devil's Head",
  "Force Sword Shrine",
  "Hawel's house",
  "Granseal docks",
  "Dojo",
  "Headquarters",
  "Pangoat Valley bridge",
  "Dark caves",
  "Kraken battlefield",
  "Achilles shrines",
  "Harpies' Pond",
  "Mt. Volcano",
  "Prism Flowers battlefield",
  "Odd Eye battlefield",
  "Nazca battlefield",
  "Ancient Tower, climb",
  "Ancient Tower, entrance",
  "Ancient Tower, below",
  "Zeon battlefield",
  "Ancient Tower, stairway",
  "Ribble Shrine",
  "East Shrine",
  "Magic tunnel hub",
  "Magic tunnel",
  "Granseal Castle",
  "Granseal Kingdom",
  "Devil's Tail",
  "Southwest Parmecia",
  "South Parmecia",
  "Southeast Parmecia",
  "Pacalon (drought)",
  "Bedoe Kingdom",
  "New Granseal Kingdom",
  "North Parmecia",
  "Nazca region",
  "Roft region",
  "Galam Kingdom",
  "Pacalon Kingdom",
];

export const placeName = (map: number): string => PLACE_NAMES[map] ?? `Map ${map}`;
export const battleName = (battle: number): string => BATTLE_NAMES[battle] ?? `Battle ${battle}`;

/** "HUGE RAT" as "Huge Rat": the game's capitals, easier to read at a glance. Anything with a small letter stays as it is. */
export const titled = (s: string): string =>
  /[a-z]/.test(s) ? s : s.toLowerCase().replace(/(^|[\s.(-])([a-z])/g, (_, before: string, c: string) => before + c.toUpperCase());
