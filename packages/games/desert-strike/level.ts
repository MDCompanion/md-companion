// The Strike games' level map, read from the ROM (Desert Strike, and Jungle Strike by the same
// method). Pure.
//
// How this was found: by watching which code writes the terrain plane ($B648 for words, $BDCE for
// bytes) and following its registers back to the tables in the ROM. The terrain is not
// packed. A campaign's level header (a long per campaign in a list in the ROM) gives the number of
// pieces (+0), how many across and down (+2, +4) and where they lie: in Desert Strike, at +$62, a long
// to a table of 16 bytes a piece, the piece's header (long) and its rectangle in cells, top first (y0,
// x0, y1, x1); in Jungle Strike, at +$5C, a long to a grid of piece longs, row by row, with the
// level's height and width in cells at +$C and +$E (height first, as everywhere in these games). A
// piece header gives its width and height in cells (+0, +2), its cell format (+$10: 2 words, $1A
// bytes) and a long to its cells (+$16). A word cell plus the game's tile base is the plane's
// name-table entry. A byte-coded piece starts with an attribute word; a byte 0 is the plain entry $34,
// any other is (byte & $3F) plus that word plus $34, bit 7 flipping it upside down and bit 6 sideways
// (the game's own copy loop, Desert Strike $BDCE).
//
// Jungle Strike's terrain is not at one tile base: its copy loop ($3F902) takes the base as the
// structures' does (objects.ts): the piece header's +4 picks a tile set from the list whose
// address is the long at $FF2982, and the base is the set's first tile in video memory (a word of
// work RAM while it is loaded, 0 while not) plus the header's word at +$1E; a byte piece adds its
// attribute word, and a byte 0 is entry 1. So the level depends on which sets are loaded where:
// LevelCache makes it again when that changes, and a piece whose set is not loaded is left empty.
// Desert Strike's terrain has the same rule, easy to miss because its pieces' +$1E are 0 and its sets
// lie at the same places at every campaign's start (the land's set fixed at $34, the sea's at $333):
// the sea's set is loaded on demand (its place is the word at $FF1D8A), and after a flight inland it
// comes back somewhere else ($330 seen), so every sea cell is then three tiles off a level read with
// one base. The tiles of a set are in the ROM (the set record's long at +$1A, packed: a count, then
// for each tile a mask of 16 bits, low bit first, a word following for each set bit and the previous
// tile's word for each clear one), and the level's four palette lines are at the long at +$46 of its
// header: the map panel's colours come from those (levelColours).
//
// The plane holds the level modulo 512 pixels: world cell (x, y) is plane cell (x & 63, y & 63).
// Two camera words follow the picture's x and y; the world position at the console's top-left is
// camera + offset, made exact by the plane's scroll (worldOrigin).
// Small pieces the game copies over the terrain as play goes on (headers such as $4F0BE) are not in
// the table and are not drawn here.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { ObjectFacts } from "./objects.ts";
import type { PauseFacts } from "./pause.ts";
import type { SpriteFacts } from "./sprites.ts";
import { s16 as signedWord, u16 as word, u32 as long } from "../shared/bytes.ts";
export { signedWord };

