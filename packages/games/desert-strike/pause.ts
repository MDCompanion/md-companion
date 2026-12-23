// What the Strike games' own pause screen shows, read live from work RAM and the ROM tables that
// screen reads, so that the panels can show it without pausing. Pure.
//
// How this was found: by logging every read the processor makes while the pause screen opens, and
// comparing the numbers the game prints there with these. Jungle Strike has
// the same code at other places.
//
// Ammunition and armour. The helicopter's object (the long at $FF251C) holds a long to each
// weapon's record at +$3A (guns), +$3E (hydras) and +$42 (hellfires); a weapon's word at +$12 is
// the rounds left. Its word at +$32 is the armour left. As the pause screen opens the game copies
// these to $FF109E, $FF10A2, $FF10A6 and $FF10AE ($50C6 to $50FE) and prints the copies, so those
// four are stale in flight; $FF1040 is the armour a helicopter starts with, not what is left. Jungle
// Strike: the object's +$34, +$38, +$3C and +$2C ($3AAA8 on).
//
// Score. The game keeps no running score: opening the pause screen adds it up ($4AA2 to $4BE2).
// It starts from a long carried from earlier campaigns, adds a bonus for the campaign once it is
// won and for each mission whose count has reached its threshold in the level header, then for
// every structure and thing with an "ended by" code (a byte of its record, 0 while it stands)
// adds the value in its type record times a signed byte from a table (rows by code, columns by
// the type's class): plus ten for what was to be destroyed, minus ten for what was to be kept.
//
// Missions. The Status page takes each campaign's lines from a table in the ROM (a long a
// campaign at $1F34, by the word at $FF1B10): a count less one, then for each mission a byte, a
// column, a row and its name, a type byte and its states: for type 0 two words (the first while
// the mission's word at $FF10C2 is below 0, the second once it is 0 or more: ACTIVE and
// DESTROYED, LOST and FOUND, HIDING and CAPTURED...), for type 2 a count (the mission's word plus
// its total at $FF10D4). The words above the list (go back once
// the missions are done) are fixed text at $1AD2, always shown.
//
// Which things are a mission's. The Map page picks an entry's items with one test ($42E6 for
// structures, $4364 for things): a byte of the item's placement in the ROM holds the entry's
// number (Desert Strike: twice the number, at +$16, and the byte at +$17 must be above 0; Jungle
// Strike: the number itself, at +$18 for a structure and +$17 for a thing), negative for some.
// The other entries (enemy kinds, fuel, ammo) are picked by kind number, as objects.ts does.
//
// A map entry's page (the long at its +0) is what the Mission page shows: ten bytes, then lines
// of text, each a colour, a column, a row and the words, up to a byte of $80 or more. Colour 2
// lines are the target's name and "ARMOR: n"; colour 3 lines are the briefing.

import type { StrikeFacts } from "./level.ts";
import type { MapEntry, ObjectFacts, Structure, Thing } from "./objects.ts";
import { s8 as signedByte, s16 as signed, u16 as word, u32 as long } from "../shared/bytes.ts";

export interface PauseFacts {
  /** Helicopter object: offsets of the longs to the three weapons' records, and of the rounds left in a record. */
  weapons: { guns: number; hydras: number; hellfires: number; rounds: number };
  /** Helicopter object: offset of the armour left. */
  armour: number;
  /**
   * ROM: the table the pause screen colours its figures by, ten words: for guns, hydras, hellfires,
   * fuel and armour (or `lowOrder` where a game orders them differently), the amount at or under
   * which the figure is drawn in the caution colour, then the one at or under which it is drawn in
   * the warning colour. Absent where not known.
   */
  low?: number;
  lowOrder?: readonly LowFigure[];
  /** ROM: a long a campaign to the Status page's lines; RAM: the word that picks one; ROM: the fixed lines above them. */
  statusList: number;
  statusIndex: number;
  statusHeader: number;
  /** RAM: eight words, each mission's total (the progress words count up to 0 from minus this). */
  totals: number;
  /**
   * Placement bytes that tie an item to a map entry: offsets for a structure and a thing, how much
   * the tag grows from one entry to the next (`per`), and the "shown" byte (null: none). `first`: the tag decides before the kind number does
   * (Desert Strike, where a radar site's building carries its mission's kind but the game's map
   * marks the dish, a thing). Where it is false (Jungle Strike) a tag names the mission only of
   * what no other line of the key claims: a mission's buildings are found by kind there, and the
   * people inside them stay people.
   */
  tags: { structure: number; thing: number; per: number; shown: number | null; first: boolean };
  score: ScoreFacts;
}

