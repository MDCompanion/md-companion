// Party records use the layout in bot/read.ts. The window charset ends names with $FE.
// At +$16, bit 0 means poisoned. Bit 2, bit 6 for androids, or zero HP means down.
//
// The collision routine at $45A52 tests the leader's feet on a 16 × 16 grid. Each block
// combines four chunk flags into a handler index. Values 8–12 block movement and 1
// marks a transition. Drawing clears bit 14, so read flags from the chunk layout in RAM.
// On the field only 32 rows are resident. Sample a block while its row is in the band.
//
// Town and dungeon maps use 8 × 8 cells from the picture. Keep unreachable empty cells
// hidden so the void outside a dungeon stays dark. Field cells hold 16 × 16 blocks.
// Entering a location identifies its entrance on the field map.
//
// Each chest ($80A0 or white $81D4) carries its own flag number n at byte $3A.
// ROM $57638 tests bit 7 - (n & 7) of $F120 + (n >> 3). Open chests remain in the
// object list. See squidfeatures/ps4disasm, ps4.constants.asm and LoadTreasureChests.
//
// The US level routine at $3FD2–$404E indexes six-byte entries at $4074 by member.
// Each gives the first level and a pointer to 22-byte rows. The first long of row
// (level - first level) is the next threshold. Subtract experience at +$0A for NX.
// Level 99 has no next row. Locate the table from the routine at run time.
//
// Fighter_Enemy_1 starts four $40-byte slots at $4540. A nonzero first word marks
// a live slot. Its long at +$04 points into Enemy_Stats ($4200, stride $80).
// Enemy names end in $FF. Current and maximum HP are at +$0E and +$10.

import type { GameStyleView } from "../shared/gamestyle.ts";
import {
  facing,
  hpMaxOf,
  hpOf,
  inBattle,
  leaderX,
  leaderY,
  levelOf,
  MEMBERS,
  modeOf,
  partyOf,
  RECORD,
  RECORD_BYTES,
  routineOf,
  tpOf,
} from "./bot/read.ts";
import { Explored, viewCells } from "../shared/explored.ts";
import type { PS4More } from "./screen.ts";
import { decodeRuns, encodeRuns, Keeper } from "../shared/keptmap.ts";
import type { KeptRecord } from "../shared/keptmap.ts";
import { isMapMode, MapCopy, MODE_MAP, MODE_MAP_LOADING, ROUTINE_BATTLE_STARTING, ROUTINE_PLACE_NAME } from "./map.ts";
import { u16 as word } from "../shared/bytes.ts";
import { goalReader } from "./goals.ts";
import { shopPlace, shopView, type ShopView } from "./shop.ts";
import type { ListPlace } from "../shared/rowhelper.ts";

const TP_MAX_AT = 0x14;
/** The experience, a long (the public disassembly's `exp`). */
export const EXP_AT = 0x0a;
const STATUS_AT = 0x16;
const POISONED = 0x01;
const DEAD = 0x04;
const ANDROID_DEAD = 0x40;
/** The public disassembly's other status bits: paralysed, asleep (two bits), techniques sealed. */
const PARALYSED = 0x02;
const ASLEEP = 0x08 | 0x20;
const SEALED = 0x10;
const NAME_END = 0xfe;

/** Bit 14 of a chunk word: the collision flag (the game tests bit 6 of the word's high byte). */
export const COLLISION = 0x4000;
/** Byte: non-zero when the collision flags are read from the background layer's chunks. */
export const COLLISION_ON_BG = 0xec24;
/** The game tests the leader's feet: 16 pixels below its y. */
export const FEET = 16;
/** Pixels in one collision block. */
export const BLOCK = 16;

export interface MemberView {
  name: string;
  level: number;
  hp: number;
  hpMax: number;
  tp: number;
  tpMax: number;
  /** Experience still needed for the next level; null at the top level; absent when the ROM's table could not be read. */
  next?: number | null;
  poisoned: boolean;
  down: boolean;
  /** Other conditions the game's record holds (asleep, paralysed), as short words; absent when none are read. */
  conditions?: string[];
}

/** An enemy in battle: its name and hit points (0 once it is beaten). */
export interface EnemyView {
  name: string;
  hp: number;
  hpMax: number;
}