export interface StrikeFacts {
  /** ROM: a long per campaign, the level header. */
  levelList: number;
  /**
   * How the header places its pieces. "table" (Desert Strike): +$62 holds a long to 16-byte
   * records (piece, y0, x0, y1, x1). "grid" (Jungle Strike): +$5C holds a long to a grid of piece
   * longs, row by row, and +$C and +$E give the level's height and width in cells.
   */
  layout: "table" | "grid";
  /** Byte-coded pieces: the entry for a byte 0, and what is added to the others (null: not known, left empty). */
  byteZero: number;
  byteAdd: number | null;
  /** How many campaigns that list holds. */
  campaigns: number;
  /** RAM (offset in work RAM): the campaign number, a word. */
  campaign: number;
  /** Added to each word cell to make the name-table entry. */
  wordBase: number;
  /**
   * RAM: the camera words that follow the world's x and y. (In Desert Strike the word at
   * $FF1A92 moves with the picture sideways and $FF1A90 up and down.)
   */
  cameraX: number;
  cameraY: number;
  /**
   * World pixel at the console's top-left = camera + offset, give or take less than 256 pixels
   * (the plane's scroll makes it exact).
   */
  offsetX: number;
  offsetY: number;
  /** The plane that holds the terrain: 0 plane A, 1 plane B. */
  layer: number;
  /** Where the game keeps its objects (objects.ts), for a game whose records are known. */
  objects?: ObjectFacts;
  /**
   * Terrain tile bases from the game's tile-set list, as for the structures (Jungle Strike): the
   * offset in work RAM of the long that points at the list, and the base of a set that is always
   * loaded. Without it, `wordBase` and `byteAdd`. Where a game gives both (Desert Strike),
   * `wordBase` and `byteAdd` are where the sets lie at a campaign's start: the level read without
   * work RAM uses them (the map panel, which needs each cell's palette line and not its tile).
   */
  sets?: { list: number; fixed: number };
  /** Offset in the level header of the long to its four palette lines (for the map's colours). */
  palette?: number;
  /**
   * Where the palette is not in the header (Desert Strike, the code at $7B5A): two lists of longs
   * in the ROM, picked by a word of work RAM: `full` to the four lines, `first` to the line that
   * then replaces the first of them. For the map's picture in the game's art (artlevel.ts).
   */
  paletteLists?: { full: number; first: number; index: number };
  /**
   * The helicopter, for the map's arrow. `pointer`: RAM, a long to the helicopter's object (0
   * before the first flight). `record`: offset in that object of the long to its position record:
   * +0 x and +4 y of the ground point under it in world pixels, +8 its height, +$C its facing, each
   * a long with the whole part in the high word. `turn`: how many of the facing's units make a full
   * turn; the facing is 0 flying east and grows turning clockwise, and is not kept within one turn.
   * `parked`: while the word at `stateAt` equals `state` (before take-off on the frigate), the game
   * shifts the position record by `(-dx, -dy)` each tick as the word at `timer` counts down from
   * `period` to 0 and then wraps it back; undoing `(period - timer) * (dx, dy)` holds the arrow still.
   * `sailing`: the state after take-off while the ship sails away. The helicopter is no longer
   * shifted but the ship is, and the next wrap still moves both; until that wrap the same undoing
   * keeps the arrow in the ship's frame, so it leaves the ship's picture smoothly, not by a jump.
   */
  helicopter?: {
    pointer: number;
    record: number;
    turn: number;
    parked?: { stateAt: number; state: number; sailing?: number; timer: number; period: number; dx: number; dy: number };
  };
  /** Where the game keeps its live objects and draws their sprites (sprites.ts), for the far ones in the wide view's margins. */
  sprites?: SpriteFacts;
  /** What the game's own pause screen reads (pause.ts): ammunition, live armour, score, the missions' states. */
  pause?: PauseFacts;
}

export interface StrikeLevel {
  campaign: number;
  /** Size in cells. */
  width: number;
  height: number;
  /** One name-table entry a cell, row by row; -1 where no piece lies. */
  cells: Int32Array;
  /** 1 where the cell comes from a word-format piece (in Desert Strike the sea and the coast). */
  words: Uint8Array;
}

