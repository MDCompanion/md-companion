// RAM field addresses for REV01 (SHA-1 41722D8C...).
// Addresses are 68K bus addresses; all multi-byte values are big-endian.
//
// Revision 00's map is made from this one with the moves in ../../addresses.ts (`mapFor`,
// `mapOf`): the same fields, stack signatures and callers at that revision's addresses.

import { busAddress, headerRevision, romAddress } from "../../addresses.ts";

export type Confidence = "candidate" | "probable" | "confirmed";

export interface FieldDef {
  addr: number;
  /** u8/u16/u32 = unsigned big-endian; bcd8 = one packed-decimal byte; ascii = fixed-length space-padded text. */
  type: "u8" | "u16" | "u32" | "bcd8" | "ascii";
  /** Byte length for ascii; element count for arrays of numbers (default 1). */
  length?: number;
  confidence: Confidence;
}

export const CREW_SLOTS = 5;
/** Enemy ships in a fight: up to 8 records of 34 bytes (`alienShips`). */
export const ALIEN_SHIPS = 8;
export const ALIEN_SHIP_STRIDE = 0x22;
export const SKILLS = ["science", "navigation", "engineering", "communications", "medicine"] as const;
export const STATIONS = ["scienceOfficer", "navigator", "engineer", "communications", "doctor"] as const;
export const NAME_LENGTH = 8;