/** Enemy fighter records: four of $40 bytes; word 0 is non-zero while one is in use. */
const ENEMY_FIGHTERS = 0x4540;
const FIGHTER_BYTES = 0x40;
const ENEMY_SLOTS = 4;
/** The low word of the fighter's long pointer to its stats record (the high word is $FFFF). */
const FIGHTER_STATS_AT = 0x06;
const ENEMY_STATS = 0x4200;
const ENEMY_STATS_END = 0x4400;
const ENEMY_NAME_BYTES = 14;

/** The enemies of the battle under way, in the game's order. Pure; call only in battle. */
export function enemiesView(ram: Uint8Array): EnemyView[] {
  const out: EnemyView[] = [];
  for (let n = 0; n < ENEMY_SLOTS; n++) {
    const fighter = ENEMY_FIGHTERS + n * FIGHTER_BYTES;
    const stats = word(ram, fighter + FIGHTER_STATS_AT);
    if (word(ram, fighter) === 0 || stats < ENEMY_STATS || stats >= ENEMY_STATS_END) continue;
    let name = "";
    for (let i = 0; i < ENEMY_NAME_BYTES && ram[stats + i] !== 0xff && ram[stats + i] !== NAME_END; i++) name += letter(ram[stats + i]);
    // The game keeps hit points signed: a killing blow larger than what was left goes below zero, shown as 0.
    out.push({
      name: name.trim() || `Enemy ${out.length + 1}`,
      hp: Math.max(0, (word(ram, stats + 0x0e) << 16) >> 16),
      hpMax: word(ram, stats + 0x10),
    });
  }
  return out;
}

/** A place on the open field: where the party went into map `to`, in the field's cells. */
export interface FieldPlace {
  x: number;
  y: number;
  to: number;
}

/** A chest on a town or dungeon floor, in the map's cells (the cell its foot stands on, as for the party). */
export interface ChestMark {
  x: number;
  y: number;
  opened: boolean;
}

export interface AreaView {
  on: boolean;
  map: number;
  width: number;
  height: number;
  /** One character per cell, row by row: 0 unseen, 1 open, 2 blocked, 3 a way in or out (stairs, an entrance), 4 seen but whether it can be walked is not known, 5 seen and open but out of the party's reach (the black outside a building: the game marks it as it marks floor). */
  cells: string;
  /** The cell the leader's feet are on. */
  party: { x: number; y: number; facing: number } | null;
  /** True on the open field, where a cell is a 16 x 16 block; false on a town or dungeon floor (8 x 8). */
  field: boolean;
  /** Pixels of the map in one cell: 8, or 16 on the open field. */
  cellPixels: number;
  /** Towns and dungeons entered from this open field (empty elsewhere). */
  places: FieldPlace[];
  /** The chests whose cell has been seen (towns and dungeon floors; absent where none are read). */
  chests?: ChestMark[];
  /** Every chest of this map, seen or not, and how many of them are open (absent when the map has none). */
  chestCount?: { opened: number; total: number };
}

const AREA_OFF: AreaView = { on: false, map: -1, width: 0, height: 0, cells: "", party: null, field: false, cellPixels: 8, places: [] };

/** One byte of the window charset, or a space when it is not a letter, digit or mark. */
export function letter(b: number): string {
  if (b >= 1 && b <= 26) return String.fromCharCode(64 + b);
  if (b >= 57 && b <= 82) return String.fromCharCode(96 + (b - 56));
  if (b >= 27 && b <= 36) return String.fromCharCode(48 + (b - 27));
  if (b === 0x31) return "-";
  if (b === 0x53) return ".";
  if (b === 0x54) return "'";
  return " ";
}

export function memberName(ram: Uint8Array, id: number): string {
  const base = RECORD + id * RECORD_BYTES;
  let name = "";
  for (let i = 0; i < 7; i++) {
    const b = ram[base + i];
    if (b === NAME_END) break;
    name += letter(b);
  }
  const trimmed = name.trim();
  return trimmed || String(id);
}

/** Experience still needed for the next level of member `id`: null at the top level, undefined when unknown. */
export type NextLevel = (id: number, level: number, exp: number) => number | null | undefined;