/** Where each piece lies: its header and its top-left cell, and the level's size in cells. */
export function placements(
  rom: Uint8Array,
  facts: StrikeFacts,
  header: number,
): { width: number; height: number; list: [number, number, number][] } | null {
  const list: [number, number, number][] = [];
  if (facts.layout === "table") {
    const pieces = word(rom, header);
    const across = word(rom, header + 2);
    const down = word(rom, header + 4);
    if (pieces === 0 || pieces > 256 || across * down !== pieces) return null;
    const table = long(rom, header + 0x62);
    if (table < 0x200 || table + pieces * 16 > rom.length) return null;
    // Each record gives its rectangle top first: y0, x0, y1, x1 (the game keeps y before x).
    for (let i = 0; i < pieces; i++) list.push([long(rom, table + i * 16), word(rom, table + i * 16 + 6), word(rom, table + i * 16 + 4)]);
    return { width: across * 64, height: down * 64, list };
  }
  const height = word(rom, header + 0xc);
  const width = word(rom, header + 0xe);
  const grid = long(rom, header + 0x5c);
  if (width === 0 || height === 0 || width > 1024 || height > 1024 || grid < 0x200 || grid + 4 > rom.length) return null;
  const first = long(rom, grid);
  if (first < 0x200 || first + 4 > rom.length) return null;
  const pw = word(rom, first);
  const ph = word(rom, first + 2);
  if (pw === 0 || ph === 0 || width % pw || height % ph) return null;
  const cols = width / pw;
  const rows = height / ph;
  if (grid + rows * cols * 4 > rom.length) return null;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) list.push([long(rom, grid + (r * cols + c) * 4), c * pw, r * ph]);
  return { width, height, list };
}

/**
 * A piece of level or structure from its header in the ROM: its size in cells, what the game adds
 * to its cells where the base comes from its tile set (+$1E), and each cell's entry before any base
 * is added. A byte piece's byte is put in the word form, with its flips and the piece's attribute
 * word; its byte 0, which draws nothing of its own, reads as 0. Null when the header does not read.
 */
export function readPiece(
  rom: Uint8Array,
  header: number,
): { width: number; height: number; bytes: boolean; add: number; cell: (x: number, y: number) => number } | null {
  if (header < 0x200 || header + 0x20 > rom.length) return null;
  const width = word(rom, header);
  const height = word(rom, header + 2);
  const format = word(rom, header + 0x10);
  const data = long(rom, header + 0x16);
  const bytes = format === 0x1a;
  if (!bytes && format !== 2) return null;
  if (data < 0x200 || data + (bytes ? 2 + width * height : width * height * 2) > rom.length) return null;
  const add = word(rom, header + 0x1e);
  if (!bytes) return { width, height, bytes, add, cell: (x, y) => word(rom, data + (y * width + x) * 2) };
  const attr = word(rom, data);
  return {
    width,
    height,
    bytes,
    add,
    cell: (x, y) => {
      const c = rom[data + 2 + y * width + x];
      return c === 0 ? 0 : ((c & 0x3f) | (c & 0x80 ? 0x1000 : 0) | (c & 0x40 ? 0x800 : 0)) + attr;
    },
  };
}

/**
 * The first tile in video memory of the set a piece's header names (its +4 picks one from the list
 * at `list`), or -1 while that set is not loaded. Bit 1 of the set record's first byte says it is
 * loaded on demand: then the long at +6 points at the work-RAM word that holds its first tile (0
 * while it is not loaded); without the bit the set is always at `fixed`.
 */
export function setBase(ram: Uint8Array, rom: Uint8Array, list: number, fixed: number, piece: number): number {
  const set = setRecord(ram, rom, list, piece);
  if (set < 0) return -1;
  if ((rom[set] & 2) === 0) return fixed;
  const holder = long(rom, set + 6);
  if (holder >>> 16 !== 0xff) return -1;
  const base = word(ram, holder & 0xffff);
  return base === 0 ? -1 : base;
}

/** The record of the tile set a piece's header names (its +4 picks one from the list at `list`), or -1 when it does not read. */
export function setRecord(ram: Uint8Array, rom: Uint8Array, list: number, piece: number): number {
  const sets = long(ram, list);
  const at = sets + word(rom, piece + 4);
  if (sets < 0x200 || at + 4 > rom.length) return -1;
  const set = long(rom, at);
  return set < 0x200 || set + 10 > rom.length ? -1 : set;
}

