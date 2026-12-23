// The game's own tables, read from the player's cartridge at run time: items, techniques, skills,
// combination attacks, what each level teaches, and the portraits. Pure. Nothing of them is stored
// here: names, numbers and pictures all come out of the ROM being played.
//
// The addresses are the US cartridge's (MK-1307, revision 00), found by matching the tables the
// public disassembly lays out (squidfeatures/ps4disasm, ps4.asm: InventoryData, TechniqueData,
// SkillData, ComboSetupData, the name lists after them, DialoguePortraitArtPtrs). `tablesFit` looks
// at the first records before anything is read, so another copy of the game gets none of this
// rather than something wrong.

import { u16, u32 } from "../shared/bytes.ts";
import { unpackNemesis } from "../shared/nemesis.ts";
import { letter } from "./panels.ts";

const ITEMS = 0x2a8e28;
const ITEM_BYTES = 22;
const ITEM_NAMES = 0x2aafb4;
const TECHS = 0x2a9be8;
const SKILLS = 0x2a9d28;
const TECH_NAMES = 0x2ab622;
const SKILL_NAMES = 0x2ab702;
const COMBO_NEEDS = 0x28549c;
const COMBOS = 0x285424;
const COMBO_NAMES = 0x28554c;
const LEVELS = 0x4074;
const PORTRAITS = 0x6a4b0;
/** The window palette (line 2 in play), as the cartridge keeps it; the portraits are drawn in it. */
const WINDOW_PALETTE = 0x9f2fc;

export const ITEM_COUNT = 160;
export const TECH_COUNT = 40;
export const SKILL_COUNT = 54;
export const COMBO_COUNT = 14;
/** A skill's number in a combination attack's needs has this bit; a technique's has not. */
export const IS_SKILL = 0x80;

/** True for the cartridge these addresses are of. */
export function tablesFit(rom: Uint8Array | null | undefined): rom is Uint8Array {
  return (
    !!rom &&
    rom.length === 0x300000 &&
    u32(rom, 0x650ea) === ITEM_NAMES &&
    u32(rom, 0x65140) === ITEMS &&
    u32(rom, TECHS) === 0x01031118 &&
    u32(rom, SKILLS) === 0x01851150 &&
    u32(rom, COMBO_NEEDS) === 0x028287ff &&
    u32(rom, PORTRAITS) === 0
  );
}

/** "LTHR-CROWN" as "Lthr-Crown": the game's own words, narrower and quicker to read on a panel. */
export const titled = (name: string): string =>
  name.toLowerCase().replace(/(^|[ \-.])([a-z])/g, (_, gap: string, c: string) => gap + c.toUpperCase());

/** Entry `n` (from 1) of a list of names that each end in `end`. */
function nameAt(rom: Uint8Array, at: number, n: number, end: number): string {
  for (let i = 1; i < n; i++) {
    while (rom[at] !== end) if (++at >= rom.length) return "";
    at++;
  }
  let name = "";
  for (let i = 0; i < 12 && rom[at + i] !== end; i++) name += letter(rom[at + i]!);
  return titled(name.trim());
}

const cached = new WeakMap<Uint8Array, Map<string, string>>();
function named(rom: Uint8Array, key: string, make: () => string): string {
  let names = cached.get(rom);
  if (!names) cached.set(rom, (names = new Map()));
  let name = names.get(key);
  if (name === undefined) names.set(key, (name = make()));
  return name;
}
export const itemName = (rom: Uint8Array, id: number): string => named(rom, `i${id}`, () => nameAt(rom, ITEM_NAMES, id, 0xfe));
export const techName = (rom: Uint8Array, id: number): string => named(rom, `t${id}`, () => nameAt(rom, TECH_NAMES, id, 0xfe));
export const skillName = (rom: Uint8Array, id: number): string => named(rom, `s${id}`, () => nameAt(rom, SKILL_NAMES, id, 0xfe));
export const comboName = (rom: Uint8Array, id: number): string => named(rom, `c${id}`, () => nameAt(rom, COMBO_NAMES, id, 0xff));