/**
 * The level-up routine's middle (US ROM $3FEA): adda.w d1,a1; moveq #0,d0; move.b (a0),d0;
 * lsl.w #7,d0; lea ($F500).w,a0; adda.w d0,a0; move.w 8(a0),d0; cmpi.w #top,d0. The `lea (pc)` just
 * before it gives the table of first levels and row pointers; the cmpi gives the top level.
 */
const LEVEL_UP_CODE = [
  0xd2, 0xc1, 0x70, 0x00, 0x10, 0x10, 0xef, 0x48, 0x41, 0xf8, 0xf5, 0x00, 0xd0, 0xc0, 0x30, 0x28, 0x00, 0x08, 0x0c, 0x40,
];
/** Bytes in one level row: the experience long, then what the level adds. */
const LEVEL_ROW = 22;

/** The game's own level table, read from this ROM; null when its routine is not found. */
export function nextLevelReader(rom: Uint8Array | null | undefined): NextLevel | null {
  if (!rom) return null;
  const romWord = (at: number) => (rom[at] << 8) | rom[at + 1];
  const romLong = (at: number) => ((romWord(at) << 16) | romWord(at + 2)) >>> 0;
  let at = -1;
  for (let i = 4; i + LEVEL_UP_CODE.length + 2 <= rom.length; i += 2) {
    if (rom[i] !== LEVEL_UP_CODE[0] || rom[i + 1] !== LEVEL_UP_CODE[1]) continue;
    if (LEVEL_UP_CODE.every((b, j) => rom[i + j] === b) && romWord(i - 4) === 0x43fa) {
      at = i;
      break;
    }
  }
  if (at < 0) return null;
  const table = at - 2 + ((romWord(at - 2) << 16) >> 16);
  const top = romWord(at + LEVEL_UP_CODE.length);
  return (id, level, exp) => {
    if (id < 0 || id >= MEMBERS) return undefined;
    if (level >= top) return null;
    const first = romWord(table + id * 6);
    const row = romLong(table + id * 6 + 2) + (level - first) * LEVEL_ROW;
    if (level < first || row + 4 > rom.length) return undefined;
    return Math.max(0, romLong(row) - exp);
  };
}

/** The party, in party order, from one work-RAM snapshot; `next` (from nextLevelReader) adds the experience still needed. */
export function partyView(ram: Uint8Array, next: NextLevel | null = null): MemberView[] {
  const ids = partyOf(ram);
  const hp = hpOf(ram);
  const hpMax = hpMaxOf(ram);
  const tp = tpOf(ram);
  const level = levelOf(ram);
  return ids.map((id, i) => {
    const base = RECORD + id * RECORD_BYTES;
    const status = ram[base + STATUS_AT];
    return {
      name: memberName(ram, id),
      level: level[i],
      hp: hp[i],
      hpMax: hpMax[i],
      tp: tp[i],
      tpMax: word(ram, base + TP_MAX_AT),
      ...(next ? { next: next(id, level[i], ((word(ram, base + EXP_AT) << 16) | word(ram, base + EXP_AT + 2)) >>> 0) } : {}),
      poisoned: (status & POISONED) !== 0,
      down: hp[i] === 0 || (status & (DEAD | ANDROID_DEAD)) !== 0,
      ...conditionsOf(status),
    };
  });
}

function conditionsOf(status: number): { conditions?: string[] } {
  const conditions = [status & PARALYSED ? "paralysed" : "", status & ASLEEP ? "asleep" : "", status & SEALED ? "sealed" : ""].filter(
    Boolean,
  );
  return conditions.length ? { conditions } : {};
}

/** The object table (sprites.ts): 64 records of 64 bytes. */
const OBJECTS = 0xc000;
const OBJECT_BYTES = 0x40;
const OBJECT_COUNT = 64;
/** An object's kind (its first word, the high bit set while it is live): a chest. */
export const CHEST_KIND = 0x80a0;
/** The white chest: the same chest record and flags, another picture. */
export const WHITE_CHEST_KIND = 0x81d4;
const OBJECT_HIDDEN = 0x02;
const OBJECT_X = 0x30;
const OBJECT_Y = 0x34;
/** Byte of a chest's record: its number in the chest flags (the public disassembly's chest_flag). */
export const CHEST_FLAG_AT = 0x3a;
/** The chest flags: one bit per chest number, the first number in the top bit of the first byte. */
export const CHEST_FLAGS = 0xf120;

