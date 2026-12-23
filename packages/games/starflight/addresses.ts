// Starflight: every address the module uses, per revision of the cartridge. The one place.
//
// The two verified dumps (revision 00, product code "-00", and revision 01, "-01") are the same
// program built twice. Revision 01 is revision 00 with 25 places in the code changed (most of them
// a few instructions added), so everything after each change sits a little higher: by $19A bytes
// from $0382BC on, which is where all the game's text and tables are. Work RAM moved too: one list
// of records grew (the trade depot's goods at $FF95D8: 30 records in revision 00, 66 in 01), which
// pushed every variable from $FF9974 to $FFC99C up by $1F8, and a second block ($FFCD2A to
// $FFCE2C) by $3E2. Below $FF977C, and from $FFF000 up (the stack included), nothing moved.
//
// So the table below is written once, with revision 01's addresses exactly as they were measured,
// and revision 00's is made from it with the two lists of moves. The moves were found by lining
// the two ROMs up (runs of identical bytes) and, for work RAM, by pairing the operands of the
// instructions that then face each other (1,189 RAM addresses, every one consistent) and the
// game's own save table (37 ranges, the same sizes in the same order). test/revision.test.ts
// checks on the ROMs in the library that each code address holds the same instruction in both.
//
// Nothing here is game data: addresses and sizes only.

export type Revision = "00" | "01";

/** [first address in revision 01, the address after the last, how much lower the block is in revision 00]. */
type Move = readonly [number, number, number];

/**
 * ROM: the blocks that are the same bytes in both revisions (but for the addresses inside
 * instructions). Between two blocks is a stretch that revision 01 changed: no counterpart.
 */
export const ROM_MOVES: readonly Move[] = [
  [0x000000, 0x00367a, 0x000],
  [0x003692, 0x0036fc, -0x00e],
  [0x003758, 0x00468a, 0x036],
  [0x0046a0, 0x009c79, 0x03e],
  [0x009c96, 0x009caf, 0x052],
  [0x009cc8, 0x00e6a4, 0x06a],
  [0x00e736, 0x014438, 0x07c],
  [0x01445a, 0x014a0a, 0x080],
  [0x014a16, 0x01593e, 0x07e],
  [0x015a86, 0x015ac0, 0x086],
  [0x015be0, 0x0160db, 0x092],
  [0x016328, 0x016f6e, 0x0a8],
  [0x016fc4, 0x016fec, 0x0b0],
  [0x017022, 0x01704e, 0x0b8],
  [0x017064, 0x018872, 0x0c0],
  [0x0188fe, 0x01b47a, 0x0f8],
  [0x01b480, 0x01ca40, 0x0fc],
  [0x01ca8c, 0x02363c, 0x118],
  [0x02365a, 0x0236c9, 0x126],
  [0x0236cc, 0x023a8c, 0x128],
  [0x023aec, 0x0372e3, 0x188],
  [0x0372fe, 0x0373e4, 0x18e],
  [0x03740e, 0x0381f6, 0x194],
  [0x0382bc, 0x0ba32e, 0x19a],
  [0x0ba332, 0x0ba354, 0x19e],
  [0x0ba354, 0x0f3e66, 0x19a],
];

/** Work RAM (offsets into its 64 KB). Addresses in neither list were not seen in the code of both. */
export const RAM_MOVES: readonly Move[] = [
  // Up to the end of revision 00's 30 goods records; revision 01's records 31 to 66 have no counterpart.
  [0x0000, 0x977c, 0x000],
  [0x9974, 0xc99d, 0x1f8],
  [0xcd2a, 0xce2d, 0x3e2],
  [0xf000, 0x10000, 0x000],
];

function moved(moves: readonly Move[], revision: Revision, address: number): number {
  if (revision === "01") return address;
  for (const [from, to, by] of moves) if (address >= from && address < to) return address - by;
  return -1;
}

/** A revision 01 ROM address in the given revision; -1 where revision 01's code has no counterpart. */
export const romAddress = (revision: Revision, address: number): number => moved(ROM_MOVES, revision, address);
/** A revision 01 work-RAM offset (0 to $FFFF) in the given revision; -1 where it is not known. */
export const ramAddress = (revision: Revision, address: number): number => moved(RAM_MOVES, revision, address & 0xffff);
/** A revision 01 bus address ($FFxxxx) of work RAM in the given revision. */
export const busAddress = (revision: Revision, address: number): number => {
  const at = ramAddress(revision, address);
  return at < 0 ? -1 : 0xff0000 + at;
};

