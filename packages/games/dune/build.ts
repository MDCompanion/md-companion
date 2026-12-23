// Dune's build options as buttons: what a building's menu offers, read from work RAM and the
// ROM, and the presses that choose one. Pure: Node and the browser.
//
// The building's menu: while it is open
// $FFC614 is 1, $BF85 names the building's type and $BF8E-$BF9F hold its items, 3 to a row and 6
// rows ($FF Exit, $FC Fix, $FB Stop, then the type of each thing it can build, $80 an empty place;
// the items fill the places in order with no gap). The highlight is the column $BF8B and row $BF8D;
// the highlighted item's line (name, cost and two more numbers) is at $C5B0-$C5D4 as characters.
// Names and costs of the others come from the ROM's own tables: the structure records listed by
// the pointers at $6B954 and the unit records listed at $6C5BC (name pointer at +2, cost at +$16:
// the same first fields as the PC game's object records in OpenDUNE, src/table/structureinfo.c).
// The construction yard builds structures; every other factory builds units.
//
// Choosing an item is done with the pad only, as the player would: the direction buttons move the
// highlight to the item's place, then A. The highlight never stops on an empty place, and every
// row with items has one in its first column, so the way is: along the row when it is the item's
// row, otherwise to the first column, then up or down, then along.
//
// With the menu closed, what a construction yard can build is worked out from memory the way the
// game does it when the menu opens ($FE5C, read with tools/dev/m68kdis.ts). Only for the yard: the
// factories' rules (the routine's other branches) were not read. The game's own list wins once the
// menu is open.

import type { Genesis } from "../../machine/src/genesis.ts";
import { buttonMask } from "../../machine/src/genesis.ts";
import { COPY_X, COPY_Y } from "./jump.ts";
import { PLAYER_HOUSE } from "./panels.ts";
import { TapSelector } from "./tapselect.ts";
import { s16, u16 as w16, u32 as l32 } from "../shared/bytes.ts";

export const MENU_OPEN = 0xc614;
export const MENU_BUILDING = 0xbf85;
export const MENU_COLUMN = 0xbf8b;
export const MENU_ROW = 0xbf8d;
export const MENU_ITEMS = 0xbf8e;
export const MENU_PLACES = 18;
export const MENU_TEXT = 0xc5b0;
export const MENU_TEXT_BYTES = 0x25;
export const ITEM_EXIT = 0xff;
export const ITEM_FIX = 0xfc;
export const ITEM_STOP = 0xfb;
export const ITEM_EMPTY = 0x80;

/** Buildings: records of $62 bytes from $4EB8 (type +2, linked thing +3, flags +4, house +8, y +$A, x +$C in 256ths of a square). */
export const BUILDINGS = 0x4eb8;
export const BUILDING_BYTES = 0x62;
export const BUILDING_COUNT = 78;
export const YARD = 8;
/** The campaign's number (word, 0 on mission 1). */
export const CAMPAIGN = 0xc050;

/** ROM: the pointers to the structure and unit records, and the per-house pointers the yard's rule reads. */
export const STRUCTURE_TABLE = 0x6b954;
export const UNIT_TABLE = 0x6c5bc;
export const HOUSE_EXTRA_TABLE = 0x4a9fa;
export const STRUCTURE_TYPES = 19;
export const UNIT_TYPES = 19;

export interface BuildableInfo {
  name: string;
  cost: number;
}

export interface Catalogue {
  structures: BuildableInfo[];
  units: BuildableInfo[];
  /** Structure records in the ROM (for the yard's rule): where each starts. */
  structureAt: number[];
}

function romString(rom: Uint8Array, at: number): string | null {
  if (at <= 0 || at >= rom.length) return null;
  let out = "";
  for (let i = at; i < rom.length && i < at + 24; i++) {
    const c = rom[i];
    if (c === 0) return out.trim().replace(/\s+/g, " ") || null;
    if (c < 32 || c > 126) return null;
    out += String.fromCharCode(c);
  }
  return null;
}