export const REV01 = {
  // --- location ---
  // 0 title, 1 starport, 2 star system, 3 hyperspace, 4 planet surface: the LOW BYTE ($FFC4A1) only. The
  // game's own save keeps only that byte, and its title menu sets the high byte to $FF when it lists
  // saved games, so a game loaded from a slot runs with $FF02 here (read as a word it is
  // "unknown").
  locationClass: { addr: 0xffc4a0, type: "u16", confidence: "probable" },
  stackBase: { addr: 0xfffff4, type: "u32", confidence: "probable" }, // first return address on the 68K stack
  // In hyperspace flight these equal the HUD coordinate box (4 samples + writer at $012FA4).
  // Inside a star system they hold a small-scale position instead, and during an encounter X is reused.
  coordX: { addr: 0xffa7d4, type: "u16", confidence: "probable" },
  coordY: { addr: 0xffa7d6, type: "u16", confidence: "probable" },
  systemX: { addr: 0xffad10, type: "u16", confidence: "probable" }, // hyperspace coordinates of the current/last star system
  systemY: { addr: 0xffad12, type: "u16", confidence: "probable" },
  inSystemX: { addr: 0xff8aa6, type: "u16", confidence: "probable" }, // ship position inside a star system (fine units)
  inSystemY: { addr: 0xff8aa8, type: "u16", confidence: "probable" },

  landingX: { addr: 0xff939a, type: "u16", confidence: "probable" }, // landing-site cursor, map cells (0-127)
  landingY: { addr: 0xff939c, type: "u16", confidence: "probable" }, // (0-63); 2.8125 degrees per cell
  heading: { addr: 0xff85c6, type: "u16", confidence: "confirmed" }, // 0-127; 40 = +x, 72 = +y (down), 104 = -x, 8 = -y
  // Objects in the current star system: record 0 is the star, the rest are planets.
  // 38-byte records; +0 x, +2 y in coarse units. Fine position = (x*32 - 118, (150 - y)*32 - 80).
  systemObjects: { addr: 0xffa7e4, type: "u16", confidence: "probable" },
  systemObjectCount: { addr: 0xffaae6, type: "u16", confidence: "probable" },
  inOrbit: { addr: 0xffadd2, type: "u8", confidence: "probable" }, // 1 while the ship is held in orbit, else 0

  // --- time ---
  dateHourBcd: { addr: 0xff943c, type: "bcd8", confidence: "confirmed" },
  dateDayBcd: { addr: 0xff943d, type: "bcd8", confidence: "confirmed" },
  dateMonthBcd: { addr: 0xff943e, type: "bcd8", confidence: "confirmed" },
  dateYearBcd: { addr: 0xff943f, type: "bcd8", confidence: "confirmed" }, // last two digits; century is 46
  hoursElapsed: { addr: 0xffc542, type: "u16", confidence: "confirmed" }, // derived by the game from the BCD fields

  // --- money and ship ---
  balance: { addr: 0xff9978, type: "u32", confidence: "confirmed" },
  fuelTenths: { addr: 0xff9572, type: "u16", confidence: "confirmed" },
  engineClass: { addr: 0xff9998, type: "u8", confidence: "probable" },
  shieldClass: { addr: 0xff9999, type: "u8", confidence: "confirmed" },
  armorClass: { addr: 0xff999a, type: "u8", confidence: "confirmed" },
  weaponId: { addr: 0xff999b, type: "u8", confidence: "probable" },
  cargoPods: { addr: 0xff999c, type: "u16", confidence: "confirmed" },
  massTons: { addr: 0xff999e, type: "u16", confidence: "confirmed" },
  acceleration: { addr: 0xff99a0, type: "u16", confidence: "confirmed" },
  armorPoints: { addr: 0xff936a, type: "u16", confidence: "confirmed" },
  shieldPoints: { addr: 0xff936e, type: "u16", confidence: "confirmed" },
  // --- a fight; all watched in fights, revision 01 ---
  shipDamage: { addr: 0xff936c, type: "u16", confidence: "confirmed" },
  systemEfficiency: { addr: 0xffba4d, type: "u8", length: 6, confidence: "confirmed" },
  shieldsRaised: { addr: 0xffb486, type: "u16", confidence: "confirmed" },
  inEncounter: { addr: 0xffad5c, type: "u16", confidence: "confirmed" },
  alienRace: { addr: 0xff9ca4, type: "u16", confidence: "probable" },
  alienKnown: { addr: 0xffae7e, type: "u16", confidence: "probable" }, // 1 once the ships are identified: before that the game draws a stand-in ($00FE56)
  alienShieldsRaised: { addr: 0xff9cd4, type: "u16", confidence: "confirmed" },
  alienWeaponsArmed: { addr: 0xff9cde, type: "u16", confidence: "confirmed" },
  alienShips: { addr: 0xffb48c, type: "u8", length: ALIEN_SHIPS * ALIEN_SHIP_STRIDE, confidence: "confirmed" },
  shipName: { addr: 0xff9a1f, type: "ascii", length: NAME_LENGTH, confidence: "confirmed" },
  captainName: { addr: 0xffc498, type: "ascii", length: NAME_LENGTH, confidence: "probable" },

  // --- crew: 5 slots, stored as parallel arrays ---
  crewCount: { addr: 0xff99cb, type: "u8", confidence: "confirmed" },
  crewSkills: { addr: 0xff99cc, type: "u8", length: CREW_SLOTS * SKILLS.length, confidence: "confirmed" }, // [slot][skill]
  crewVitality: { addr: 0xff99e5, type: "u8", length: CREW_SLOTS, confidence: "confirmed" },
  crewRace: { addr: 0xff99ea, type: "u8", length: CREW_SLOTS, confidence: "confirmed" },
  crewNames: { addr: 0xff99ef, type: "ascii", length: CREW_SLOTS * NAME_LENGTH, confidence: "confirmed" },
  stationAssignments: { addr: 0xff9992, type: "u8", length: STATIONS.length, confidence: "confirmed" }, // 1-based crew slot, 0 = empty

  // --- text ---
  pagedTextPointer: { addr: 0xff95b4, type: "u32", confidence: "probable" }, // ROM address of the paged text being shown, 0 if none
  fontAttr: { addr: 0xff89ee, type: "u16", confidence: "confirmed" }, // the three words the print routine adds to a glyph
  fontBase: { addr: 0xff89f0, type: "u16", confidence: "confirmed" },
  fontExtra: { addr: 0xff89f2, type: "u16", confidence: "confirmed" },
  lineBuffer: { addr: 0xff899e, type: "ascii", length: 48, confidence: "probable" }, // current wrapped line, $FF-terminated

  // --- story state ---
  // Valid only in a game (location class 1-4), and the places table only while it agrees with its mirror.
  specialItems: { addr: 0xffae66, type: "u16", length: 17, confidence: "confirmed" }, // 0-4 per item (ITEM_STATE)
  places: { addr: 0xff47cc, type: "u16", length: 811, confidence: "confirmed" }, // one word per planet: marks a (bit 15), b (bit 14)
  placesMirror: { addr: 0xfff000, type: "u16", length: 811, confidence: "probable" }, // the game's own copy; it repairs bits 14-15 from it
  storyFlag1: { addr: 0xffce2a, type: "u8", confidence: "probable" }, // "f1": set at $0222C8, tested at $01FB04
  storyFlag2: { addr: 0xffce2b, type: "u8", confidence: "probable" }, // "f2": set at $00ACB6, tested at $00ACB0
  storyFlag3: { addr: 0xffcd2a, type: "u8", confidence: "probable" }, // "f3": set at $038550, tested at $0130A8
  placeLanded: { addr: 0xffba46, type: "u16", confidence: "confirmed" }, // place number of the planet landed on; stale outside a landing
  cargoHold: { addr: 0xff9548, type: "u16", length: 22, confidence: "confirmed" }, // tenths of a cubic metre per element; element 21 is the fuel
  cargoVehicle: { addr: 0xff951a, type: "u16", length: 22, confidence: "probable" }, // the same elements in the terrain vehicle (not saved)
  vehicleFuel: { addr: 0xff9368, type: "u16", confidence: "confirmed" }, // BCD, $1100 full to $0100 empty; the gauge shows (value - 100) / 10 %
  vehicleCargo: { addr: 0xff9546, type: "u16", confidence: "confirmed" }, // tenths of a cubic metre in the terrain vehicle
  vehicleRoom: { addr: 0xffb7cc, type: "u16", confidence: "confirmed" }, // and how much it takes
  holdUsed: { addr: 0xffb7c6, type: "u16", confidence: "confirmed" }, // tenths of a cubic metre in the ship's hold; each pod takes 500
  ownShipX: { addr: 0xff85b8, type: "u16", confidence: "confirmed" }, // our ship in a fight, 64ths of a pixel, as the enemies' +0 and +2
  ownShipY: { addr: 0xff85ba, type: "u16", confidence: "confirmed" },
  planetElements: { addr: 0xff9580, type: "u8", length: 4, confidence: "confirmed" }, // the worked-out planet's four elements (ELEMENT_NAMES order)
  planetRecord: { addr: 0xffbc70, type: "u32", confidence: "confirmed" }, // the system-object record of the planet last worked out
  starNumber: { addr: 0xffaae4, type: "u16", confidence: "confirmed" }, // the star of the system the ship is in
  digTens: { addr: 0xffbaf6, type: "u16", confidence: "confirmed" }, // tens of digs this landing; taken off the planet's mineral number on leaving
} as const satisfies Record<string, FieldDef>;