/** The other way: an address of the given revision as revision 01 has it (-1 when it has none). */
export function romAddressIn01(revision: Revision, address: number): number {
  if (revision === "01") return address;
  for (const [from, to, by] of ROM_MOVES) if (address >= from - by && address < to - by) return address + by;
  return -1;
}

/** Work RAM, revision 01 (offsets into the 64 KB; `$FFxxxx` on the bus). */
const RAM = {
  /** Where the game is (word; only the low byte counts): 0 title, 1 starport, 2 system, 3 hyperspace, 4 surface. */
  LOCATION_CLASS: 0xc4a0,
  /** The first return address on the 68000 stack, and the lowest place a frame wait's return can be. */
  STACK_TOP: 0xfff4,
  STACK_LOW: 0xff40,
  /** The buttons the game saw held on its last read of the controller. */
  PAD_HELD: 0x8332,
  /** The game's copy of the sprite table; the menu cursor is sprite 0. */
  SPRITE_SHADOW: 0x8334,
  /** The game's copy of plane A's scroll position. */
  SCROLL_X: 0x8010,
  SCROLL_Y: 0x8014,
  /** The print routine's flags, and the line being wrapped. */
  TEXT_FLAGS: 0x82ec,
  LINE_BUFFER: 0x899e,
  /** The three words the print routine adds to a glyph number. */
  FONT_WORDS: [0x89ee, 0x89f0, 0x89f2],
  // Flight.
  VEL_X: 0x85c2,
  VEL_Y: 0x85c4,
  HEADING: 0x85c6,
  /** The speed cap ($008026 holds each axis to it times the heading's sine and cosine, / 64). */
  SPEED_CAP: 0x85c8,
  /** The walker's place on screen in the starport's corridor. */
  WALKER_X: 0x85b8,
  /** In flight the ship's place on screen, 64ths of a pixel ($00C834): it moves while the view does not. */
  SHIP_SCREEN_X: 0x85b8,
  SHIP_SCREEN_Y: 0x85ba,
  /** Ship position inside a system (fine units); on a surface the view origin in world pixels. */
  FINE_X: 0x8aa6,
  FINE_Y: 0x8aa8,
  COORD_X: 0xa7d4,
  COORD_Y: 0xa7d6,
  /** Objects of the current system (38-byte records) and their number. */
  OBJECTS: 0xa7e4,
  OBJECT_COUNT: 0xaae6,
  SYSTEM_X: 0xad10,
  SYSTEM_Y: 0xad12,
  /** In hyperspace 1 while A would enter a star system ($00BFE4; A at $00BB52). */
  STAR_HERE: 0xa7de,
  FLIGHT_MODE: 0xad5c,
  IN_ORBIT: 0xadd2,
  ORBIT_ARMED: 0xadda,
  ORBIT_HEADING: 0xaddc,
  FUEL: 0x9572,
  // Landing (houserules.ts). Altitude: $9FB at the start of a descent, 0 on the ground. Descent speed:
  // signed, added to the altitude every game frame; gravity takes GRAVITY from it every GRAVITY_EVERY + 1
  // game frames, holding A adds 2 (fuel allowing). TOUCHDOWN: 0 descending, 1 down (the same word
  // is CANCELLED in the menus). Armour and the hull's damage level: a hard touchdown takes 20 off
  // armour, then off the ship's systems; damage $1C0 or more ends the game (death cause 4, "crashing").
  ALTITUDE: 0x9364,
  DESCENT_SPEED: 0x9366,
  TOUCHDOWN: 0x93ac,
  GRAVITY_EVERY: 0xbafa,
  GRAVITY: 0xbafc,
  ARMOUR: 0x936a,
  DAMAGE: 0x936c,
  DEATH_CAUSE: 0xb7e1,
  /** Masks the game applies to world cell coordinates on a surface. */
  MASK_X: 0x9432,
  MASK_Y: 0x9436,
  /** The same masks for world pixels (the planet is 4,096 pixels each way). */
  PIXEL_MASK_X: 0x9434,
  PIXEL_MASK_Y: 0x9438,
  /** The surface's mineral deposits: 10 records of 12 bytes (minerals.ts; the list's place is read from the draw loop). */
  DEPOSITS: 0x949c,
  // Menus.
  CURSOR_X: 0x9390,
  /** 8 times the highlighted row; 8 times the last row; the routine that drew the list. */
  LIST_ROW: 0x9392,
  CURSOR_Y: 0x9394,
  LIST_LAST: 0x9396,
  LIST_DRAW: 0x93b2,
  LIST_OPEN: 0xc4b2,
  CANCELLED: 0x93ac,
  CORRIDOR_SCROLL: 0x93ba,
  BOX_COLUMN: 0xaaec,
  BUTTON_INDEX: 0x95a4,
  BUTTON_TABLE: 0x95a6,
  BUTTON_VERTICAL: 0x95aa,
  BUTTON_COLS: 0x95ac,
  BUTTON_LAST: 0x997c,
  BUTTON_DISABLED: 0x997e,
  /** The trade depot's records of goods (14 bytes each). */
  TRADE_RECORDS: 0x95d8,
  AMOUNT_MAX: 0x9974,
  AMOUNT_RECORD: 0x9976,
  /** One word with several uses: the amount, the name cursor, the directory's first row. */
  ENTRY_VALUE: 0x9984,
  /** The highlighted row of the starport's lists; the place of a name or an amount. */
  ROW_INDEX: 0x9986,
  TRADE_SCROLL: 0x9988,
  NAME_BUFFER: 0x998a,
  STARPORT_LIST_ADDR: 0x99a2,
  LIST_TOTAL: 0x99a4,
  STARPORT_LIST_WIDTH: 0x99b2,
  /** Where the game packs a save slot (2,048 bytes) before copying it to save memory. */
  SLOT_BLOCK: 0xbc96,
};