/** The ROM's names and costs, or null when its tables are not where they are on the known cartridge. */
export function readCatalogue(rom: Uint8Array): Catalogue | null {
  if (rom.length < UNIT_TABLE + UNIT_TYPES * 4) return null;
  const read = (table: number, count: number) => {
    const at: number[] = [];
    const out: BuildableInfo[] = [];
    for (let t = 0; t < count; t++) {
      const rec = l32(rom, table + t * 4);
      if (rec + 0x40 >= rom.length) return null;
      const name = romString(rom, l32(rom, rec + 2));
      if (!name) return null;
      at.push(rec);
      out.push({ name, cost: w16(rom, rec + 0x16) });
    }
    return { at, out };
  };
  const s = read(STRUCTURE_TABLE, STRUCTURE_TYPES);
  const u = read(UNIT_TABLE, UNIT_TYPES);
  if (!s || !u) return null;
  return { structures: s.out, units: u.out, structureAt: s.at };
}

export type ItemKind = "exit" | "fix" | "stop" | "build";

export interface MenuItem {
  /** The place in the menu (0-17): column = place % 3, row = place / 3. */
  place: number;
  kind: ItemKind;
  /** The thing's type for "build" (a structure's for the yard, a unit's for a factory), else -1. */
  type: number;
  name: string;
  /** Credits, or -1 when not known. */
  cost: number;
}

export interface BuildMenuView {
  /** True while a building's menu is open. */
  open: boolean;
  /** The building's type and name. */
  building: number;
  buildingName: string;
  items: MenuItem[];
  /** The highlighted place, or -1. */
  highlight: number;
  /** The game's own line for the highlighted item (name, cost, two more numbers), spaces squeezed. */
  line: string;
}

export const MENU_CLOSED: BuildMenuView = { open: false, building: -1, buildingName: "", items: [], highlight: -1, line: "" };

/**
 * The menu's places on the console's picture: the highlight's top left is $BF80 = 32 + 32 x column,
 * $BF82 = 48 + 24 x row (read while moving it), and its frame is one place, 32 by 24 pixels.
 */
export const MENU_LEFT = 32;
export const MENU_TOP = 48;
export const MENU_CELL_W = 32;
export const MENU_CELL_H = 24;

/** The menu place (0-17) at pixel (x, y) of the console's picture, or -1 outside the grid. */
export function menuPlaceAt(x: number, y: number): number {
  const col = Math.floor((x - MENU_LEFT) / MENU_CELL_W),
    row = Math.floor((y - MENU_TOP) / MENU_CELL_H);
  return col >= 0 && col < 3 && row >= 0 && row < MENU_PLACES / 3 ? row * 3 + col : -1;
}

/** The highlighted item's line as the game shows it, or "" when it is not plain text. */
export function menuLine(ram: Uint8Array): string {
  let out = "";
  for (let i = 0; i < MENU_TEXT_BYTES; i++) {
    const c = ram[MENU_TEXT + i];
    if (c === 0) break;
    if (c < 32 || c > 126) return "";
    out += String.fromCharCode(c);
  }
  return out.trim().replace(/\s+/g, " ");
}

export function menuOpen(ram: Uint8Array): boolean {
  return ram[MENU_OPEN] === 1 && ram[MENU_ITEMS] === ITEM_EXIT;
}

function itemOf(code: number, place: number, building: number, cat: Catalogue | null): MenuItem | null {
  if (code === ITEM_EXIT) return { place, kind: "exit", type: -1, name: "Exit", cost: -1 };
  if (code === ITEM_FIX) return { place, kind: "fix", type: -1, name: "Repair", cost: -1 };
  if (code === ITEM_STOP) return { place, kind: "stop", type: -1, name: "Stop", cost: -1 };
  if (code >= 0x80) return null;
  const table = building === YARD ? cat?.structures : cat?.units;
  const info = table?.[code];
  return { place, kind: "build", type: code, name: info?.name ?? `Type ${code}`, cost: info?.cost ?? -1 };
}