export const ITEM_COUNT = 17;
export const PLACE_COUNT = 811;
export const CARGO_ELEMENTS = 22;
/** The cargo element that is the ship's fuel (`$FF9572` in the hold). */
export const FUEL_ELEMENT = 21;
/** An item word's states: 0 not found, 1 aboard, 2 gone, 3 in the vehicle, 4 in the starport's shop. */
export const ITEM_STATE = { notFound: 0, aboard: 1, gone: 2, inVehicle: 3, inShop: 4 } as const;
/** Items that start a new game in the shop (state 4, `$00AC0E`, `$00AC14`); all others start at 0. */
export const ITEMS_STARTING_IN_SHOP: readonly number[] = [11, 13];
export const itemStart = (n: number) => (ITEMS_STARTING_IN_SHOP.includes(n) ? 4 : 0);
/**
 * "Has been held" for item n in state v: 1, 2 or 3 (1 and 3 swap on every trip in the vehicle and
 * count alike), or 4 for an item that did not start in the shop.
 */
export const itemHeld = (n: number, v: number) => v === 1 || v === 2 || v === 3 || (v === 4 && itemStart(n) !== 4);
/** The two marks of a place word, by neutral name: "a" bit 15 (set by the log command, `$01BADA`), "b" bit 14 (set at `$01C50E`). */
export const PLACE_MARKS = { a: 0x8000, b: 0x4000 } as const;
export type PlaceMark = keyof typeof PLACE_MARKS;
/** The three single flags, by neutral name. */
export type StoryFlag = "f1" | "f2" | "f3";
export const STORY_FLAGS: readonly StoryFlag[] = ["f1", "f2", "f3"];

export const SYSTEM_OBJECT_STRIDE = 38;
/** In a system object's record: the planet's orbit, 1 nearest the star (0 the star). */
export const SYSTEM_OBJECT_ORBIT = 0x24;
/** Revision 01's ROM table of one byte per star × 8 + orbit - 1; a place number counts the non-zero ones before it (ROM `$1990A`). */
export const PLACE_KINDS = 0x074da4;
/** A place word's bits 0-6: the planet's mineral number. */
export const PLACE_MINERALS = 0x7f;
export const SYSTEM_OBJECT_MAX = 12;

export type FieldName = keyof typeof REV01;

/** Race ids as stored in crewRace. Order observed in the crew-creation menu. */
export const RACE_NAMES = ["Human", "Velox", "Thrynn", "Elowan", "Android"] as const;

/** A chain entry is one return address, or an inclusive [low, high] range of them. */
export type ChainEntry = number | readonly [number, number];
export interface StackSignature {
  chain: ChainEntry[];
  screen: string;
}

/**
 * Screen identification from the 68K call stack. The first return address on the stack
 * tells which top-level loop is running; the following ones narrow it down.
 * Observed on REV01 only; code addresses differ on REV00.
 */