/** True when chest number `n` has been opened, by the game's own test. */
export const chestOpened = (ram: Uint8Array, n: number): boolean => ((ram[CHEST_FLAGS + ((n & 0xff) >> 3)] >> (7 - (n & 7))) & 1) !== 0;

/** A chest on a town or dungeon floor in game pixels, distinguishing regular and white chests. */
export interface ChestDetail {
  x: number;
  y: number;
  opened: boolean;
  white: boolean;
}

/** Every chest in the object table with pixel foot coordinates, open state, and white-chest flag. */
export function chestDetailsOf(ram: Uint8Array): ChestDetail[] {
  const out: ChestDetail[] = [];
  for (let n = 0; n < OBJECT_COUNT; n++) {
    const o = OBJECTS + n * OBJECT_BYTES;
    const kind = word(ram, o);
    if ((kind !== CHEST_KIND && kind !== WHITE_CHEST_KIND) || ram[o + 2] & OBJECT_HIDDEN) continue;
    out.push({
      x: (word(ram, o + OBJECT_X) << 16) >> 16,
      y: ((word(ram, o + OBJECT_Y) << 16) >> 16) + FEET,
      opened: chestOpened(ram, ram[o + CHEST_FLAG_AT]),
      white: kind === WHITE_CHEST_KIND,
    });
  }
  return out;
}

/**
 * The chests of the map in play whose foot is inside its `width` x `height` pixels (the panel's and
 * the art map's one rule). Read in free play only: while a map loads, the table may still hold the
 * last map's, so `held` (the last list and its map) is kept, or emptied for a new map.
 */
export function chestsInPlay(
  held: { map: number; all: ChestDetail[] },
  ram: Uint8Array,
  mode: number,
  map: number,
  width: number,
  height: number,
): ChestDetail[] {
  if (mode === MODE_MAP || held.map !== map) {
    held.map = map;
    held.all = mode !== MODE_MAP ? [] : chestDetailsOf(ram).filter((c) => c.x >= 0 && c.y >= 0 && c.x < width && c.y < height);
  }
  return held.all;
}

/** Every chest in the object table: where its foot stands, in pixels, and whether it is open. */
export function chestsOf(ram: Uint8Array): { x: number; y: number; opened: boolean }[] {
  return chestDetailsOf(ram).map(({ x, y, opened }) => ({ x, y, opened }));
}

/** The layer whose chunk words carry the collision flags: 1 (background) or 0 (foreground). */
export const collisionLayer = (ram: Uint8Array): number => (ram[COLLISION_ON_BG] !== 0 ? 1 : 0);

/**
 * The game's own four-bit value for block (bx, by) of 16 x 16 pixels: bit 0 when the top-left
 * word has bit 14, bit 1 the top-right, bit 2 the bottom-left, bit 3 the bottom-right ($45B06).
 */
export function blockMask(copy: MapCopy, layer: number, bx: number, by: number): number {
  const x = bx << 1;
  const y = by << 1;
  return (
    (copy.rawWord(layer, x, y) & COLLISION ? 1 : 0) |
    (copy.rawWord(layer, x + 1, y) & COLLISION ? 2 : 0) |
    (copy.rawWord(layer, x, y + 1) & COLLISION ? 4 : 0) |
    (copy.rawWord(layer, x + 1, y + 1) & COLLISION ? 8 : 0)
  );
}

/**
 * What the walking code does with a block's value (its table of sixteen handlers at $45D72): 8 to
 * 12 stop the party; 1 is a way in or out (the stairs on a floor, a town's or a dungeon's
 * entrance on the open field: the handler lets the party on and a step off it starts the change
 * of map); the rest are open. (A second table, used when bit 0 of $ECE1 is set, stops nothing.)
 */
export const isClosed = (mask: number): boolean => mask >= 8 && mask <= 12;
export const isWay = (mask: number): boolean => mask === 1;

/** One open field's blocks: 0 not seen, 1 open, 2 closed, 3 a way in. */
const DIGITS = ["0", "1", "2", "3"];

class FieldRecord {
  readonly blocks: Uint8Array;
  readonly places: FieldPlace[] = [];
  readonly width: number;
  readonly height: number;
  version = 0;
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.blocks = new Uint8Array(width * height);
  }
}