/** The open menu's items (MENU_CLOSED when none is open). Reads only. */
export function readBuildMenu(ram: Uint8Array, cat: Catalogue | null): BuildMenuView {
  if (!menuOpen(ram)) return MENU_CLOSED;
  const building = ram[MENU_BUILDING];
  const items: MenuItem[] = [];
  for (let place = 0; place < MENU_PLACES; place++) {
    const item = itemOf(ram[MENU_ITEMS + place], place, building, cat);
    if (item) items.push(item);
  }
  const col = ram[MENU_COLUMN],
    row = ram[MENU_ROW];
  const highlight = col < 3 && row < 6 ? row * 3 + col : -1;
  const line = menuLine(ram);
  // The highlighted item's name and cost from the game's own line where it reads plainly.
  const lit = items.find((i) => i.place === highlight && i.kind === "build");
  const parsed = line.match(/^(.*?) (\d+) (-?\d+) (\d+)$/);
  if (lit && parsed && parsed[1].toLowerCase() === lit.name.toLowerCase()) lit.cost = Number(parsed[2]);
  return { open: true, building, buildingName: cat?.structures[building]?.name ?? `Building ${building}`, items, highlight, line };
}

export interface PlayerBuilding {
  /** The record's number. */
  number: number;
  type: number;
  name: string;
  /** The world pixel of its first square's middle (the grid's pixels, as the camera counts). */
  x: number;
  y: number;
  /** Building something now: the record being built is linked. */
  busy: boolean;
  /** For a construction yard with the menu closed: what it can build, worked out as the game does. */
  options: MenuItem[] | null;
}

/** True for a building type with a menu that builds (the ROM's flag, +$C bit 1). */
export function isFactory(rom: Uint8Array, cat: Catalogue, type: number): boolean {
  const at = cat.structureAt[type];
  return at !== undefined && (w16(rom, at + 0xc) & 2) !== 0;
}

/** The structures the house has (one bit a type), as the game counts them before it makes a yard's list ($FA2C). */
export function structuresBuilt(ram: Uint8Array, house: number): number {
  let bits = 0;
  for (let n = 0; n < BUILDING_COUNT; n++) {
    const at = BUILDINGS + n * BUILDING_BYTES;
    if (ram[at + 4] === 0 || ram[at + 8] !== house) continue;
    if (w16(ram, at + 4) & 4) continue;
    const type = ram[at + 2];
    if (type < 32) bits |= 1 << type;
  }
  if (bits & (1 << 4)) bits |= 1 << 3;
  return bits >>> 0;
}

/**
 * What the player's construction yard (record at `at`) can build, one bit a structure type, worked
 * out as the game's routine at $FE5C does it for a yard: each type needs the structures its record
 * names (+$1C) already built, a campaign at least its own (+$1A) less one, the house among those it
 * allows (+$32), and the yard upgraded to its level (+$21); a few types are never offered, or only
 * to some houses, and the large slab always is. A yard being upgraded offers slabs and walls only;
 * the palace and the starport go once the house's extra record says so.
 */
export function yardBuildable(ram: Uint8Array, rom: Uint8Array, cat: Catalogue, at: number): number {
  const house = ram[at + 8];
  const player = w16(ram, PLAYER_HOUSE);
  const built = structuresBuilt(ram, house);
  const campaign = s16(ram, CAMPAIGN);
  let mask = 0;
  for (let t = 0; t < STRUCTURE_TYPES; t++) {
    const info = cat.structureAt[t];
    let needCampaign = s16(rom, info + 0x1a);
    let needs = l32(rom, info + 0x1c);
    if (t === 7 && house === 0 && campaign >= 1) {
      needs &= ~(1 << 10);
      needCampaign = 2;
    }
    if ((built & needs) >>> 0 !== needs >>> 0 && house === player) continue;
    if (house !== 0 && t === 3) needCampaign = 2;
    if (t === 4 || t === 6) continue;
    if (t === 7 && player === 2) continue;
    if (campaign < needCampaign - 1) continue;
    if (((1 << house) & rom[info + 0x32]) === 0) continue;
    const level = (rom[info + 0x21] << 24) >> 24;
    if (level <= ram[at + 0x54] || house !== player) mask |= 1 << t;
  }
  mask |= 1 << 1;
  if (w16(ram, at + 6) & 0x100) return mask & 0x4002;
  if (mask & 0x0804) {
    const extra = l32(rom, HOUSE_EXTRA_TABLE + house * 4);
    if (extra >= 0xff0000) {
      const e = extra & 0xffff;
      if (ram[e + 2]) mask &= ~(1 << 2);
      if (ram[e + 0xb]) mask &= ~(1 << 11);
    }
  }
  return mask >>> 0;
}

