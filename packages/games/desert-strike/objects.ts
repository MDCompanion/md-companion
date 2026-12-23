// Desert Strike's objects, read from the game's own records in work RAM and the tables in the ROM
// they point at. Pure. Jungle Strike keeps the same things with other sizes and places
// (RecordLayout below; ../jungle-strike/module.ts).
//
// How this was found: by following the records' pointers into the ROM, destroying things by buttons
// and comparing every cell of plane A with the result in flight. (A public forum note
// said the level's enemies sit in one large table from $FF2718, which is where the first table
// starts.)
//
// Structures (buildings, tents, pads, the ship: everything the game stamps on plane A). 40 bytes
// each from $FF2718 up to the address held at $FF2710. +8 a long to the placement in force (ROM):
// a piece header (long) and its rectangle in cells, top first (y0, x0, y1, x1). +$10 the placement
// the level started with; its +$26 points back at the record. +$1A armour left (a signed word;
// 10,000 for what cannot be destroyed), +$20 and +$24 the middle, y then x, in world pixels (whole
// part in the high word). Destroying one puts the rubble's placement at +8 and leaves the armour
// at or under 0. A record with no type (+$C) is scenery. Bit 0 of the flags at +$18 is clear for
// one the game has taken off the map: the ship that brings the helicopter, once it has sailed
// away (while it sails the game scrolls plane A by itself, apart from the terrain's plane, and the
// record's middle is not where the picture is).
//
// The piece is in the terrain's own format (level.ts), but its tiles are loaded into video memory
// only while something near needs them: the piece header's +4 is an offset into a list of longs
// (its address is the long at $FF255C), each to a tile set's record in the ROM. Bit 1 of that
// record's first byte says the set is loaded on demand; then the long at +6 points at a word of
// work RAM that holds the set's first tile while it is loaded and 0 while it is not. Without the
// bit the set is always there and the base is $34. A cell is the byte's low six bits plus the
// piece's attribute word, the base and the header's word at +$1E (the priority bit), with bit 7
// turning it upside down and bit 6 sideways; a word-format cell is the word plus the base and +$1E.
//
// Things (enemies, pickups, people, the landing zone). 40 bytes each from the address held at
// $FF2714 upwards. +0 a long to its placement in the ROM, whose first long is the kind's record
// and whose +8 points back; +4 a long to the live object while the game is running it; +8 flags
// (bit 9: kept inside a structure until that is destroyed); +$A the number that ties it to a
// structure; +$C armour; +$E and +$12 x and y in world pixels. The kind's record holds a kind
// number at +$A, the one the game's own map list names: each campaign's list is a count and
// twelve bytes an entry (a long to the entry's page, whose first byte is the kind and whose long
// at +6 is the kind's record for the ones without a number; a long to a colour byte and the name;
// the mission number), and the four lists' addresses are longs at $3018C. A structure's first
// placement holds a kind number too (+$14): for the radar sites it is their mission's.

import { readPiece, setBase } from "./level.ts";
import { s16 as signed, u16 as word, u32 as long } from "../shared/bytes.ts";

export interface ObjectFacts {
  /** RAM: a long, the end of the structures. */
  structuresEnd: number;
  /** RAM: a long, the first of the things. */
  thingsStart: number;
  /** RAM: the first structure. */
  structures: number;
  /** RAM: a long to the list of tile sets. */
  tileSets: number;
  /** ROM: a long per campaign, the game's own map list. */
  mapLists: number;
  /** The base of a tile set that is always loaded. */
  fixedBase: number;
  /** How many campaigns the map lists cover. */
  campaigns: number;
  /** Where each field is (Desert Strike's: DESERT_RECORDS). */
  records: RecordLayout;
  /** The kind numbers of the pickups, people to rescue and landing zones (the same in every campaign's list). */
  kinds: { ammo: number[]; fuel: number[]; armour: number[]; people: number[]; landing: number[] };
  /** The pickup types (RecordLayout.pickupType) of people to rescue, where the game marks them so instead of by a kind number (Jungle Strike). */
  peopleTypes?: number[];
  /** Missions whose targets are to be protected, not destroyed: [campaign from 0, mission from 1]. Their line is never called done. */
  protect?: [number, number][];
  /** How the game reveals its missions on its own map screen (revealedMissions below); absent: all from the start. */
  reveal?: RevealFacts;
}