export const STACK_SIGNATURES: ReadonlyArray<StackSignature> = [
  { chain: [0x006e20], screen: "title" },
  { chain: [0x006e44, 0x013130], screen: "starport.corridor" },
  // Operations runs in its own stretch of code; any return address inside it counts
  // (observed: $013DDA logo, $013E12 message list, $013E58 notice open).
  { chain: [0x006e44, 0x013154, [0x013d62, 0x013ea0]], screen: "starport.operations" },
  { chain: [0x006e44, 0x013154, 0x016efe], screen: "starport.dockingBay" },
  { chain: [0x006e44, 0x013154], screen: "starport.room" },
  { chain: [0x006e44], screen: "starport" },
  // A crew member's command is running. The fifth entry says whose menu it came from.
  { chain: [0x00b4ac, 0x00bae6, 0x00bbb4, 0x00c8da, 0x00c928], screen: "flight.command.scienceOfficer" },
  { chain: [0x00b4ac, 0x00bae6, 0x00bbb4, 0x00c8da, 0x00c938], screen: "flight.command.navigator" },
  { chain: [0x00b4ac, 0x00bae6, 0x00bbb4, 0x00c8da], screen: "flight.command" },
  { chain: [0x00b4ac], screen: "flight.menu" },
  { chain: [0x00b41c], screen: "flight" }, // star system or hyperspace: locationClass says which
  { chain: [0x00b58e], screen: "flight.message" }, // a message box is waiting for a button
  { chain: [0x00b582], screen: "encounter" },
];

export type TextSource = "notice" | "message" | "report" | "unknown";

/**
 * Who called the line-wrap routine, by return address (REV01 code addresses).
 * $0169FA: the paged text viewer (Operations notices). $002434: the message box used in flight.
 */
export const WRAP_CALLER_SOURCES: Readonly<Record<number, TextSource>> = {
  0x0169fa: "notice",
  0x002434: "message",
};

/**
 * Starport rooms, by the return address of the call that draws the room's fixed layout (REV01).
 * Observed by entering each room with the layout hook active.
 */
export const LAYOUT_CALLER_ROOMS: Readonly<Record<number, string>> = {
  0x013edc: "starport.personnel",
  0x013fb0: "starport.shipConstruction",
  0x014076: "starport.tradeDepot",
};

export type RamFields = { readonly [K in FieldName]: FieldDef };

/** Everything the decoder needs that depends on the revision of the cartridge. */
export interface RevisionMap {
  readonly revision: "REV00" | "REV01";
  readonly fields: RamFields;
  readonly stackSignatures: ReadonlyArray<StackSignature>;
  readonly wrapCallers: Readonly<Record<number, TextSource>>;
  readonly layoutCallers: Readonly<Record<number, string>>;
}

export const MAP_REV01: RevisionMap = {
  revision: "REV01",
  fields: REV01,
  stackSignatures: STACK_SIGNATURES,
  wrapCallers: WRAP_CALLER_SOURCES,
  layoutCallers: LAYOUT_CALLER_ROOMS,
};

function must(at: number, what: string): number {
  if (at < 0) throw new Error("Starflight revision 00: no address for " + what);
  return at;
}
const rom00 = (a: number) => must(romAddress("00", a), "code at " + a.toString(16));
const keys00 = <T>(table: Readonly<Record<number, T>>): Record<number, T> =>
  Object.fromEntries(Object.entries(table).map(([k, v]) => [rom00(Number(k)), v]));

export const MAP_REV00: RevisionMap = {
  revision: "REV00",
  fields: Object.fromEntries(
    Object.entries(REV01).map(([name, f]) => [name, { ...f, addr: must(busAddress("00", f.addr), name) }]),
  ) as unknown as RamFields,
  stackSignatures: STACK_SIGNATURES.map((s) => ({
    screen: s.screen,
    chain: s.chain.map((c) => (typeof c === "number" ? rom00(c) : ([rom00(c[0]), rom00(c[1])] as const))),
  })),
  wrapCallers: keys00(WRAP_CALLER_SOURCES),
  layoutCallers: keys00(LAYOUT_CALLER_ROOMS),
};

export const mapFor = (revision: "REV00" | "REV01" | null): RevisionMap => (revision === "REV00" ? MAP_REV00 : MAP_REV01);
/** The map for a ROM: revision 00's when its header says so, else revision 01's. */
export const mapOf = (rom: Uint8Array | null | undefined): RevisionMap => (rom && headerRevision(rom) === "00" ? MAP_REV00 : MAP_REV01);