/** Whether the facts give the terrain's bases as they are at a campaign's start, for a level read without work RAM. */
export const fixedBases = (facts: StrikeFacts) => facts.byteAdd !== null && facts.wordBase > 0;

/**
 * The whole level of one campaign from the ROM, or null when the tables do not read sensibly. For
 * a game whose terrain bases come from its tile sets (`facts.sets`), `ram` gives where they are
 * loaded; without it such a level reads as null, or with the bases of a campaign's start where
 * the facts give them (`fixedBases`). `bank`, where given, places a set that is not loaded in a bank
 * of the module's own (from a set record to its first tile there, or -1): those cells' entries
 * then have $10000 added (the renderer's MapSource.mapTiles).
 */
export function readLevel(
  rom: Uint8Array,
  facts: StrikeFacts,
  campaign: number,
  ram?: Uint8Array,
  bank?: (set: number) => number,
): StrikeLevel | null {
  if (facts.sets && !ram && !fixedBases(facts)) return null;
  if (campaign < 0 || campaign >= facts.campaigns) return null;
  const header = long(rom, facts.levelList + campaign * 4);
  if (header < 0x200 || header + 0x66 > rom.length) return null;
  const places = placements(rom, facts, header);
  if (!places) return null;
  const { width, height } = places;
  const cells = new Int32Array(width * height).fill(-1);
  const words = new Uint8Array(width * height);
  for (const [header, x0, y0] of places.list) {
    const piece = readPiece(rom, header);
    if (!piece) return null;
    const { width: pw, height: ph, bytes } = piece;
    // The base this piece's cells are added to: the game's one base, or its tile set's place (-1: not loaded).
    let wordAdd = facts.wordBase;
    let byteAdd = facts.byteAdd;
    let banked = 0;
    if (facts.sets && ram) {
      let base = setBase(ram, rom, facts.sets.list, facts.sets.fixed, header);
      if (base < 0 && bank) {
        base = bank(setRecord(ram, rom, facts.sets.list, header));
        if (base >= 0) banked = 0x10000;
      }
      wordAdd = byteAdd = base < 0 ? -1 : base + piece.add;
      if (base < 0) byteAdd = null;
    }
    for (let y = 0; y < ph; y++) {
      const gy = y0 + y;
      if (gy >= height) break;
      for (let x = 0; x < pw; x++) {
        const gx = x0 + x;
        if (gx >= width) break;
        let entry: number;
        if (!bytes) {
          words[gy * width + gx] = 1;
          if (wordAdd < 0) continue;
          entry = ((piece.cell(x, y) + wordAdd) & 0xffff) | banked;
        } else {
          if (byteAdd === null) continue;
          const c = piece.cell(x, y);
          entry = c === 0 ? facts.byteZero : ((c + byteAdd) & 0xffff) | banked;
        }
        cells[gy * width + gx] = entry;
      }
    }
  }
  return { campaign, width, height, cells, words };
}

/** Scroll of the terrain plane: horizontal (line 0, as the chip shows it) and vertical. */
export function planeScroll(machine: Genesis, layer: number): { h: number; v: number } {
  const vdp = machine.vdp;
  const table = (vdp.reg[13] & 0x3f) << 10;
  const at = table + layer * 2;
  return { h: ((vdp.vram[at] << 8) | vdp.vram[at + 1]) & 0x3ff, v: vdp.vsram[layer] & 0x3ff };
}

/** The value nearest `want` that is `exact` modulo 512. */
export function nearest(want: number, exact: number): number {
  const v = want - ((((want - exact) % 512) + 512) % 512);
  return want - v > 256 ? v + 512 : v;
}

/** World pixel shown at the console picture's top-left, from the camera and the plane's scroll. */
export function worldOrigin(machine: Genesis, facts: StrikeFacts, _level?: StrikeLevel): { x: number; y: number; h: number; v: number } {
  const s = planeScroll(machine, facts.layer);
  // The camera words are signed: at the level's top or left edge they go below 0.
  const camX = signedWord(machine.ram, facts.cameraX);
  const camY = signedWord(machine.ram, facts.cameraY);
  const wantX = camX + facts.offsetX;
  const wantY = camY + facts.offsetY;
  return { x: nearest(wantX, -s.h & 511), y: nearest(wantY, s.v & 511), h: s.h, v: s.v };
}