/**
 * What the map screen's code reads to decide which missions it shows (Desert Strike at $3EC0 and
 * $4C76, the mask made at $5102; Jungle Strike at $3990A and $3A52C, the mask made at $3A9C6).
 */
export interface RevealFacts {
  /** RAM: eight signed words, one a mission, set to minus its count of targets as the flight begins and done once 0 or more. */
  progress: number;
  /**
   * Campaigns (from 0) whose map screen names only the missions done and the first one not done
   * (the rest show as a number and "?"). Desert Strike: campaign 4 (a compare at $513C); Jungle
   * Strike: the campaigns whose level header has bit 1 of byte +$22 set (8 and 9; $3AA06).
   */
  oneByOne: number[];
}

/**
 * Where the fields of the two tables are. "ram" offsets are in the record in work RAM; "placement"
 * offsets in the ROM placement a record points at; "type" in the type record that placement names.
 */
export interface RecordLayout {
  /** Bytes a structure. */
  structure: number;
  /** RAM: the placement in force, and the one the level started with. */
  placement: number;
  first: number;
  /** Placement: the long that points back at the record. */
  back: number;
  /** RAM: armour left, a signed word. */
  armour: number;
  /** RAM: a byte whose bit 0 is clear for a structure taken off the map; null where there is none. */
  present: number | null;
  /** The middle, y then x, in world pixels: words in RAM (the high word of a long) or in the placement. */
  middle: { in: "ram" | "placement"; y: number; x: number };
  /** Placement: the long to the structure's type record (whose +$A is the armour it starts with). */
  type: number;
  /** The kind number: a word in the placement, or in the type record. */
  kind: { in: "placement" | "type"; at: number };
  /** RAM: a long that is non-zero for a structure with a type; null: one whose type starts with armour. */
  typed: number | null;
  /** Bytes a thing. */
  thing: number;
  /** Thing, RAM: flags (word), the number tying it to a structure (word; null: none), armour (signed word), the live object (long; null: none). */
  thingFlags: number;
  thingTie: number | null;
  thingArmour: number;
  thingLive: number | null;
  /** A thing's x and y in world pixels: words in RAM, or in its placement. */
  thingAt: { in: "ram" | "placement"; x: number; y: number };
  /** A thing whose game is over is left as a record of zeros (Jungle Strike) instead of ending the table; then a record that does not point back is passed over too (more things follow). */
  thingGaps: boolean;
  /** Kind record: the byte whose low four bits say what winching the thing up does (Jungle Strike: +$F, the switch at $45256). */
  pickupType?: number;
  /** Type record: a word the game adds to every tile it stamps for the structure, its palette line (Jungle Strike: +$12, loaded at $40148 for the stamper at $3FD26). Absent: none (Desert Strike's caller at $B8C0 adds nothing). */
  attribute?: number;
  /** Thing, RAM: a byte that is 2 once the winch has taken the thing (Jungle Strike: +$B). */
  thingTaken?: number;
  /** Thing flags: the game makes a live object for the thing as the camera nears it when flags & [0] equal [1] (otherwise it is kept inside a structure). */
  thingWakes: [number, number];
  /** Thing, RAM: a thing whose flags have `flag` set moves, and keeps where it is now in the words at +x and +y (Jungle Strike: bit 7, +$E and +$12, which the object maker at $41390 copies to the new object's place). */
  thingMoved?: { flag: number; x: number; y: number };
}

export const DESERT_RECORDS: RecordLayout = {
  structure: 0x28,
  placement: 8,
  first: 0x10,
  back: 0x26,
  armour: 0x1a,
  present: 0x19,
  middle: { in: "ram", y: 0x20, x: 0x24 },
  type: 0x22,
  kind: { in: "placement", at: 0x14 },
  typed: 0xc,
  thing: 0x28,
  thingFlags: 8,
  thingTie: 0xa,
  thingArmour: 0xc,
  thingLive: 4,
  thingAt: { in: "ram", x: 0xe, y: 0x12 },
  thingGaps: false,
  thingWakes: [0x200, 0],
};