/** True when more than half of two layout bands differ: another map's band, not the same one scrolled. */
function mostlyOther(a: Uint8Array, b: Uint8Array): boolean {
  let differ = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) differ++;
  return differ * 2 > a.length;
}

/** The largest side, in blocks, of an open field that a kept record is read back at (the field has 256). */
const MAX_FIELD_SIDE = 512;

/** What an area book keeps: see `AreaBook.keep`. */
export interface KeptAreas {
  explored: string;
  fields: Record<number, { width: number; height: number; blocks: number[]; places: FieldPlace[] }>;
}

/** The town, dungeon floor or open field, filled in as the console's picture shows it. */
export class AreaBook {
  private explored = new Explored();
  /** The console's saved mask limits the shared atlas without throwing away data from later saves. */
  private mask: Explored | null = null;
  restoreExploration(text: string): void {
    this.mask = Explored.decode(text);
    this.last = AREA_OFF;
    this.lastField = this.fieldBand = null;
    this.leaving = false;
    this.fieldText.map = this.chestHeld.map = -1;
    this.chestHeld.all = [];
  }
  private readonly copy = new MapCopy();
  private fields = new Map<number, FieldRecord>();
  /** Rises whenever what has been seen changes (a block, a place): the record is kept when it has moved on. */
  edits = 0;
  private last: AreaView = AREA_OFF;
  /** The open field the party was last seen on, and its block there, for learning places. */
  private lastField: { map: number; x: number; y: number } | null = null;
  /**
   * True once the game was seen leaving that field (the map word changed under the field's layout,
   * or a map was loading). A jump straight from free play on the field to another map is a saved
   * position being loaded, not a way in: no place is learned from it.
   */
  private leaving = false;
  /** The chests of the town or dungeon floor last read in free play, and its map number. */
  private readonly chestHeld = { map: -1, all: [] as ChestDetail[] };
  /** The field's layout band when it was last read: the other open field, of the same size, loads another. */
  private fieldBand: Uint8Array | null = null;
  /** The last field view's text, kept while nothing changed (the string is 64 K characters). */
  private fieldText = { map: -1, version: -1, cells: "" };