/** The entry the terrain plane holds for screen cell (sx, sy) of the console's picture. */
function planeEntry(machine: Genesis, layer: number, sx: number, sy: number, h: number, v: number): number {
  const vdp = machine.vdp;
  const base = layer === 0 ? (vdp.reg[2] & 0x38) << 10 : (vdp.reg[4] & 7) << 13;
  const col = ((sx * 8 - h) & 511) >> 3;
  const row = ((sy * 8 + v) & 511) >> 3;
  const at = base + (row * 64 + col) * 2;
  return (vdp.vram[at] << 8) | vdp.vram[at + 1];
}

/**
 * How many of the sampled cells of the console's picture (every second cell, 20 by 14) agree
 * with the level read from the ROM. Stamped buildings, the helicopter's own screens and the
 * title all lower it.
 */
export function agreement(machine: Genesis, facts: StrikeFacts, level: StrikeLevel): { agree: number; of: number } {
  const o = worldOrigin(machine, facts, level);
  let agree = 0;
  let of = 0;
  for (let sy = 0; sy < 28; sy += 2) {
    for (let sx = 0; sx < 40; sx += 2) {
      of++;
      // Screen pixel (sx * 8, sy * 8) shows world pixel (o.x + sx * 8, o.y + sy * 8).
      const wx = (o.x + sx * 8) >> 3;
      const wy = (o.y + sy * 8) >> 3;
      if (wx < 0 || wy < 0 || wx >= level.width || wy >= level.height) continue;
      if (level.cells[wy * level.width + wx] === planeEntry(machine, facts.layer, sx, sy, o.h, o.v)) agree++;
    }
  }
  return { agree, of };
}

/**
 * One level per campaign, read once; for a game whose terrain bases come from its tile sets, read
 * again whenever a set the level uses is loaded somewhere else (the last few are kept).
 */
export class LevelCache {
  private readonly levels = new Map<string, StrikeLevel | null>();
  /** The pieces' set offsets of each campaign, one of each (facts.sets only). */
  private readonly pieces = new Map<number, number[]>();
  private readonly rom: Uint8Array;
  private readonly facts: StrikeFacts;
  private readonly bank?: (set: number) => number;
  /** `bank`: as readLevel's. */
  constructor(rom: Uint8Array, facts: StrikeFacts, bank?: (set: number) => number) {
    this.rom = rom;
    this.facts = facts;
    this.bank = bank;
  }

  /** The level of a campaign (0 and up); `ram` says where its tile sets are loaded (facts.sets). */
  get(campaign: number, ram?: Uint8Array): StrikeLevel | null {
    let key = String(campaign);
    if (this.facts.sets && (ram || !fixedBases(this.facts))) {
      if (!ram) return null;
      const sets = this.facts.sets;
      key +=
        ":" +
        this.setPieces(campaign)
          .map((p) => setBase(ram, this.rom, sets.list, sets.fixed, p))
          .join(",");
    }
    if (!this.levels.has(key)) {
      if (this.levels.size >= 8) this.levels.clear();
      this.levels.set(key, readLevel(this.rom, this.facts, campaign, ram, this.bank));
    }
    return this.levels.get(key) ?? null;
  }

  /** The level of the campaign in play now, by the campaign word in work RAM. */
  now(ram: Uint8Array): StrikeLevel | null {
    return this.get(word(ram, this.facts.campaign), ram);
  }