export const DESERT_OBJECTS: ObjectFacts = {
  structuresEnd: 0x2710,
  thingsStart: 0x2714,
  structures: 0x2718,
  tileSets: 0x255c,
  mapLists: 0x3018c,
  fixedBase: 0x34,
  campaigns: 4,
  records: DESERT_RECORDS,
  kinds: { ammo: [0x0b], fuel: [0x0c], armour: [0x0d], people: [0x0f], landing: [0x13] },
  // The mission words are set at $9684 from the level header's +$30; the fourth campaign names its missions one by one.
  reveal: { progress: 0x10c2, oneByOne: [3] },
};

/** Armour of what the game does not let the player destroy. */
const NEVER = 10000;

export interface Structure {
  /** Offset of the record in work RAM. */
  at: number;
  /** ROM: the placement in force, and the piece it names. */
  placement: number;
  piece: number;
  /** Top-left cell of the piece. */
  cellX: number;
  cellY: number;
  /** The middle, in world pixels. */
  x: number;
  y: number;
  /** Bit 0 of the flags at +$18: the game has it on the map (the ship that brings the helicopter is taken off once it has sailed away). */
  present: boolean;
  armour: number;
  /** The kind number its first placement holds at +$14 (a mission's own number for the radar sites; 0 for most). */
  kind: number;
  /** Added to every tile entry it stamps (RecordLayout.attribute; 0 where the game adds none). */
  attribute: number;
  /** A target: it has a type and can be destroyed. */
  target: boolean;
  destroyed: boolean;
}

export interface Thing {
  at: number;
  /** ROM: the kind's record, and the kind number it holds (0: none). */
  record: number;
  kind: number;
  /** The number that ties it to a structure (0: none). */
  tie: number;
  flags: number;
  x: number;
  y: number;
  armour: number;
  /** The game is running it now (it is near the helicopter). */
  live: boolean;
  /** Work-RAM address (low 16 bits) of its live object; 0 when none. */
  object?: number;
  /** Where a moving thing is now (RecordLayout.thingMoved); absent: at x and y. */
  moved?: { x: number; y: number };
  /** What winching it up does (RecordLayout.pickupType; -1 where the layout has none). */
  pickup: number;
  /** The winch has taken it (RecordLayout.thingTaken). */
  taken: boolean;
  /** The game wakes it as the camera nears (RecordLayout.thingWakes): not kept inside a structure. */
  wakes: boolean;
}

/** The structures' records, or none when the table does not read as one (no level in play). */
export function readStructures(ram: Uint8Array, rom: Uint8Array, facts: ObjectFacts): Structure[] {
  const r = facts.records;
  const end = long(ram, facts.structuresEnd);
  const out: Structure[] = [];
  if (end >>> 16 !== 0xff) return out;
  const last = end & 0xffff;
  if (last <= facts.structures || last > 0xa000 || (last - facts.structures) % r.structure !== 0) return out;
  for (let at = facts.structures; at < last; at += r.structure) {
    const placement = long(ram, at + r.placement);
    const first = long(ram, at + r.first);
    if (placement < 0x200 || placement + 0x10 > rom.length || first < 0x200 || first + r.back + 4 > rom.length) return [];
    if (long(rom, first + r.back) !== (0xff0000 | at) >>> 0) return [];
    const piece = long(rom, placement);
    if (piece < 0x200 || piece + 0x20 > rom.length) return [];
    const armour = signed(ram, at + r.armour);
    const start = initialArmour(rom, first, r.type);
    const typed = r.typed !== null ? long(ram, at + r.typed) !== 0 : start > 0;
    const type = long(rom, first + r.type);
    const kind =
      r.kind.in === "placement"
        ? word(rom, first + r.kind.at)
        : type >= 0x200 && type + r.kind.at + 2 <= rom.length
          ? word(rom, type + r.kind.at)
          : 0;
    const middle = r.middle.in === "ram" ? ram : rom;
    const base = r.middle.in === "ram" ? at : first;
    out.push({
      at,
      placement,
      piece,
      cellY: word(rom, placement + 4),
      cellX: word(rom, placement + 6),
      y: word(middle, base + r.middle.y),
      x: word(middle, base + r.middle.x),
      present: r.present === null || (ram[at + r.present] & 1) !== 0,
      armour,
      kind,
      attribute: r.attribute !== undefined && type >= 0x200 && type + r.attribute + 2 <= rom.length ? word(rom, type + r.attribute) : 0,
      target: typed && start < NEVER,
      destroyed: typed && (placement !== first || armour <= 0),
    });
  }
  return out;
}

