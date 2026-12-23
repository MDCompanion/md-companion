// Beyond Oasis: what the companion reads from one work-RAM snapshot, and the item names read from
// the ROM at run time.
//
// Addresses from the public disassembly of the US cartridge (github.com/tylerphotos/beyondoasis-disasm
// and its RAM map; facts only, nothing copied) and checked on the running game.
// The six builds share them all; only the
// item names' place in the ROM differs (builds.ts).
//
// - Ali is the first of 21 object records of $BC bytes from $FF19E8; a record's first word is its
//   kind (0 empty), its world x and y the words at +$08 and +$0C. Health max and now are the words
//   at +$88 and +$8A, spirit points max and now at +$8C and +$8E.
// - The second record ($FF1AA4) is the spirit companion: kind $16 the orb with no spirit, $18, $1A,
//   $1C, $1E the four spirits. The fourth record onward are the room's others (people, enemies).
// - Weapons: 8 pairs (item, uses) at $FF0D80, uses $FF for unlimited; $FF0DB0 the pair chosen.
//   Keys: 4 counts at $FF0DB2 (items $0D-$10). Spirit stones: 4 levels at $FF0DB6 (items $12-$15).
//   Lasting boons: bits 0-3 of $FF0DBA (items $16-$19). Other items: 16 pairs (item, count) at
//   $FF0D90. Spirits met: bits 0-3 of $FF0D7A.
// - The room: $FF0E40 is its number (page in the high byte, entry in the low). The collision grid
//   is one byte per 8 by 8 pixels, row by row; its address (long) and row shift (word at +8) are
//   in a descriptor at $FF1766 ($FF1770 when bit 7 of $FF16F0 is set). The room's size in 8-pixel
//   cells is the pair of words at +$20 and +$22 of the map state at $FF1716 ($FF173E likewise),
//   whose first words at +0 and +4 are the camera's top left in world pixels.
// - Item names: 8-byte records of capital letters in the ROM, one per item number.

import { u16 as word } from "../shared/bytes.ts";
import { buildOf } from "./builds.ts";
import type { InventoryView } from "./inventory.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";

export const MODE = 0x10ae;
export const OBJECTS = 0x19e8;
export const OBJECT_BYTES = 0xbc;
export const OBJECT_COUNT = 21;
export const X = 0x08;
export const Y = 0x0c;
export const HP_MAX = 0x1a70;
export const HP = 0x1a72;
export const SP_MAX = 0x1a74;
export const SP = 0x1a76;
export const COMPANION = 0x1aa4;
export const WEAPONS = 0x0d80;
export const WEAPON_CHOSEN = 0x0db0;
export const MISC = 0x0d90;
export const KEYS = 0x0db2;
export const STONES = 0x0db6;
export const BOONS = 0x0dba;
export const SPIRITS_MET = 0x0d7a;
export const ROOM = 0x0e40;
export const MAP_FLAGS = 0x16f0;
export const GRID_A = 0x1766;
export const GRID_B = 0x1770;
export const STATE_A = 0x1716;
export const STATE_B = 0x173e;
export const NAME_COUNT = 0x40;

/** Our names for the four spirits, in the game's order (kinds $18, $1A, $1C, $1E; bits 0-3). */
export const SPIRITS = ["Dytto", "Efreet", "Shade", "Bow"];

/** The kinds of grid cell, as the characters of `RoomView.cells`. */
export const CELL = { none: 0, floor: 1, object: 2, water: 3, wall: 4 } as const;

export interface Held {
  name: string;
  /** Uses left (weapons) or how many (other items); null for unlimited. */
  count: number | null;
}

export interface StatusView {
  goal: string;
  hp: number;
  hpMax: number;
  sp: number;
  spMax: number;
  /** The spirit summoned now, or null. */
  spirit: string | null;
  /** Spirits met so far, in the game's order. */
  met: string[];
  /** Each spirit's stone level, in the game's order. */
  stones: number[];
  weapons: (Held & { chosen: boolean })[];
  items: Held[];
  keys: Held[];
  boons: string[];
}

export interface RoomView {
  room: number;
  width: number;
  height: number;
  /** One character a cell, row by row: CELL. */
  cells: string;
  ali: { x: number; y: number };
  others: { x: number; y: number }[];
  /** The screen's rectangle in cells, or null when it is not known. */
  view: { x: number; y: number; width: number; height: number } | null;
}

