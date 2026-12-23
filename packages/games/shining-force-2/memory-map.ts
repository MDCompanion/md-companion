// Shining Force II work RAM, US version: where things are. Pure data.
// Addresses
// are the low 16 bits of $FFxxxx. Words and longs are big-endian.
//
// Confidence:
//   confirmed    checked in the running game against the screen or by changing it
//   probable     read in the running game and consistent, but not cross-checked on screen
//   unconfirmed  from public notes only; not exercised by any test position

export type Confidence = "confirmed" | "probable" | "unconfirmed";

export interface Field {
  addr: number;
  /** Size in bytes of one item. */
  size: number;
  confidence: Confidence;
}

const f = (addr: number, size: number, confidence: Confidence): Field => ({ addr, size, confidence });

/** One character record (ally or enemy): 56 bytes. Offsets inside it. */
export const RECORD_SIZE = 56;
export const RECORD = {
  name: 0x00, // 10 bytes of ASCII, zero padded
  class: 0x0a,
  level: 0x0b,
  hpMax: 0x0c, // word
  hp: 0x0e, // word
  mpMax: 0x10,
  mp: 0x11,
  attackBase: 0x12,
  attack: 0x13,
  defenceBase: 0x14,
  defence: 0x15,
  agilityBase: 0x16,
  agility: 0x17,
  moveBase: 0x18,
  move: 0x19,
  items: 0x20, // 4 words
  spells: 0x28, // 4 bytes
  status: 0x2c, // word
  x: 0x2e,
  y: 0x2f,
  experience: 0x30,
  moveType: 0x31, // upper 4 bits
  kills: 0x32, // word (allies)
  defeats: 0x36, // word (allies)
  enemyType: 0x37, // byte (enemies)
} as const;

export const NAME_LENGTH = 10;
export const ALLY_COUNT = 30;
export const RECORD_COUNT = 32;
export const ITEM_SLOTS = 4;
export const SPELL_SLOTS = 4;

/** An item word: index, and the bits around it. */
export const ITEM = { index: 0x007f, empty: 0x7f, equipped: 0x0080, broken: 0x8000 } as const;
/** A spell byte: index in the low 6 bits, level - 1 in the top 2. */
export const SPELL = { index: 0x3f, empty: 0x3f, levelShift: 6 } as const;
/** A combatant index: allies $00-$1F, enemies $80-$9F. */
export const ENEMY_BIT = 0x80;

export const MAP = {
  // The saved-data block: a save slot is a straight copy of $E800-$F7AF.
  saved: f(0xe800, 4016, "confirmed"),
  allies: f(0xe800, RECORD_SIZE, "confirmed"),
  enemies: f(0xef00, RECORD_SIZE, "confirmed"),
  money: f(0xf600, 4, "confirmed"),
  deals: f(0xf604, 64, "unconfirmed"),
  storageCount: f(0xf644, 2, "probable"),
  storage: f(0xf646, 64, "unconfirmed"),
  flags: f(0xf686, 128, "confirmed"),
  battleArea: f(0xf706, 4, "probable"),
  playerType: f(0xf710, 1, "probable"),
  map: f(0xf711, 1, "confirmed"),
  battle: f(0xf712, 1, "confirmed"),
  messageSpeed: f(0xf717, 1, "probable"),
  returnMap: f(0xf719, 1, "confirmed"),
  turnOrder: f(0xf71a, 2, "confirmed"),
  turnPosition: f(0xf79a, 1, "confirmed"),

  // The map on screen.
  layout: f(0x0000, 2, "confirmed"),
  blocks: f(0x2000, 18, "confirmed"),
  viewA: f(0xa810, 4, "confirmed"),
  viewB: f(0xa814, 4, "confirmed"),
  areaBounds: f(0xa82e, 8, "probable"),
  mapPlane: f(0xaf46, 1, "confirmed"),
  entities: f(0xa902, 32, "confirmed"),
  cursor: f(0xaf02, 32, "confirmed"),
  allyEntity: f(0xb140, 1, "confirmed"),
  enemyEntity: f(0xb160, 1, "confirmed"),
  followed: f(0xa82c, 1, "probable"),

  // Battle.
  terrain: f(0x5f00, 1, "confirmed"),
  moveCost: f(0x4400, 1, "confirmed"),
  reachable: f(0x4d00, 1, "confirmed"),
  terrainCosts: f(0xb6c2, 16, "confirmed"),
  battleParty: f(0xb682, 12, "probable"),
  battlePartyCount: f(0xb640, 2, "probable"),

  // Menus, shops, text.
  menuChoice: f(0xafe7, 1, "confirmed"),
  // Shop index and the list on screen: checked at two shop keepers.
  // The list is a shop's stock only while the buy list is up (scene "shop (buy list)").
  shop: f(0xb6d2, 1, "confirmed"),
  list: f(0xb0ae, 1, "confirmed"),
  listLength: f(0xb12e, 2, "confirmed"),
  textWindow: f(0xaf6c, 2, "confirmed"),
  typing: f(0xb083, 1, "confirmed"),
  portraitWindow: f(0xb080, 2, "confirmed"),
  portrait: f(0xb0a0, 2, "confirmed"),
  levelUp: f(0xaf82, 10, "confirmed"),
  fading: f(0xdef0, 1, "unconfirmed"),
} as const;

/** The 48 x 48 grids used in battle (terrain, movement cost, reachable). */
export const GRID_SIZE = 48;
/** The entity table: 49 records of 32 bytes; number 48 is the battle cursor. */
export const ENTITY_SIZE = 32;
export const ENTITY_COUNT = 48;
export const ENTITY = { x: 0, y: 2, destX: 12, destY: 14, facing: 16, layer: 17, sprite: 19 } as const;
/** An entity parked off the map sits at square 63 or beyond on both axes. */
export const OFF_MAP = 63;

/** Progress flags: flag n is bit 7 - (n mod 8) of byte n div 8. */
export const FLAG = {
  joined: 0, // 0-31: ally n has joined
  active: 32, // 32-63: ally n is in the active party
  treasure: 128, // 128-255: a chest or searchable spot was taken
  treasureEnd: 256,
  battleUnlocked: 400,
  battleIntroSeen: 450,
  battleDone: 500,
} as const;

export const NO_BATTLE = 0xff;
export const MAP_COUNT = 79;
export const BATTLE_COUNT = 45;