/** The menu's items in its own order for a yard whose buildable types are `mask`: Exit, Repair, Stop, then each type. */
export function yardItems(mask: number, cat: Catalogue): MenuItem[] {
  const items: MenuItem[] = [
    { place: 0, kind: "exit", type: -1, name: "Exit", cost: -1 },
    { place: 1, kind: "fix", type: -1, name: "Repair", cost: -1 },
    { place: 2, kind: "stop", type: -1, name: "Stop", cost: -1 },
  ];
  for (let t = 0; t < STRUCTURE_TYPES && items.length < MENU_PLACES; t++) {
    if (mask & (1 << t))
      items.push({ place: items.length, kind: "build", type: t, name: cat.structures[t].name, cost: cat.structures[t].cost });
  }
  return items;
}

/** The player's buildings that build, with a yard's options worked out while no menu is open. Reads only. */
export function playerFactories(ram: Uint8Array, rom: Uint8Array, cat: Catalogue | null): PlayerBuilding[] {
  if (!cat) return [];
  const player = w16(ram, PLAYER_HOUSE);
  const out: PlayerBuilding[] = [];
  for (let n = 0; n < BUILDING_COUNT; n++) {
    const at = BUILDINGS + n * BUILDING_BYTES;
    if (ram[at + 4] === 0 || ram[at + 8] !== player) continue;
    const type = ram[at + 2];
    if (type >= STRUCTURE_TYPES || !isFactory(rom, cat, type)) continue;
    const options = type === YARD ? yardItems(yardBuildable(ram, rom, cat, at), cat) : null;
    out.push({
      number: n,
      type,
      name: cat.structures[type].name,
      x: (w16(ram, at + 0xc) >> 8) * 32 + 16,
      y: (w16(ram, at + 0xa) >> 8) * 32 + 16,
      busy: ram[at + 3] !== 0xff,
      options,
    });
  }
  return out;
}

const DIR = { Up: buttonMask("Up"), Down: buttonMask("Down"), Left: buttonMask("Left"), Right: buttonMask("Right") };
const A = buttonMask("A");

/** The direction to press to bring the highlight from `from` to `to` (places 0-17), or 0 when it is there. */
export function stepToward(from: number, to: number): number {
  const fc = from % 3,
    fr = Math.floor(from / 3),
    tc = to % 3,
    tr = Math.floor(to / 3);
  if (fr === tr) return fc === tc ? 0 : fc < tc ? DIR.Right : DIR.Left;
  if (fc !== 0) return DIR.Left;
  return fr < tr ? DIR.Down : DIR.Up;
}

/** Frames a press is held, then frames let go before the next: the menu takes a one-frame press but ignores presses for about 7 frames after the highlight moves. */
export const PRESS_FRAMES = 1;
export const GAP_FRAMES = 12;
/** Frames without the highlight moving before a choice is given up. */
export const STUCK_FRAMES = 90;

/**
 * Chooses one item of the open menu with the pad: `pad` once a frame with the live work RAM gives
 * the buttons to press. Gives way at once to any button the player holds.
 */
export class MenuChooser {
  private target: { place: number; code: number; name: string } | null = null;
  private wait = 0;
  private still = 0;
  private last = -1;
  note = "";
  /** Items chosen (A given on them). */
  chosen = 0;

  get busy(): boolean {
    return this.target !== null;
  }

  /** Aim at the item in `place`, whose menu byte is `code` (checked again before A). */
  choose(place: number, code: number, name: string): void {
    this.target = { place, code, name };
    this.wait = 0;
    this.still = 0;
    this.last = -1;
    this.note = "";
  }

  cancel(note = ""): void {
    this.target = null;
    this.note = note;
  }

  pad(ram: Uint8Array, held: { buttons: number; any: boolean }): number {
    const t = this.target;
    if (!t) return 0;
    if (held.buttons !== 0) {
      this.cancel("Stopped: you pressed a button.");
      return 0;
    }
    if (!menuOpen(ram)) {
      this.cancel("Stopped: the menu closed.");
      return 0;
    }
    if (ram[MENU_ITEMS + t.place] !== t.code) {
      this.cancel(`Not in this menu now: ${t.name}.`);
      return 0;
    }
    // Counted every frame, the waits included, so a menu that does not move gives up after STUCK_FRAMES.
    const at = ram[MENU_ROW] * 3 + ram[MENU_COLUMN];
    if (at === this.last) {
      if (++this.still > STUCK_FRAMES) {
        this.cancel(`Could not reach ${t.name}: the menu did not move.`);
        return 0;
      }
    } else {
      this.still = 0;
      this.last = at;
    }
    if (this.wait > 0) {
      this.wait--;
      return 0;
    }
    const dir = stepToward(at, t.place);
    this.wait = PRESS_FRAMES - 1 + GAP_FRAMES;
    if (dir) return dir;
    this.target = null;
    this.chosen++;
    this.note = `Chose ${t.name}.`;
    return A;
  }
}