export interface OasisViews {
  on: boolean;
  status: StatusView | null;
  room: RoomView | null;
  /** Rooms seen this playthrough (as ROOM numbers), in the order first seen. */
  visited: number[];
  /** The game's own look for the panels (gamestyle.ts), once its watcher has sent it. */
  gameStyle?: GameStyleView | null;
  /** Live inventory decisions when the cartridge layout is confirmed. */
  inventory?: InventoryView;
}

export const OFF: OasisViews = { on: false, status: null, room: null, visited: [] };

/** The item names from the ROM, or an empty list when it is none of the six builds. */
export function itemNames(rom: Uint8Array | null): string[] {
  const at = buildOf(rom)?.names[1];
  if (!rom || at === undefined) return [];
  const names: string[] = [];
  for (let i = 0; i < NAME_COUNT; i++) {
    let s = "";
    for (let k = 0; k < 8; k++) {
      const c = rom[at + i * 8 + k];
      if (c < 0x20 || c > 0x7e) return [];
      s += String.fromCharCode(c);
    }
    names.push(s.trim());
  }
  // The first weapon's record must hold letters, or this is not the table.
  return /^[A-Z]/.test(names[1]) ? names : [];
}

export function nameOf(names: string[], id: number): string {
  return names[id] || `item $${id.toString(16).toUpperCase().padStart(2, "0")}`;
}

/** True when Ali is in play: the game's main loop is in its field mode, in a room, with health. */
export function inPlay(ram: Uint8Array): boolean {
  const mode = word(ram, MODE) & 0x7c;
  return (mode === 0x08 || mode === 0x0c) && word(ram, ROOM) !== 0 && word(ram, HP_MAX) > 0 && word(ram, OBJECTS) !== 0;
}

// Story flags are set alongside the corresponding narration in the US game.
// The game calls its dialogue routine ($C2EC) with the line's number, then sets the flag. The later
// steps follow the walkthrough at
// revolutionarena.com/english/beyond-oasis-complete-walkthrough-step-by-step-guide.
function nextGoal(ram: Uint8Array): string {
  const room = word(ram, ROOM);
  const page = room >> 8;
  const spirits = ram[SPIRITS_MET];
  if (page === 18) return "Watch the ending";
  if (room === 0x0c15) return "Defeat Agito";
  if (room === 0x0c14) return "Defeat Silver Armlet and follow him through the door";
  if (page === 12) return "Cross the lost world with Shade and reach Silver Armlet";
  if (page === 11) return "Open the central eye with the armlet on a side eye, then strike it";
  // The title code grants all four powers without the first-meeting events.
  const met = spirits & 0x80 ? 0 : spirits;
  if (ram[0x0dc6] & 1) return "Return to the king, then climb east to exchange the Cube for Gwyn and enter the cave";
  if (page === 9) return "Use Bow on the bars and Dytto on the waterfall to reach the Large Cube";
  if (met & 8 || ram[0x0dbe] & 0x10) return "Visit the throne room, then enter the castle sewers for the Large Cube";
  if (page === 10) return "Defeat the stone titan again, then the mage to free Bow";
  if (met & 4 || ram[0x0dc3] & 0x80) return "Go west of the castle. Use Shade to cross into the Forest Shrine";
  if (ram[0x0dc4] & 1) return "Open portals in cracks with the armlet and defeat the dragon for Shade";
  if (ram[0x0dbd] & 8) return "Climb to the fortress and beat the stone caterpillar for the warp device";
  if (ram[0x0dc7] & 0x80) return "Leave the cave and climb the mountain to follow Silver Armlet";
  if (ram[0x0dc6] & 0x80) return "Enter the cliff cave. Set the levers left, right, right and beat the stone titan";
  if (ram[0x0dbc] & 0x40) return "Cross the ship and defeat both gargoyles";
  if (page === 3) return "Clear the enemy base and board the ship";
  if (met & 2 || ram[0x0dbf] & 8) return "Melt the ice near the Water Shrine with Efreet. Cross the swamp to the enemy base";
  if (page === 2) return room === 0x0204 ? "Go through the door and beat the swamp monster for Efreet" : "Clear the Fire Shrine for Efreet";
  if (met & 1 || ram[0x0dbc] & 8) return "Return to the king. Use Dytto's bubble on the northeast waterfall";
  if (page === 1) return "Defeat the crab and meet Dytto";
  if (page === 0 && !(ram[0x0dbc] & 1)) {
    if (room === 0x1b) return "Head north to the village and defeat the ogre";
    return "Defeat the village ogre, then visit the king to the west for the red key";
  }
  return "Visit the king west of the village. Use his red key at the Water Shrine";
}