export interface ScoreFacts {
  /** RAM: the long carried from earlier campaigns; the word that is 2 once the campaign is won; the long to the level header. */
  base: number;
  won: number;
  header: number;
  /** The bonus for the campaign: a word of the header (`word`), or a fixed number. */
  campaign: { word: number } | { fixed: number };
  /** Each mission's bonus: the same word of the header, or a long each at the header's long `longs`. */
  mission: { word: number } | { longs: number };
  /** Each mission's threshold, a word each: in the header at `at`, or at the header's long `pointer`. */
  thresholds: { at: number } | { pointer: number };
  /** ROM: the table of signed bytes, and bytes a row. */
  table: number;
  row: number;
  /** RAM: the count of structures; the structure's "ended by" byte and its mask. */
  structures: number;
  structureCode: number;
  /** RAM: the count of things; the address of the first (they go down); the "ended by" byte. */
  things: number;
  thingsTop: number;
  thingCode: number;
  mask: number;
  /** Bytes a thing; where a thing can be longer (Jungle Strike), the byte whose bit 7 says it is `thing` bytes and not `long`. */
  thing: number;
  longThing?: { flag: number; bytes: number };
}

export const DESERT_PAUSE: PauseFacts = {
  weapons: { guns: 0x3a, hydras: 0x3e, hellfires: 0x42, rounds: 0x12 },
  armour: 0x32,
  // 600 and 300 rounds, 20 and 10, 4 and 2, fuel 40 and 20, armour 200 and 100 (read at run time;
  // the long at $5236 points here). Seen on the pause screen by buttons: fuel 41 green, 40 yellow,
  // 20 orange; hellfires 5, 4, 2; armour 150 yellow.
  low: 0x892,
  statusList: 0x1f34,
  statusIndex: 0x1b10,
  statusHeader: 0x1ad2,
  totals: 0x10d4,
  tags: { structure: 0x16, thing: 0x16, per: 2, shown: 0x17, first: true },
  score: {
    base: 0x10e8,
    won: 0x10e6,
    header: 0x24ba,
    campaign: { word: 0x50 },
    mission: { word: 0x50 },
    thresholds: { at: 0x40 },
    table: 0x2c00e,
    row: 0x3d,
    structures: 0x1a34,
    structureCode: 0x1e,
    things: 0x1a36,
    thingsTop: 0xfba8,
    thingCode: 0x26,
    mask: 0xff,
    thing: 0x28,
  },
};

/** Jungle Strike: the same code at $3AA90 (the copies), $3A9C0 (states), $39E20 (tags), $3A360 (score), $3AD00 (the Status page's tables). */
export const JUNGLE_PAUSE: PauseFacts = {
  weapons: { guns: 0x34, hydras: 0x38, hellfires: 0x3c, rounds: 0x12 },
  armour: 0x2c,
  // 600 and 300 rounds, 20 and 10, 4 and 2, armour 200 and 100, fuel 40 and 20 (read at run time;
  // loaded at $3AB5E, compared against $FF10B6..$FF10CA in steps of 4, where armour precedes fuel;
  // the sixth pair, the load, is not shown on the Status page).
  low: 0x7ed1c,
  lowOrder: ["guns", "hydras", "hellfires", "armour", "fuel"],
  statusList: 0xe40bc,
  statusIndex: 0x139e,
  statusHeader: 0x7ed72,
  totals: 0x10ec,
  tags: { structure: 0x18, thing: 0x17, per: 1, shown: null, first: false },
  score: {
    base: 0x1100,
    won: 0x10fe,
    header: 0x283c,
    campaign: { fixed: 500000 },
    mission: { longs: 0x32 },
    thresholds: { pointer: 0x2e },
    table: 0xe4bc2,
    row: 0x56,
    structures: 0x12c6,
    structureCode: 0x18,
    things: 0x12c8,
    thingsTop: 0xfba6,
    thingCode: 0x0b,
    mask: 0x0f,
    thing: 0x2a,
    longThing: { flag: 9, bytes: 0x0e },
  },
};