  /** One piece for each tile set the campaign's level uses. */
  private setPieces(campaign: number): number[] {
    let list = this.pieces.get(campaign);
    if (!list) {
      list = [];
      const header = campaign >= 0 && campaign < this.facts.campaigns ? long(this.rom, this.facts.levelList + campaign * 4) : 0;
      const places = header >= 0x200 && header + 0x66 <= this.rom.length ? placements(this.rom, this.facts, header) : null;
      const seen = new Set<number>();
      for (const [piece] of places?.list ?? []) {
        if (piece < 0x200 || piece + 0x20 > this.rom.length) continue;
        const set = word(this.rom, piece + 4);
        if (!seen.has(set)) {
          seen.add(set);
          list.push(piece);
        }
      }
      this.pieces.set(campaign, list);
    }
    return list;
  }
}

/** A set's tiles from the ROM, unpacked: 16 words a tile (the format in the notes at the top). */
function unpackTiles(rom: Uint8Array, at: number): Uint16Array {
  if (at < 0x200 || at + 2 > rom.length) return new Uint16Array(0);
  const count = Math.min(word(rom, at), 0x800);
  const out = new Uint16Array(count * 16);
  let p = at + 2;
  for (let t = 0; t < count; t++) {
    if (p + 2 > rom.length) return out.subarray(0, t * 16);
    const mask = word(rom, p);
    p += 2;
    for (let b = 0; b < 16; b++) {
      if (mask & (1 << b)) {
        out[t * 16 + b] = word(rom, p);
        p += 2;
      } else if (t > 0) out[t * 16 + b] = out[(t - 1) * 16 + b];
    }
  }
  return out;
}

/**
 * A tile set's tiles, 16 words a tile, from the ROM. Most sets are packed tile by tile
 * (unpackTiles). Desert Strike's land set, the one always loaded, is packed another way
 * (the routine at $6112): a long, the bytes to come, then the common scheme of a 2,048-byte window
 * that starts at place $7EE: a byte of eight flags, lowest first; a set flag is one byte to copy,
 * a clear one two bytes, a place in the window (the first byte and the high four bits of the
 * second) and a length less three (its low four bits).
 */
export function setTiles(rom: Uint8Array, at: number): Uint16Array {
  if (at < 0x200 || at + 4 > rom.length) return new Uint16Array(0);
  const size = long(rom, at);
  if (word(rom, at) !== 0 || size === 0 || size % 32 !== 0 || size > 0x10000) return unpackTiles(rom, at);
  const out = new Uint8Array(size);
  const window = new Uint8Array(2048);
  let r = 0x7ee;
  let p = at + 4;
  let n = 0;
  let flags = 0;
  let left = 0;
  const give = (b: number) => {
    out[n++] = b;
    window[r] = b;
    r = (r + 1) & 0x7ff;
  };
  while (n < size && p < rom.length) {
    if (left === 0) {
      flags = rom[p++];
      left = 8;
    }
    const literal = flags & 1;
    flags >>= 1;
    left--;
    if (literal) give(rom[p++]);
    else {
      const from = rom[p] | ((rom[p + 1] & 0xf0) << 4);
      const length = (rom[p + 1] & 15) + 3;
      p += 2;
      for (let i = 0; i < length && n < size; i++) give(window[(from + i) & 0x7ff]);
    }
  }
  const words = new Uint16Array(size >> 1);
  for (let i = 0; i < words.length; i++) words[i] = (out[i * 2] << 8) | out[i * 2 + 1];
  return words;
}

/**
 * The level as squares of 8 by 8 cells, each the average colour of its tiles' pixels (12 bits,
 * 4 a channel; -1 where nothing is drawn), from the tiles and the palette in the ROM: for a game
 * whose terrain comes from tile sets (facts.sets and facts.palette). `ram` gives the list of sets
 * (which sets are loaded does not matter: the tiles come from the ROM).
 */