/** ROM, revision 01. */
const ROM = {
  /** The routine every loop calls to wait one frame, and the one that reads the controller. */
  WAIT_FRAME: 0x00329c,
  READ_PAD: 0x0027e6,
  /** The game's terrain routine (D5, D6 = cell; D7 = name-table entry), and a place it never reaches. */
  TERRAIN_ROUTINE: 0x003014,
  TERRAIN_RETURN: 0x000300,
  /** The loop that draws a surface's fixed sites; the list's address and length are read from it (sites.ts). */
  SITES_DRAW: 0x0235a4,
  /** The loop that draws a surface's mineral deposits (the pick marks); the list and the sprite are read from it (minerals.ts). */
  DEPOSITS_DRAW: 0x006c4c,
  /** Touchdown: `cmpi.w #$18,(a0)` then `blt.w`: a descent speed under 24 lands, faster bounces (houserules.ts). */
  LANDING_SPEED_CHECK: 0x0074fe,
  /** The routine that deals damage (D0 = amount): shields, then armour, then the ship's systems. */
  DAMAGE_ROUTINE: 0x0035f6,
  // Outermost return addresses: which top-level loop is running.
  TITLE: 0x006e20,
  STARPORT: 0x006e44,
  FLIGHT_IDLE: 0x00b41c,
  BRIDGE: 0x00b4ac,
  HYPER_PAUSE: 0x00b50a,
  ENCOUNTER: 0x00b582,
  MESSAGE: 0x00b58e,
  CORRIDOR: 0x013130,
  ROOM: 0x013154,
  // The Bridge: the crew list, then each station's list.
  LIST_WAIT: 0x002664,
  CREW_DRAW: 0x00c8f0,
  CREW_CALL: 0x00c8ca,
  STATION_CALL: 0x00c8da,
  /** The first station's return address; the others follow 16 bytes apart. */
  STATION_FIRST: 0x00c928,
  STATION_DRAWS: [0x00ca94, 0x00cb10, 0x00cee0, 0x00cf30, 0x00cf92],
  STATION_WAITS: [0x00c978, 0x00c9b4, 0x00c9ee, 0x00ca2a, 0x00ca66],
  // Other menus, by where each waits for a frame.
  ENCOUNTER_LIST_WAIT: 0x01fc44,
  TITLE_WAIT: 0x0375f2,
  PAUSE_ROUTINE: 0x0381f2,
  PAUSE_LOOP: [0x0382bc, 0x03830e],
  PAUSE_AFTER_PAD: 0x0382c0,
  PAUSE_AFTER_DRAW: 0x038302,
  PAUSE_CALLER: 0x00bbbc,
  SURFACE_LIST_WAIT: 0x008920,
  LONG_LIST_WAIT: 0x01c8ea,
  SIX_LIST_WAIT: 0x01a5ca,
  TREAT_WAIT: 0x009f9a,
  BUTTON_WAITS: [0x014212, 0x013e58, 0x0182da],
  STARPORT_LIST_WAIT: 0x015eb2,
  TRAIN_WAIT: 0x0154fe,
  TRADE_BUY_WAITS: [0x0178c0, 0x0178c4, 0x0178f6],
  TRADE_SELL_WAITS: [0x0172c8, 0x0172cc],
  DIRECTORY_WAIT: 0x017fac,
  // Names.
  NAME_TITLE_WAITS: [0x0377ee, 0x0377f2, 0x0377f6, 0x0377fa],
  NAME_STARPORT_WAITS: [0x01461e, 0x014622, 0x014626, 0x01462a],
  /** The two callers of the starport's name prompt: a crew member's name, the ship's. */
  NAME_CREW_CALLER: 0x01451e,
  NAME_SHIP_CALLER: 0x0160ae,
  // Amounts in the trade depot.
  AMOUNT_LOOP: [0x0176bc, 0x01785a],
  AMOUNT_LOOP_WAIT: 0x0176ec,
  AMOUNT_DRAW: [0x0171a6, 0x017212],
  AMOUNT_DIGITS: [0x003482, 0x0034d2],
  AMOUNT_BUY_RETURN: 0x01750a,
  AMOUNT_BUY_CODE: [0x017484, 0x01756a],
  AMOUNT_SELL_RETURN: 0x0175dc,
  AMOUNT_SELL_CODE: [0x0175a4, 0x017664],
};