/** The eight bytes a technique, a skill, an item's use and a combination attack share. */
export interface Ability {
  /** What it does: 1 damage, 2 death, 18 heals, ... (the disassembly's list). */
  effect: number;
  /** A technique's cost in technique points; for a skill the attribute its strength comes from. */
  cost: number;
  /** 1 one enemy, 2 all enemies, 3 oneself, 4 one person, 5 every person, 6 and 7 the same for androids, 8 one ally, 9 every ally. */
  target: number;
  /** Bit 0: in battle, bit 1: outside it. */
  where: number;
  power: number;
  /** The attribute that resists it. */
  against: number;
  /** 1 force, 2 energy, 3 fire, ... ; 16: the weapon's own. */
  element: number;
}
function abilityAt(rom: Uint8Array, at: number): Ability {
  return {
    effect: rom[at]!,
    cost: rom[at + 1]!,
    target: rom[at + 2]! & 15,
    where: rom[at + 2]! >> 4,
    power: rom[at + 3]!,
    against: rom[at + 4]!,
    element: rom[at + 5]!,
  };
}
export const techAt = (rom: Uint8Array, id: number): Ability => abilityAt(rom, TECHS + (id - 1) * 8);
export const skillAt = (rom: Uint8Array, id: number): Ability => abilityAt(rom, SKILLS + (id - 1) * 8);
export const comboAt = (rom: Uint8Array, id: number): Ability => abilityAt(rom, COMBOS + id * 8);

export interface ItemData {
  /** One bit per member number: who can wear it. */
  wearers: number;
  /** 1 to 4 weapons (3 and 4 take both hands, 2 and 4 strike every enemy), 5 shield, 6 head, 7 body, 8 used up, 9 story, 10 outside battle. */
  kind: number;
  /** Strength, mental, agility, dexterity, attack, defence, magic defence. */
  bonuses: number[];
  element: number;
  price: number;
  use: Ability;
}
export function itemAt(rom: Uint8Array, id: number): ItemData {
  const at = ITEMS + (id - 1) * ITEM_BYTES;
  return {
    wearers: u16(rom, at + 8),
    kind: rom[at + 10]!,
    bonuses: Array.from(rom.subarray(at + 11, at + 18), (b) => (b << 24) >> 24),
    element: rom[at + 18]!,
    price: u16(rom, at + 20),
    use: abilityAt(rom, at),
  };
}

/**
 * Every way to make each combination attack: the techniques and skills it needs (skills with
 * IS_SKILL), one to a member, and whether they must strike in that order.
 */
export function comboNeeds(rom: Uint8Array): { ordered: boolean; ways: number[][] }[] {
  const out: { ordered: boolean; ways: number[][] }[] = [];
  let at = COMBO_NEEDS;
  for (let n = 0; n < COMBO_COUNT; n++) {
    const head = rom[at++]!;
    const size = head & 0x7f;
    const ways: number[][] = [];
    while (rom[at] !== 0xff && ways.length < 64) {
      ways.push(Array.from(rom.subarray(at, at + size)));
      at += size;
    }
    at++;
    out.push({ ordered: (head & 0x80) !== 0, ways });
  }
  return out;
}

/** What a member learns and when: the level tables' rows, each the level after the one before. */
export interface Lesson {
  level: number;
  /** A technique's number, or a skill's with IS_SKILL. */
  learns: number;
}
export function lessonsOf(rom: Uint8Array, member: number): Lesson[] {
  const first = u16(rom, LEVELS + member * 6);
  const rows = u32(rom, LEVELS + member * 6 + 2);
  const out: Lesson[] = [];
  for (let level = first; level < 99; level++) {
    const at = rows + (level - first) * 22;
    if (at + 22 > rom.length) break;
    if (rom[at + 12]) out.push({ level: level + 1, learns: rom[at + 12]! });
    if (rom[at + 13]) out.push({ level: level + 1, learns: rom[at + 13]! | IS_SKILL });
  }
  return out;
}

/** The dialogue portraits are 48 x 48 pixels: six by six tiles, row by row. */
export const FACE = 48;
/** Portrait n (1 to 11 are the members in order) as packed 4-bit pixels, tile by tile, or null. */
export function portraitTiles(rom: Uint8Array, n: number): Uint8Array | null {
  const tiles = unpackNemesis(rom, u32(rom, PORTRAITS + n * 4), 36);
  return tiles?.length === 36 * 32 ? tiles : null;
}
/** The portraits' sixteen colours as "#rrggbb", in the levels the picture is drawn with. */
export function portraitColours(rom: Uint8Array): string[] {
  return Array.from({ length: 16 }, (_, i) => {
    const c = u16(rom, WINDOW_PALETTE + i * 2);
    const hex = (shift: number) => (((c >> shift) & 7) * 34).toString(16).padStart(2, "0");
    return `#${hex(1)}${hex(5)}${hex(9)}`;
  });
}