  observe(ram: Uint8Array): AreaView {
    this.copy.take(ram);
    const map = this.copy.map;
    if (!isMapMode(this.copy.mode)) return this.last.map >= 0 ? this.last : { ...AREA_OFF, map };
    if (this.copy.mode !== MODE_MAP) this.leaving = true;
    const layer = this.copy.layers[0];
    if (layer.columns * layer.rows > layer.layout.length) return this.observeField(ram, map);
    if (!this.copy.valid) return { ...AREA_OFF, map };
    this.learnPlace(map);
    const width = layer.columns << 2;
    const height = layer.rows << 2;
    const seen = viewCells(layer.cameraX, layer.cameraY, width, height);
    if (seen && this.explored.mark(map, width, height, seen)) this.edits++;
    if (seen) this.mask?.mark(map, width, height, seen);
    const grid = (this.mask ?? this.explored).grid(map);
    // Blocks: closed by the game's test, then open ones the party can walk to from its own block.
    const bw = layer.columns << 1;
    const bh = layer.rows << 1;
    const cl = collisionLayer(ram);
    const closed = new Uint8Array(bw * bh);
    const way = new Uint8Array(bw * bh);
    for (let by = 0; by < bh; by++)
      for (let bx = 0; bx < bw; bx++) {
        const mask = blockMask(this.copy, cl, bx, by);
        closed[by * bw + bx] = isClosed(mask) ? 1 : 0;
        way[by * bw + bx] = isWay(mask) ? 1 : 0;
      }
    const px = leaderX(ram);
    const py = leaderY(ram) + FEET;
    const reach = reachable(closed, bw, bh, Math.floor(px / BLOCK), Math.floor(py / BLOCK));
    const cells = new Array<string>(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const i = y * width + x;
        const b = (y >> 1) * bw + (x >> 1);
        if (!grid || !grid.cells[i]) cells[i] = "0";
        else if (closed[b]) cells[i] = "2";
        else if (reach && !reach[b]) cells[i] = "5";
        else cells[i] = way[b] ? "3" : "1";
      }
    }
    const cx = Math.floor(px / 8);
    const cy = Math.floor(py / 8);
    const party = cx >= 0 && cy >= 0 && cx < width && cy < height ? { x: cx, y: cy, facing: facing(ram) } : null;
    const all = chestsInPlay(this.chestHeld, ram, this.copy.mode, map, width * 8, height * 8).map((c) => ({
      x: Math.floor(c.x / 8),
      y: Math.floor(c.y / 8),
      opened: c.opened,
    }));
    const chests = all.filter((c) => !!grid && grid.cells[c.y * width + c.x] !== 0);
    const chestCount = all.length ? { opened: all.filter((c) => c.opened).length, total: all.length } : undefined;
    this.last = {
      on: true,
      map,
      width,
      height,
      cells: cells.join(""),
      party,
      field: false,
      cellPixels: 8,
      places: [],
      chests,
      ...(chestCount ? { chestCount } : {}),
    };
    return this.last;
  }

  /** The open field: blocks recorded while on screen, the party's block, and places entered. */
  private observeField(ram: Uint8Array, map: number): AreaView {
    const layer = this.copy.layers[0];
    const width = layer.columns << 1;
    const height = layer.rows << 1;
    // The game changes the map word a little before it loads the new map: the same field's layout
    // under another map's number is the way out of the field, not a second field. (The other open
    // field has the same size but its own layout; a scroll on the way out changes only a few rows.)
    if (
      this.last.field &&
      this.last.map !== map &&
      this.last.width === width &&
      this.last.height === height &&
      this.fieldBand &&
      !mostlyOther(layer.layout, this.fieldBand)
    ) {
      this.leaving = true;
      return this.last;
    }
    let rec = this.fields.get(map);
    if (!rec || rec.width !== width || rec.height !== height) this.fields.set(map, (rec = new FieldRecord(width, height)));
    const px = leaderX(ram);
    const py = leaderY(ram) + FEET;
    const bx = Math.floor(px / BLOCK);
    const by = Math.floor(py / BLOCK);
    const inside = bx >= 0 && by >= 0 && bx < width && by < height;
    // Only in free play on the map: while a map loads or a battle starts, the band may not hold the picture's rows.
    if (this.copy.mode === MODE_MAP && this.copy.routine !== ROUTINE_BATTLE_STARTING) {
      const seen = viewCells(layer.cameraX, layer.cameraY, layer.columns << 2, layer.rows << 2);
      const r = {
        x0: Math.max(0, Math.floor(layer.cameraX / BLOCK)),
        y0: Math.max(0, Math.floor(layer.cameraY / BLOCK)),
        x1: Math.min(width - 1, Math.floor((layer.cameraX + 319) / BLOCK)),
        y1: Math.min(height - 1, Math.floor((layer.cameraY + 223) / BLOCK)),
      };
      if (seen && r.x0 <= r.x1 && r.y0 <= r.y1) {
        const cl = collisionLayer(ram);
        let added = 0;
        for (let y = r.y0; y <= r.y1; y++) {
          for (let x = r.x0; x <= r.x1; x++) {
            const mask = blockMask(this.copy, cl, x, y);
            const v = isClosed(mask) ? 2 : isWay(mask) ? 3 : 1;
            const i = y * width + x;
            if (rec.blocks[i] !== v) {
              rec.blocks[i] = v;
              added++;
            }
          }
        }
        if (added) {
          rec.version++;
          this.edits++;
        }
        if (this.explored.mark(map, layer.columns << 2, layer.rows << 2, seen)) this.edits++;
        if (this.mask?.mark(map, layer.columns << 2, layer.rows << 2, seen)) this.fieldText.map = -1;
      }
      if (inside) {
        this.lastField = { map, x: bx, y: by };
        this.leaving = false;
      }
    }
    if (this.fieldText.map !== map || this.fieldText.version !== rec.version) {
      let text = "";
      for (let i = 0; i < rec.blocks.length; i++) {
        const x = (i % width) * 2;
        const y = Math.floor(i / width) * 2;
        const seen =
          !this.mask ||
          this.mask.has(map, x, y) ||
          this.mask.has(map, x + 1, y) ||
          this.mask.has(map, x, y + 1) ||
          this.mask.has(map, x + 1, y + 1);
        text += seen ? (DIGITS[rec.blocks[i]] ?? "0") : "0";
      }
      this.fieldText = { map, version: rec.version, cells: text };
    }
    const party = inside ? { x: bx, y: by, facing: facing(ram) } : null;
    if (this.fieldBand && this.fieldBand.length === layer.layout.length) this.fieldBand.set(layer.layout);
    else this.fieldBand = layer.layout.slice();
    this.last = {
      on: true,
      map,
      width,
      height,
      cells: this.fieldText.cells,
      party,
      field: true,
      cellPixels: BLOCK,
      places: rec.places
        .filter((p) => !this.mask || (this.mask.count(p.to) && this.fieldText.cells[p.y * width + p.x] !== "0"))
        .map((p) => ({ ...p })),
    };
    return this.last;
  }

  /** On a map that fits in memory: if the party came here from the open field, that spot is a place. */
  private learnPlace(map: number): void {
    const from = this.lastField;
    if (!from) return;
    this.lastField = null;
    const left = this.leaving;
    this.leaving = false;
    const rec = this.fields.get(from.map);
    if (!rec || !left) return;
    if (rec.places.some((p) => p.to === map && Math.abs(p.x - from.x) <= 2 && Math.abs(p.y - from.y) <= 2)) return;
    rec.places.push({ x: from.x, y: from.y, to: map });
    rec.version++;
    this.edits++;
  }

  /** What has been seen, as numbers only: the cells of towns and floors, and each open field's blocks and places. */
  keep(): KeptAreas {
    const fields: KeptAreas["fields"] = {};
    for (const [map, rec] of this.fields)
      fields[map] = { width: rec.width, height: rec.height, blocks: encodeRuns(rec.blocks), places: rec.places.map((p) => ({ ...p })) };
    return { explored: this.explored.encode(), fields };
  }

  /** Takes back what `keep` gave; anything unreadable is left out. */
  restore(kept: unknown): void {
    if (!kept || typeof kept !== "object") return;
    const k = kept as Partial<KeptAreas>;
    this.explored = Explored.decode(typeof k.explored === "string" ? k.explored : null);
    this.fields = new Map();
    if (k.fields && typeof k.fields === "object") {
      for (const [key, f] of Object.entries(k.fields)) {
        const map = Number(key);
        if (!Number.isInteger(map) || map < 0 || !f || typeof f !== "object") continue;
        const { width, height } = f;
        if (
          !Number.isInteger(width) ||
          !Number.isInteger(height) ||
          width < 1 ||
          height < 1 ||
          width > MAX_FIELD_SIDE ||
          height > MAX_FIELD_SIDE
        )
          continue;
        const blocks = decodeRuns(f.blocks, width * height, 3);
        if (!blocks) continue;
        const rec = new FieldRecord(width, height);
        rec.blocks.set(blocks);
        if (Array.isArray(f.places)) {
          for (const p of f.places) {
            if (
              p &&
              Number.isInteger(p.x) &&
              Number.isInteger(p.y) &&
              Number.isInteger(p.to) &&
              p.x >= 0 &&
              p.y >= 0 &&
              p.x < width &&
              p.y < height
            )
              rec.places.push({ x: p.x, y: p.y, to: p.to });
          }
        }
        this.fields.set(map, rec);
      }
    }
    this.fieldText = { map: -1, version: -1, cells: "" };
    this.edits++;
  }
}