export function levelColours(
  rom: Uint8Array,
  facts: StrikeFacts,
  campaign: number,
  ram: Uint8Array,
): { width: number; height: number; colours: Int16Array } | null {
  if (!facts.sets || facts.palette === undefined || campaign < 0 || campaign >= facts.campaigns) return null;
  const header = long(rom, facts.levelList + campaign * 4);
  if (header < 0x200 || header + 0x66 > rom.length) return null;
  const places = placements(rom, facts, header);
  const pal = long(rom, header + facts.palette);
  const list = long(ram, facts.sets.list);
  if (!places || pal < 0x200 || pal + 128 > rom.length || list < 0x200 || list >= rom.length) return null;
  const { width, height } = places;
  // Each cell's average colour as r, g, b sums and a pixel count.
  const sums = new Float64Array(width * height * 4);
  const tilesOf = new Map<number, Uint16Array>();
  const average = new Map<number, [number, number, number, number]>();
  /** The average of one tile of a set under one palette line, colour 0 left out (it shows what is behind). */
  const tileColour = (set: number, tile: number, line: number): [number, number, number, number] => {
    const key = set * 4096 + tile * 4 + line;
    let a = average.get(key);
    if (a) return a;
    let tiles = tilesOf.get(set);
    if (!tiles) tilesOf.set(set, (tiles = setTiles(rom, long(rom, set + 0x1a))));
    a = [0, 0, 0, 0];
    if ((tile + 1) * 16 <= tiles.length) {
      for (let w = 0; w < 16; w++) {
        const v = tiles[tile * 16 + w];
        for (let n = 12; n >= 0; n -= 4) {
          const c = (v >> n) & 15;
          if (c === 0) continue;
          const g = word(rom, pal + line * 32 + c * 2);
          a[0] += (g & 0xe) * 17;
          a[1] += ((g >> 4) & 0xe) * 17;
          a[2] += ((g >> 8) & 0xe) * 17;
          a[3]++;
        }
      }
    }
    average.set(key, a);
    return a;
  };
  for (const [header, x0, y0] of places.list) {
    if (header < 0x200 || header + 0x20 > rom.length) return null;
    const at = list + word(rom, header + 4);
    if (at + 4 > rom.length) continue;
    const set = long(rom, at);
    const piece = readPiece(rom, header);
    if (set < 0x200 || set + 0x1e > rom.length || !piece) continue;
    for (let y = 0; y < piece.height && y0 + y < height; y++) {
      for (let x = 0; x < piece.width && x0 + x < width; x++) {
        const c = piece.cell(x, y);
        if (piece.bytes && c === 0) continue;
        const entry = (c + piece.add) & 0xffff;
        const a = tileColour(set, entry & 0x7ff, (entry >> 13) & 3);
        const i = ((y0 + y) * width + x0 + x) * 4;
        sums[i] += a[0];
        sums[i + 1] += a[1];
        sums[i + 2] += a[2];
        sums[i + 3] += a[3];
      }
    }
  }
  const w = width >> 3;
  const h = height >> 3;
  const colours = new Int16Array(w * h).fill(-1);
  // A level drawn in a dark palette (a night campaign) is brightened, its lightest channel to full.
  let top = 0;
  for (let i = 0; i < sums.length; i += 4)
    if (sums[i + 3] > 0) top = Math.max(top, sums[i] / sums[i + 3], sums[i + 1] / sums[i + 3], sums[i + 2] / sums[i + 3]);
  const lift = top > 0 && top < 120 ? 238 / top : 1;
  for (let sy = 0; sy < h; sy++) {
    for (let sx = 0; sx < w; sx++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let dy = 0; dy < 8; dy++) {
        for (let dx = 0; dx < 8; dx++) {
          const i = ((sy * 8 + dy) * width + sx * 8 + dx) * 4;
          r += sums[i];
          g += sums[i + 1];
          b += sums[i + 2];
          n += sums[i + 3];
        }
      }
      const k = lift / n / 17;
      if (n > 0)
        colours[sy * w + sx] =
          (Math.min(15, Math.round(r * k)) << 8) | (Math.min(15, Math.round(g * k)) << 4) | Math.min(15, Math.round(b * k));
    }
  }
  return { width: w, height: h, colours };
}