/** The helicopter's object in work RAM, or -1 before a flight. */
export function helicopterObject(ram: Uint8Array, facts: StrikeFacts): number {
  if (!facts.helicopter) return -1;
  const object = long(ram, facts.helicopter.pointer);
  return object >>> 16 === 0xff && (object & 0xffff) + 0x60 <= ram.length ? object & 0xffff : -1;
}

/** Rounds left for the three weapons, or null before a flight. */
export function readWeapons(ram: Uint8Array, facts: StrikeFacts): { guns: number; hydras: number; hellfires: number } | null {
  const p = facts.pause;
  const object = helicopterObject(ram, facts);
  if (!p || object < 0) return null;
  const rounds = (at: number) => {
    const record = long(ram, object + at);
    return record >>> 16 === 0xff && (record & 0xffff) + p.weapons.rounds + 2 <= ram.length
      ? word(ram, (record & 0xffff) + p.weapons.rounds)
      : -1;
  };
  const out = { guns: rounds(p.weapons.guns), hydras: rounds(p.weapons.hydras), hellfires: rounds(p.weapons.hellfires) };
  return out.guns < 0 || out.hydras < 0 || out.hellfires < 0 ? null : out;
}

/** The armour left, from the helicopter's object; -1 before a flight. */
export function readArmour(ram: Uint8Array, facts: StrikeFacts): number {
  const object = helicopterObject(ram, facts);
  return facts.pause && object >= 0 ? word(ram, object + facts.pause.armour) : -1;
}

/**
 * The score the pause screen would show now, added up as the game adds it (see the notes at the
 * top), or -1 when the tables do not read (no level in play).
 */
export function readScore(ram: Uint8Array, rom: Uint8Array, facts: StrikeFacts): number {
  const p = facts.pause;
  const o = facts.objects;
  if (!p || !o || !o.reveal) return -1;
  const s = p.score;
  const header = long(ram, s.header);
  if (header < 0x200 || header + 0x66 > rom.length) return -1;
  let score = long(ram, s.base) | 0;
  if (word(ram, s.won) === 2) score += "word" in s.campaign ? word(rom, header + s.campaign.word) : s.campaign.fixed;
  const thresholds = "at" in s.thresholds ? header + s.thresholds.at : long(rom, header + s.thresholds.pointer);
  const bonuses = "longs" in s.mission ? long(rom, header + s.mission.longs) : -1;
  if (thresholds < 0x200 || thresholds + 16 > rom.length || (bonuses >= 0 && (bonuses < 0x200 || bonuses + 32 > rom.length))) return -1;
  for (let i = 0; i < 8; i++) {
    const done = ((signed(ram, o.reveal.progress + i * 2) + word(ram, p.totals + i * 2)) << 16) >> 16;
    if (done < signed(rom, thresholds + i * 2)) continue;
    score += bonuses >= 0 ? long(rom, bonuses + i * 4) | 0 : word(rom, header + (s.mission as { word: number }).word);
  }
  /** One item: its code, and the type record's class and value words. */
  const add = (code: number, type: number, classAt: number, valueAt: number) => {
    if (code === 0 || type < 0x200 || type + valueAt + 2 > rom.length) return;
    const at = s.table + (code - 1) * s.row + word(rom, type + classAt);
    if (at < rom.length) score += signedByte(rom, at) * signed(rom, type + valueAt);
  };
  const r = o.records;
  const structures = Math.min(word(ram, s.structures), 1024);
  for (let i = 0, at = o.structures; i < structures && at + r.structure <= ram.length; i++, at += r.structure) {
    const first = long(ram, at + r.first);
    if (first < 0x200 || first + r.type + 4 > rom.length) continue;
    add(signedByte(ram, at + s.structureCode) & s.mask, long(rom, first + r.type), 0xc, 0xe);
  }
  const things = Math.min(word(ram, s.things), 2048);
  for (let i = 0, at = s.thingsTop; i < things && at >= 0x1000; i++) {
    const placement = long(ram, at);
    if (placement >= 0x200 && placement + 4 <= rom.length) add(signedByte(ram, at + s.thingCode) & s.mask, long(rom, placement), 6, 8);
    at -= s.longThing && (ram[at + s.longThing.flag] & 0x80) !== 0 ? s.longThing.bytes : s.thing;
  }
  return score;
}