/**
 * The open blocks the party can walk to from block (sx, sy), four ways, without wrapping; null
 * when the start is not an open block on the map (then nothing is ruled out).
 */
export function reachable(closed: Uint8Array, width: number, height: number, sx: number, sy: number): Uint8Array | null {
  if (sx < 0 || sy < 0 || sx >= width || sy >= height || closed[sy * width + sx]) return null;
  const seen = new Uint8Array(width * height);
  const stack = [sy * width + sx];
  seen[stack[0]] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % width;
    const step = (j: number) => {
      if (!seen[j] && !closed[j]) {
        seen[j] = 1;
        stack.push(j);
      }
    };
    if (x > 0) step(i - 1);
    if (x < width - 1) step(i + 1);
    if (i >= width) step(i - width);
    if (i < width * (height - 1)) step(i + width);
  }
  return seen;
}

/**
 * What the game is doing, for following the game: "battle" while a battle starts or is fought (the
 * route bot's test, bot/read.ts), "walking" on a map screen while the player has control (mode 12,
 * routine 0, menus open or not), "other" for everything else (scenes, the title, a map loading).
 */
export type Scene = "battle" | "walking" | "other";

export function sceneOf(ram: Uint8Array): Scene {
  if (inBattle(ram)) return "battle";
  if (modeOf(ram) === MODE_MAP && routineOf(ram) === 0) return "walking";
  return "other";
}