/** The armour a structure starts with: its type record's word at +$A (the placement's long at `at` points at the record). */
function initialArmour(rom: Uint8Array, first: number, at: number): number {
  const type = long(rom, first + at);
  return type >= 0x200 && type + 0xc <= rom.length ? word(rom, type + 0xa) : NEVER;
}

/** The things' records (none when no level is in play). A record left as zeros is passed over (thingGaps). */
export function readThings(ram: Uint8Array, rom: Uint8Array, facts: ObjectFacts): Thing[] {
  const r = facts.records;
  const start = long(ram, facts.thingsStart);
  const out: Thing[] = [];
  if (start >>> 16 !== 0xff) return out;
  for (let at = start & 0xffff; at + r.thing <= 0x10000 && at >= 0x4000; at += r.thing) {
    const placement = long(ram, at);
    if (placement === 0 && r.thingGaps) continue;
    if (placement < 0x200 || placement + 0x10 > rom.length || long(rom, placement + 8) !== (0xff0000 | at) >>> 0) {
      // Jungle Strike keeps more things past other data (ammo trucks, people in buildings): each still points back.
      if (r.thingGaps) continue;
      break;
    }
    const record = long(rom, placement);
    const where = r.thingAt.in === "ram" ? ram : rom;
    const base = r.thingAt.in === "ram" ? at : placement;
    out.push({
      at,
      record,
      kind: record >= 0x200 && record + 0xc <= rom.length ? word(rom, record + 0xa) : 0,
      tie: r.thingTie === null ? 0 : word(ram, at + r.thingTie),
      flags: word(ram, at + r.thingFlags),
      x: word(where, base + r.thingAt.x),
      y: word(where, base + r.thingAt.y),
      armour: signed(ram, at + r.thingArmour),
      live: r.thingLive !== null && long(ram, at + r.thingLive) !== 0,
      object: r.thingLive === null ? 0 : long(ram, at + r.thingLive) & 0xffff,
      pickup: r.pickupType !== undefined && record >= 0x200 && record + r.pickupType < rom.length ? rom[record + r.pickupType] & 15 : -1,
      taken: r.thingTaken !== undefined && ram[at + r.thingTaken] === 2,
      wakes: (word(ram, at + r.thingFlags) & r.thingWakes[0]) === r.thingWakes[1],
      ...(r.thingMoved && word(ram, at + r.thingFlags) & r.thingMoved.flag
        ? { moved: { x: word(ram, at + r.thingMoved.x), y: word(ram, at + r.thingMoved.y) } }
        : {}),
    });
  }
  return out;
}

export interface MapEntry {
  name: string;
  /** The kind number, and the kind's record for an entry found by that instead. */
  kind: number;
  record: number;
  /** ROM: the entry's page, which the game's Mission page shows (pause.ts readEntryPage). */
  page: number;
  /** 1 and up for a mission, 0 for the rest. */
  mission: number;
  /** The mission (1 and up) that must be done before the map screen shows where this one is; 0 for none (byte +9). */
  after: number;
}