/** One line of the Status page: the mission's name, and its state as the game words it. */
export interface MissionState {
  /** The name as the Status page has it ("COMMAND BLDGS"), trimmed, without its colon. */
  name: string;
  /** The game's word for the state now ("ACTIVE", "DESTROYED", "LOST"...); empty for a mission the page counts instead. */
  state: string;
  /** The mission's word is 0 or more: the game's test for done. */
  done: boolean;
  /** For a counted mission ("10 JAIL BREAKS"): how many so far. -1 otherwise. */
  count: number;
  /** The mission's total (what its word started below 0 by). */
  total: number;
}

/** A zero-ended string of the ROM, and the address after it. */
function readText(rom: Uint8Array, at: number, max = 64): { text: string; next: number } {
  let s = "";
  let a = at;
  for (; a < rom.length && rom[a] !== 0 && s.length < max; a++) s += rom[a] >= 0x20 && rom[a] < 0x7f ? String.fromCharCode(rom[a]) : " ";
  return { text: s, next: a + 1 };
}

/** The Status page's missions for the campaign in play, with the state the game would print now. None when the table does not read. */
export function readMissionStates(ram: Uint8Array, rom: Uint8Array, facts: StrikeFacts): MissionState[] {
  const p = facts.pause;
  const reveal = facts.objects?.reveal;
  if (!p || !reveal) return [];
  const index = word(ram, p.statusIndex);
  if (index > 15 || p.statusList + index * 4 + 4 > rom.length) return [];
  let at = long(rom, p.statusList + index * 4);
  if (at < 0x200 || at + 2 > rom.length) return [];
  const count = word(rom, at) + 1;
  if (count < 1 || count > 8) return [];
  at += 2;
  const out: MissionState[] = [];
  for (let i = 0; i < count; i++) {
    // A byte, the column and the row, then the name.
    const name = readText(rom, at + 3);
    const type = rom[name.next];
    at = name.next + 1;
    const progress = signed(ram, reveal.progress + i * 2);
    const total = word(ram, p.totals + i * 2);
    const states: string[] = [];
    // Each state: three bytes and its words; the list ends at $FF. A counted mission has bytes only.
    for (let guard = 0; at < rom.length && rom[at] !== 0xff && guard < 8; guard++) {
      if (type !== 0) {
        at++;
        continue;
      }
      const state = readText(rom, at + 3);
      states.push(state.text.trim());
      at = state.next;
    }
    at++;
    const done = progress >= 0;
    out.push({
      name: name.text.replace(/:\s*$/, "").trim(),
      state: type === 0 ? (states[done ? 1 : 0] ?? "") : "",
      done,
      count: type === 0 ? -1 : Math.max(0, progress + total),
      total,
    });
  }
  return out;
}

/** The fixed words above the Status page's list that give the order (go back once the missions are done), or "". */
export function readOrder(rom: Uint8Array, facts: StrikeFacts): string {
  const p = facts.pause;
  if (!p) return "";
  const lines: string[] = [];
  let at = p.statusHeader;
  for (let guard = 0; at + 3 < rom.length && rom[at] < 0x80 && guard < 8; guard++) {
    const line = readText(rom, at + 3);
    lines.push(line.text.trim());
    at = line.next;
  }
  // The first two lines are the page's heading and its rule.
  return lines.filter((l) => /RETURN/.test(l) || (lines.some((x) => /RETURN/.test(x)) && /COMPLETED/.test(l))).join(" ");
}

/** What the Mission page shows for a map entry. */
export interface EntryPage {
  /** The target's name, its lines joined ("COMMAND CENTER"). */
  title: string;
  /** The number after "ARMOR:" where the page gives one; -1 otherwise. */
  armour: number;
  /** Other lines beside the picture ("POWER: 20", "PROTECTED BY RADAR"). */
  notes: string[];
  /** The briefing, its lines joined, as the ROM holds it. */
  brief: string;
}