/** Long: the building whose menu is open ($00FF4EB8 for record 0), set as the menu opens. */
export const MENU_RECORD = 0xc578;
/** Frames to wait for a building's menu to open after its tap (it took 35). */
export const OPEN_PATIENCE = 240;

/** What a Build button asks for: an item of the open menu, or a building's item with its menu closed (type -1: only open the menu). */
export type BuildAction =
  | { choose: { place: number; code: number; name: string } }
  | { open: { building: number; x: number; y: number; type: number; name: string } };

/** The record address $C578 holds for building record `n`. */
export const buildingRecord = (n: number) => (0xff0000 + BUILDINGS + n * BUILDING_BYTES) >>> 0;

/**
 * Carries out Build buttons. An item of the open menu: the pad only (MenuChooser). A building's item
 * with its menu closed: first its menu is opened the game's own way, by tap to select (the cursor
 * on the building and A, tapselect.ts, which writes the game's memory), and then the item is chosen
 * with the pad once the game's own list holds it. `between` once a frame between two frames with the
 * live machine; `pad` just after with the live work RAM.
 */
export class BuildRunner {
  readonly chooser = new MenuChooser();
  readonly selector = new TapSelector();
  private opening: { building: number; x: number; y: number; type: number; name: string; tapped: boolean; waited: number } | null = null;
  private buttons = 0;
  private ownNote = "";
  /** Menus opened for a button. */
  opened = 0;

  get busy(): boolean {
    return this.opening !== null || this.chooser.busy;
  }

  get note(): string {
    return this.ownNote || this.chooser.note;
  }

  ask(action: BuildAction): void {
    this.ownNote = "";
    if ("choose" in action) {
      this.opening = null;
      this.chooser.choose(action.choose.place, action.choose.code, action.choose.name);
      return;
    }
    this.chooser.cancel();
    this.opening = { ...action.open, tapped: false, waited: 0 };
  }

  cancel(): void {
    this.opening = null;
    this.selector.cancel();
    this.chooser.cancel();
    this.buttons = 0;
  }

  between(machine: Genesis): void {
    const o = this.opening;
    if (!o) return;
    const ram = machine.ram;
    if (menuOpen(ram) && l32(ram, MENU_RECORD) === buildingRecord(o.building)) {
      this.opening = null;
      this.selector.cancel();
      if (o.type < 0) {
        this.opened++;
        this.ownNote = `${o.name}'s menu is open.`;
        return;
      }
      let place = -1;
      for (let p = 0; p < MENU_PLACES; p++) if (ram[MENU_ITEMS + p] === o.type) place = p;
      if (place < 0) {
        this.ownNote = `The menu does not offer ${o.name} now.`;
        return;
      }
      this.opened++;
      this.chooser.choose(place, o.type, o.name);
      return;
    }
    if (!o.tapped) {
      // The building's first square, in the console's screen pixels from the camera drawn with.
      if (!this.selector.tap(machine, o.x - w16(ram, COPY_X), o.y - w16(ram, COPY_Y))) {
        this.opening = null;
        this.ownNote = this.selector.note || "Not now.";
        return;
      }
      o.tapped = true;
    }
    if (this.selector.waiting) this.buttons |= this.selector.pad(machine);
    else if (this.selector.note) {
      this.opening = null;
      this.ownNote = this.selector.note;
    } else if (++o.waited > OPEN_PATIENCE) {
      this.opening = null;
      this.ownNote = "The building's menu did not open.";
    }
  }

  pad(ram: Uint8Array, held: { buttons: number; any: boolean }): number {
    const b = this.buttons;
    this.buttons = 0;
    return b | this.chooser.pad(ram, held);
  }
}