/** Facts that are not addresses but differ between the revisions. */
interface Facts {
  /** Hashes (amounts.ts `codeHash`) of the amount entry's code: the bytes hold addresses, so they differ. */
  AMOUNT_LOOP_HASH: number;
  AMOUNT_DRAW_HASH: number;
  AMOUNT_DIGITS_HASH: number;
  AMOUNT_BUY_HASH: number;
  AMOUNT_SELL_HASH: number;
  /** How many goods records fit before the next variable. */
  TRADE_RECORDS_MAX: number;
}

export interface Addresses extends Facts {
  readonly revision: Revision;
  readonly ram: Readonly<typeof RAM>;
  readonly rom: Readonly<typeof ROM>;
}

function shifted<T extends Record<string, number | number[]>>(
  table: T,
  revision: Revision,
  move: (revision: Revision, address: number) => number,
): T {
  const out: Record<string, number | number[]> = {};
  for (const [name, value] of Object.entries(table)) {
    const one = (v: number) => {
      const at = move(revision, v);
      if (at < 0) throw new Error(`Starflight revision ${revision}: no address for ${name} ($${v.toString(16)})`);
      return at;
    };
    out[name] = Array.isArray(value) ? value.map(one) : one(value);
  }
  return out as T;
}

export const REV01: Addresses = {
  revision: "01",
  ram: RAM,
  rom: ROM,
  AMOUNT_LOOP_HASH: 0xcc330b04,
  AMOUNT_DRAW_HASH: 0x42ae9e24,
  AMOUNT_DIGITS_HASH: 0x585af900,
  AMOUNT_BUY_HASH: 0xedbf89aa,
  AMOUNT_SELL_HASH: 0xd3a6c159,
  TRADE_RECORDS_MAX: 64,
};

export const REV00: Addresses = {
  revision: "00",
  ram: shifted(RAM, "00", ramAddress),
  rom: shifted(ROM, "00", romAddress),
  AMOUNT_LOOP_HASH: 0x086d3e1a,
  AMOUNT_DRAW_HASH: 0x2d6bc164,
  AMOUNT_DIGITS_HASH: 0x585af900,
  AMOUNT_BUY_HASH: 0x32360f2f,
  AMOUNT_SELL_HASH: 0x180757f8,
  TRADE_RECORDS_MAX: 30,
};

/** The revision the header's product code names ("GM T-50216 -00" or "-01"), or null. */
export function headerRevision(rom: Uint8Array): Revision | null {
  if (rom.length < 0x18e) return null;
  let serial = "";
  for (let i = 0x180; i < 0x18e; i++) serial += String.fromCharCode(rom[i]);
  if (!serial.includes("T-50216")) return null;
  serial = serial.trimEnd();
  return serial.endsWith("-00") ? "00" : serial.endsWith("-01") ? "01" : null;
}

const known = new WeakMap<Uint8Array, Addresses>();

/**
 * The table for a ROM: revision 00's when its header says revision 00, else revision 01's (any
 * other cartridge, a test's own image included, is read as revision 01; each feature checks the
 * code before it trusts the addresses).
 */
export function addressesOf(rom: Uint8Array | null | undefined): Addresses {
  if (!rom) return REV01;
  let a = known.get(rom);
  if (!a) known.set(rom, (a = headerRevision(rom) === "00" ? REV00 : REV01));
  return a;
}