/** The Mission page of a map entry (MapEntry.page), or null when it does not read. */
export function readEntryPage(rom: Uint8Array, page: number): EntryPage | null {
  if (page < 0x200 || page + 12 > rom.length) return null;
  const top: string[] = [];
  const brief: string[] = [];
  let at = page + 10;
  for (let guard = 0; at + 3 < rom.length && rom[at] < 0x80 && guard < 40; guard++) {
    const colour = rom[at];
    const line = readText(rom, at + 3, 48);
    if (line.text.trim()) (colour === 3 ? brief : top).push(line.text.trim());
    at = line.next;
  }
  if (!top.length && !brief.length) return null;
  let armour = -1;
  const notes: string[] = [];
  const title: string[] = [];
  let seen = false;
  for (const line of top) {
    const m = /^ARMOU?R:\s*(\d+)/i.exec(line);
    if (m) {
      armour = Number(m[1]);
      seen = true;
    } else if (seen || /^[A-Z]+:\s/.test(line)) {
      seen = true;
      notes.push(line);
    } else title.push(line);
  }
  return { title: title.join(" "), armour, notes, brief: brief.join(" ").replace(/\s+/g, " ") };
}

/**
 * The map entry (its index in the list) a placement's tag byte names, or -1 for none: the test
 * the game's Map page makes for a mission's items.
 */
export function taggedEntry(rom: Uint8Array, facts: PauseFacts, placement: number, structure: boolean, entries: number): number {
  const at = placement + (structure ? facts.tags.structure : facts.tags.thing);
  if (placement < 0x200 || at + 2 > rom.length) return -1;
  const tag = Math.abs(signedByte(rom, at));
  if (tag === 0 || tag % facts.tags.per !== 0) return -1;
  if (facts.tags.shown !== null && signedByte(rom, placement + facts.tags.shown) <= 0) return -1;
  const entry = tag / facts.tags.per - 1;
  return entry < entries ? entry : -1;
}

/** The mission entry (its index) a structure is tagged for, or -1. */
export function structureEntry(
  ram: Uint8Array,
  rom: Uint8Array,
  objects: ObjectFacts,
  facts: PauseFacts,
  list: MapEntry[],
  s: Structure,
): number {
  const entry = taggedEntry(rom, facts, long(ram, s.at + objects.records.first), true, list.length);
  return entry >= 0 && list[entry].mission > 0 ? entry : -1;
}

/** The mission entry (its index) a thing is tagged for, or -1. */
export function thingEntry(ram: Uint8Array, rom: Uint8Array, facts: PauseFacts, list: MapEntry[], t: Thing): number {
  const entry = taggedEntry(rom, facts, long(ram, t.at), false, list.length);
  return entry >= 0 && list[entry].mission > 0 ? entry : -1;
}

/** The figures the pause screen colours by how much is left, in the order of the game's table (PauseFacts.low). */
export const LOW_FIGURES = ["guns", "hydras", "hellfires", "fuel", "armour"] as const;
export type LowFigure = (typeof LOW_FIGURES)[number];

/**
 * How the game's pause screen would colour each figure now: 1 for its caution colour, 2 for its
 * warning colour; a figure in its usual colour is left out. Empty where the table is not known.
 */
export function lowLevels(
  rom: Uint8Array,
  facts: StrikeFacts,
  amounts: Partial<Record<LowFigure, number>>,
): Partial<Record<LowFigure, 1 | 2>> {
  const at = facts.pause?.low;
  const out: Partial<Record<LowFigure, 1 | 2>> = {};
  if (at === undefined || at + 20 > rom.length) return out;
  (facts.pause?.lowOrder ?? LOW_FIGURES).forEach((name, i) => {
    const amount = amounts[name];
    if (amount === undefined) return;
    if (amount <= word(rom, at + i * 4 + 2)) out[name] = 2;
    else if (amount <= word(rom, at + i * 4)) out[name] = 1;
  });
  return out;
}