export function readStatus(ram: Uint8Array, names: string[]): StatusView {
  const kind = word(ram, COMPANION);
  const spirit = kind >= 0x18 && kind <= 0x1e && !(kind & 1) ? SPIRITS[(kind - 0x18) >> 1] : null;
  const met = SPIRITS.filter((_, i) => ram[SPIRITS_MET] & (1 << i));
  const stones = SPIRITS.map((_, i) => ram[STONES + i]);
  const chosen = ram[WEAPON_CHOSEN];
  const weapons: StatusView["weapons"] = [];
  for (let i = 0; i < 8; i++) {
    const id = ram[WEAPONS + i * 2];
    if (!id) continue;
    const uses = ram[WEAPONS + i * 2 + 1];
    weapons.push({ name: nameOf(names, id), count: uses === 0xff ? null : uses, chosen: i === chosen });
  }
  const items: Held[] = [];
  for (let i = 0; i < 16; i++) {
    const id = ram[MISC + i * 2];
    if (id) items.push({ name: nameOf(names, id), count: ram[MISC + i * 2 + 1] || null });
  }
  const keys: Held[] = [];
  for (let i = 0; i < 4; i++) if (ram[KEYS + i]) keys.push({ name: nameOf(names, 0x0d + i), count: ram[KEYS + i] });
  const boons: string[] = [];
  for (let i = 0; i < 4; i++) if (ram[BOONS] & (1 << i)) boons.push(nameOf(names, 0x16 + i));
  return {
    goal: nextGoal(ram),
    hp: word(ram, HP),
    hpMax: word(ram, HP_MAX),
    sp: word(ram, SP),
    spMax: word(ram, SP_MAX),
    spirit,
    met,
    stones,
    weapons,
    items,
    keys,
    boons,
  };
}

/** The kind of a collision cell by its high nibble (on the first beach: 1 sand, $1x boats, $2x sea, $3x cliffs). */
export function cellKind(v: number): number {
  if (v === 0) return CELL.none;
  if (v < 0x10) return CELL.floor;
  if (v < 0x20) return CELL.object;
  if (v < 0x30) return CELL.water;
  return CELL.wall;
}

/** The room; `rows`: 8-pixel rows the screen shows, 30 in the builds that draw 240 lines. */
export function readRoom(ram: Uint8Array, rows = 28): RoomView | null {
  const b = (ram[MAP_FLAGS] & 0x80) !== 0;
  const grid = b ? GRID_B : GRID_A;
  const state = b ? STATE_B : STATE_A;
  const base = word(ram, grid + 2);
  const shift = word(ram, grid + 8);
  if (ram[grid + 1] !== 0xff || shift < 4 || shift > 8) return null;
  const stride = 1 << shift;
  const width = Math.min(word(ram, state + 0x20), stride);
  const height = word(ram, state + 0x22);
  if (width < 8 || height < 8 || width * height > 0x4000) return null;
  const cells = new Array<string>(width * height);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) cells[y * width + x] = String(cellKind(ram[(base + y * stride + x) & 0xffff]));
  const others: RoomView["others"] = [];
  for (let i = 3; i < OBJECT_COUNT; i++) {
    const at = OBJECTS + i * OBJECT_BYTES;
    if (word(ram, at)) others.push({ x: word(ram, at + X) / 8, y: word(ram, at + Y) / 8 });
  }
  const camX = word(ram, state) / 8;
  const camY = word(ram, state + 4) / 8;
  const view = camX < width && camY < height ? { x: camX, y: camY, width: 40, height: rows } : null;
  return {
    room: word(ram, ROOM),
    width,
    height,
    cells: cells.join(""),
    ali: { x: word(ram, OBJECTS + X) / 8, y: word(ram, OBJECTS + Y) / 8 },
    others,
    view,
  };
}

/** "Room 0-1B": the page and entry of a room number, as hexadecimal. */
export function roomLabel(room: number): string {
  return `${(room >> 8).toString(16).toUpperCase()}-${(room & 0xff).toString(16).toUpperCase().padStart(2, "0")}`;
}