/** Map drawing option: the game's own tile art (default) or the simple block map. */
export type MapStyle = "art" | "simple";
/** Unexplored areas option on the art map: shown, or hidden (covered in Phantasy Star IV, darkened in II and III). */
export type UnexploredMode = "shown" | "hidden";

/** Lightweight metadata for the game-art map panel (picture bytes live in PanelStore). */
export interface ArtPanelView {
  on: boolean;
  key: string;
  width: number;
  height: number;
  storeKey: string;
  storeReady: boolean;
  party: { x: number; y: number; angle: number } | null;
  screen: { x: number; y: number; width: number; height: number; pixelAspect?: number } | null;
  chests: ChestDetail[];
  places: FieldPlace[];
}

/** Everything the two panels draw, from one snapshot: JSON-safe, so it crosses a channel as it is. */
export interface PanelViews {
  shop?: ShopView;
  /** The highlighted row of the open shop list and its window, in pixels of the console's picture. */
  shopPlace?: ListPlace;
  party: MemberView[];
  area: AreaView;
  scene: Scene;
  /** In battle (mode 16 or 20) the enemies; absent out of battle. The party panel then shows the compact battle view. */
  enemies?: EnemyView[];
  art?: ArtPanelView;
  mapStyle?: MapStyle;
  unexplored?: UnexploredMode;
  /** True while a map loads (mode 8, then its place-name window): the map panel says "Loading" until the map is drawn. */
  loading?: boolean;
  /** Outside battle (walking or a menu), with a ROM whose Talk table is found: what to do next (goals.ts). */
  goal?: string;
  /**
   * The game's window font and colours once read from the console, for "Second screen theme: Game"
   * (gamestyle.ts).
   */
  gameStyle?: GameStyleView | null;
  /** What Phantasy Star IV's own panels show beyond the shared ones (screen.ts). Absent in the other games. */
  more?: PS4More | null;
}

/**
 * A fresh observer for one game page: each snapshot gives the party and the area map. The Node
 * host (host.ts) and the page host (packages/standalone/pagehost.ts) both use it; with the ROM,
 * each member also carries the experience still needed for the next level. Given a kept record,
 * what has been seen is taken back from it at the start and kept as it grows, and `flush` keeps
 * what is not yet kept (the game page is closing).
 */
export function panelViews(
  rom: Uint8Array | null = null,
  record: KeptRecord | null = null,
): ((ram: Uint8Array) => PanelViews) & { flush(): void; restoreExploration(text: string): void } {
  const book = new AreaBook();
  const next = nextLevelReader(rom);
  const goal = goalReader(rom);
  if (record) book.restore(record.kept);
  const keeper = record
    ? new Keeper(
        record,
        () => book.edits,
        () => book.keep(),
      )
    : null;
  const observe = (ram: Uint8Array): PanelViews => {
    const scene = sceneOf(ram);
    const views: PanelViews = { party: partyView(ram, next), area: book.observe(ram), scene };
    const shop = shopView(ram, rom);
    if (shop) views.shop = shop;
    const place = shop ? shopPlace(ram, rom) : null;
    if (place) views.shopPlace = place;
    // While the battle is only starting (map mode, routine 20) the enemy records still hold the last battle's.
    if (scene === "battle") views.enemies = modeOf(ram) === MODE_MAP ? [] : enemiesView(ram);
    // Shown in a menu too (the Start menu), not in battle.
    if (scene !== "battle" && goal) views.goal = goal(ram);
    const mode = modeOf(ram);
    if (mode === MODE_MAP_LOADING || (mode === MODE_MAP && routineOf(ram) === ROUTINE_PLACE_NAME)) views.loading = true;
    keeper?.tick();
    return views;
  };
  return Object.assign(observe, { flush: () => keeper?.flush(), restoreExploration: (text: string) => book.restoreExploration(text) });
}