/** The game's own map list for a campaign (0 and up): its entries in order, names as the ROM holds them. */
export function readMapList(rom: Uint8Array, facts: ObjectFacts, campaign: number): MapEntry[] {
  const out: MapEntry[] = [];
  if (campaign < 0 || campaign >= facts.campaigns || facts.mapLists + campaign * 4 + 4 > rom.length) return out;
  const list = long(rom, facts.mapLists + campaign * 4);
  if (list < 0x200 || list + 2 > rom.length) return out;
  const count = word(rom, list);
  if (count === 0 || count > 24 || list + 2 + count * 12 > rom.length) return out;
  for (let i = 0; i < count; i++) {
    const e = list + 2 + i * 12;
    const page = long(rom, e);
    const label = long(rom, e + 4);
    if (page < 0x200 || page + 10 > rom.length || label < 0x200 || label + 2 > rom.length) return [];
    let name = "";
    for (let a = label + 1; a < rom.length && rom[a] >= 0x20 && rom[a] < 0x7f && name.length < 32; a++) name += String.fromCharCode(rom[a]);
    out.push({
      name: name.replace(/^\d+\./, "").trim(),
      kind: rom[page],
      record: long(rom, page + 6),
      page,
      mission: rom[e + 8],
      after: rom[e + 9],
    });
  }
  return out;
}

/**
 * The missions (numbers from 1) the game's own map screen reveals now, or null where the game
 * reveals them all (no RevealFacts). The map screen names a mission unless its campaign names them
 * one by one (RevealFacts.oneByOne) and it is neither done nor the first not done; and it shows
 * where a named mission is only once the mission its entry names (MapEntry.after) is done, putting
 * a "?" in a corner of the map until then. A mission counts as revealed when both hold.
 */
export function revealedMissions(ram: Uint8Array, list: MapEntry[], facts: ObjectFacts, campaign: number): Set<number> | null {
  const r = facts.reveal;
  if (!r) return null;
  const done = (m: number) => m >= 1 && m <= 8 && signed(ram, r.progress + (m - 1) * 2) >= 0;
  let first = 1;
  while (first <= 8 && done(first)) first++;
  const oneByOne = r.oneByOne.includes(campaign);
  const out = new Set<number>();
  for (const e of list) {
    if (e.mission === 0) continue;
    if (oneByOne && !done(e.mission) && e.mission !== first) continue;
    if (e.after !== 0 && !done(e.after)) continue;
    out.add(e.mission);
  }
  return out;
}

/**
 * The entry of the map list a thing belongs to (its index), or -1: by its kind number, or by its
 * kind's record for an entry that is not a mission (a mission's page names a record too, but not
 * of its targets).
 */
export function entryOf(list: MapEntry[], thing: Thing): number {
  for (let i = 0; i < list.length; i++)
    if ((thing.kind !== 0 && list[i].kind === thing.kind) || (list[i].mission === 0 && list[i].record === thing.record)) return i;
  return -1;
}

/** The mission entry a structure is a target of (its index), or -1 when the records do not say. */
export function missionOf(list: MapEntry[], s: Structure): number {
  if (s.kind === 0) return -1;
  return list.findIndex((e) => e.mission > 0 && e.kind === s.kind);
}

/**
 * The first tile of a piece's set as video memory holds it now, or -1 while the set is not loaded
 * (the piece cannot be drawn then).
 */
export function tileBase(ram: Uint8Array, rom: Uint8Array, facts: ObjectFacts, piece: number): number {
  return setBase(ram, rom, facts.tileSets, facts.fixedBase, piece);
}

/**
 * Stamps a structure's piece into `cells` (one name-table entry a cell of the level, 0 for none),
 * as the game's own copy loop makes them. Empty cells of the piece leave what is there. A base with
 * $10000 added (a set placed in the wide view's own bank) gives entries with it added.
 */
export function stamp(cells: Int32Array, width: number, height: number, rom: Uint8Array, s: Structure, base: number): void {
  const p = readPiece(rom, s.piece);
  if (!p) return;
  for (let y = 0; y < p.height; y++) {
    const gy = s.cellY + y;
    if (gy < 0 || gy >= height) continue;
    for (let x = 0; x < p.width; x++) {
      const gx = s.cellX + x;
      if (gx < 0 || gx >= width) continue;
      const c = p.cell(x, y);
      if (p.bytes && c === 0) continue;
      // A word piece's cell 0 is its set's first tile, an empty one: it does not cover a neighbour.
      if (!p.bytes && c === 0 && cells[gy * width + gx] !== 0) continue;
      cells[gy * width + gx] = ((c + (base & 0xffff) + p.add + s.attribute) & 0xffff) | (base & 0x10000);
    }
  }
}
