// The current map as the game holds it in work RAM, and the camera. Pure.
//
// How the game keeps a town or field map (checked in the running game):
//   - two layers, foreground and background, each a layout of one byte per chunk;
//   - a chunk is 32 x 32 pixels: 4 x 4 cells of 8 x 8, sixteen name-table words (32 bytes);
//   - the game's own drawing routine takes the word and clears bit 14 before it writes it to a
//     plane (with one flag set it clears the top three bits of background words instead);
//   - the foreground is drawn on plane A and the background on plane B, each at its own camera;
//   - the planes are 64 x 32 cells and hold only what lies round the camera: the game writes
//     new columns and rows into them as the camera moves;
//   - a map too big for the 4 KB a layout has (the open field: 128 x 128 chunks) is kept as a
//     band of rows: row r of the map lies at row (r modulo the rows that fit) of the layout,
//     and the game copies rows in from the ROM as the camera moves up and down. The whole of
//     such a map lies in the ROM as plain bytes, row after row. The band alone would give wrong
//     ground a few chunks above or below the picture, so for such a map the rows are read from
//     the ROM, at the place where the band in memory is found to be a copy of it (WorldTables).
// Addresses are offsets in work RAM (US version). "public" marks a name first read in a public
// disassembly's constants; every one used here was then checked against the planes.

/** Chunk definitions: 256 chunks of 16 words. */
export const CHUNKS = 0x6000;
export const CHUNK_BYTES = 0x2000;
/** Layouts: one byte per chunk, row after row; a row is (columns) bytes long. */
export const LAYOUT_FG = 0xa000;
export const LAYOUT_BG = 0xb000;
export const LAYOUT_BYTES = 0x1000;
/** Bytes: columns - 1 and rows - 1 of the foreground layout, then of the background layout. */
export const SIZE_FG = 0xec64;
export const SIZE_BG = 0xec66;
/** Non-zero: background words lose their top three bits (priority and palette line) when drawn. */
export const BG_PLAIN = 0xec4f;
/** Longs, 16.16 pixels: the camera of each layer, and a further offset the game adds to it. */
export const CAMERA_Y_FG = 0xef90;
export const CAMERA_X_FG = 0xef94;
export const CAMERA_Y_BG = 0xef98;
export const CAMERA_X_BG = 0xef9c;
export const STEP_X_FG = 0xec50;
export const STEP_Y_FG = 0xec54;
export const STEP_X_BG = 0xec58;
export const STEP_Y_BG = 0xec5c;
/**
 * Word: the game's mode. 12 is the map mode (towns, fields and their scripted scenes). 8 is the
 * mode in which a map is loaded and faded in: the new map is already on the planes while the
 * screen comes up from black, some 12 frames before the mode becomes 12.
 */
export const GAME_MODE = 0xef00;
export const MODE_MAP = 12;
export const MODE_MAP_LOADING = 8;
/** True for the modes in which the planes can be showing the map in memory. */
export const isMapMode = (mode: number): boolean => mode === MODE_MAP || mode === MODE_MAP_LOADING;
/** Word: the routine within the mode. In the map mode, 20 is "a battle is starting": the game draws its effect over the map. */
export const MODE_ROUTINE = 0xec20;
export const ROUTINE_BATTLE_STARTING = 20;
/** Map-mode routine 28 ($1C): the place-name window the game opens as a map finishes loading (disassembly `FieldRoutinePtrs`; the load ends by setting it). 12 ($C) is a scripted event. */
export const ROUTINE_PLACE_NAME = 0x1c;
/** Word: the index of the map in memory. */
export const MAP_INDEX = 0xec28;

export const CHUNK_PIXELS = 32;

const w16 = (ram: Uint8Array, at: number) => (ram[at & 0xffff] << 8) | ram[(at + 1) & 0xffff];
const hi16 = (ram: Uint8Array, at: number) => (w16(ram, at) << 16) >> 16;
function sameBytes(a: Uint8Array, b: Uint8Array, n: number): boolean {
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** One layer of a map copied out of work RAM. */
export class Layer {
  readonly layout = new Uint8Array(LAYOUT_BYTES);
  /** Rows of the layout held in work RAM: all of them, or a band of a map too big to fit. */
  kept = 0;
  /** For a map kept as a band: where its whole layout lies in the ROM, or -1 when that is not known. */
  romBase = -1;
  /** Size in chunks. */
  columns = 0;
  rows = 0;
  /** The word mask the game applies when it draws this layer. */
  mask = 0xbfff;
  /** The world pixel shown at the top-left of the console's picture. */
  cameraX = 0;
  cameraY = 0;
}

/**
 * Finds, for a map kept as a band of rows, where the whole layout lies in the ROM: the place
 * from which every row of the band in memory is a copy. Remembered per layer and checked again
 * on every call (the camera's own row must still equal its row in the ROM), so a wrong place
 * cannot outlive the frame in which memory stops agreeing with it.
 */
export class WorldTables {
  readonly rom: Uint8Array;
  private readonly base = [-1, -1];
  /** Searches of the whole ROM made so far (for the tools). */
  searches = 0;
  /**
   * The last search per layer that found nothing: its inputs (the band's bytes and its shape). A search
   * is a pure function of them, so the same inputs again give -1 without searching. The whole-ROM search
   * takes several milliseconds, and would otherwise run on every frame for as long as the map word names
   * a big map while memory holds something else (battles and some scenes).
   */
  private readonly failedBand = [new Uint8Array(LAYOUT_BYTES), new Uint8Array(LAYOUT_BYTES)];
  private readonly failedShape = ["", ""];

  constructor(rom: Uint8Array) {
    this.rom = rom;
  }

  /** The place of layer `k`'s whole layout in the ROM, or -1. `layout` is the band from work RAM. */
  baseFor(k: number, layout: Uint8Array, columns: number, rows: number, kept: number, cameraRow: number): number {
    const row = ((cameraRow % rows) + rows) % rows;
    const slot = (row % kept) * columns;
    if (this.base[k] >= 0 && this.rowEquals(layout, slot, this.base[k] + row * columns, columns)) return this.base[k];
    // The camera has just passed a block edge and the game has not yet loaded its new row: the slot still holds
    // the row a band away. The open field repeats rows, so searching afresh could settle on another place.
    if (this.base[k] >= 0 && this.fits(layout, columns, rows, kept, row, this.base[k], kept)) return this.base[k];
    const shape = `${columns},${rows},${kept},${row}`;
    const bytes = columns * kept;
    if (this.failedShape[k] === shape && sameBytes(this.failedBand[k], layout, bytes)) return (this.base[k] = -1);
    this.base[k] = this.search(layout, columns, rows, kept, row);
    if (this.base[k] < 0) {
      this.failedShape[k] = shape;
      this.failedBand[k].set(layout.subarray(0, bytes));
    } else this.failedShape[k] = "";
    return this.base[k];
  }

  private rowEquals(layout: Uint8Array, slot: number, at: number, columns: number): boolean {
    const rom = this.rom;
    if (at < 0 || at + columns > rom.length) return false;
    for (let i = 0; i < columns; i++) if (rom[at + i] !== layout[slot + i]) return false;
    return true;
  }

  /** Every place the camera's row occurs in the ROM is tried; the right one has every other row of the band at its place too. */
  private search(layout: Uint8Array, columns: number, rows: number, kept: number, row: number): number {
    this.searches++;
    const rom = this.rom;
    const slot = (row % kept) * columns;
    const first = layout[slot];
    const last = rom.length - columns;
    for (let at = 0x200; at <= last; at++) {
      if (rom[at] !== first || !this.rowEquals(layout, slot, at, columns)) continue;
      const base = at - row * columns;
      if (base < 0 || base + rows * columns > rom.length) continue;
      if (this.fits(layout, columns, rows, kept, row, base, kept - 1)) return base;
    }
    return -1;
  }

  /** Each row of the band is a copy of a row of the map at `base` that lies within `reach` rows of the camera's. */
  private fits(layout: Uint8Array, columns: number, rows: number, kept: number, row: number, base: number, reach: number): boolean {
    for (let s = 0; s < kept; s++) {
      let found = false;
      for (let r = s; r < rows && !found; r += kept)
        if (Math.abs(r - row) <= reach && this.rowEquals(layout, s * columns, base + r * columns, columns)) found = true;
      if (!found) return false;
    }
    return true;
  }
}

export class MapCopy {
  readonly chunks = new Uint8Array(CHUNK_BYTES);
  /** The ROM, for maps kept as a band (set by `take` when it is given the tables). */
  private rom: Uint8Array | null = null;
  /** 0 = foreground (plane A), 1 = background (plane B): the renderer's layer numbers. */
  readonly layers = [new Layer(), new Layer()];
  valid = false;
  mode = 0;
  routine = 0;
  map = 0;

  /**
   * Fills the copy from work RAM. Read between frames. `world` finds the whole layout of a map
   * that is kept as a band; without it such a map is not valid (its far rows are not in memory).
   */
  take(ram: Uint8Array, world: WorldTables | null = null): void {
    this.chunks.set(ram.subarray(CHUNKS, CHUNKS + CHUNK_BYTES));
    const [fg, bg] = this.layers;
    fg.layout.set(ram.subarray(LAYOUT_FG, LAYOUT_FG + LAYOUT_BYTES));
    bg.layout.set(ram.subarray(LAYOUT_BG, LAYOUT_BG + LAYOUT_BYTES));
    fg.columns = ram[SIZE_FG] + 1;
    fg.rows = ram[SIZE_FG + 1] + 1;
    bg.columns = ram[SIZE_BG] + 1;
    bg.rows = ram[SIZE_BG + 1] + 1;
    fg.mask = 0xbfff;
    bg.mask = ram[BG_PLAIN] !== 0 ? 0x1fff : 0xbfff;
    fg.cameraX = hi16(ram, CAMERA_X_FG) + hi16(ram, STEP_X_FG);
    fg.cameraY = hi16(ram, CAMERA_Y_FG) + hi16(ram, STEP_Y_FG);
    bg.cameraX = hi16(ram, CAMERA_X_BG) + hi16(ram, STEP_X_BG);
    bg.cameraY = hi16(ram, CAMERA_Y_BG) + hi16(ram, STEP_Y_BG);
    this.mode = w16(ram, GAME_MODE);
    this.routine = w16(ram, MODE_ROUTINE);
    this.map = w16(ram, MAP_INDEX);
    this.rom = world ? world.rom : null;
    this.valid = true;
    for (let k = 0; k < 2; k++) {
      const l = this.layers[k];
      l.romBase = -1;
      l.kept = l.rows;
      if (l.columns * l.rows > LAYOUT_BYTES) {
        // Too big for its 4 KB: a band of rows. The whole map must be found in the ROM.
        l.kept = Math.floor(LAYOUT_BYTES / l.columns);
        if (world && l.kept > 0) l.romBase = world.baseFor(k, l.layout, l.columns, l.rows, l.kept, l.cameraY >> 5);
        if (l.romBase < 0) this.valid = false;
      }
    }
  }

  /**
   * The name-table word of cell (cellX, cellY) of a layer, as the game would draw it. A layer
   * repeats beyond its own size, as the game's own routine makes it (it takes the chunk's
   * column and row modulo the layout's size); whether the repeat may be shown is for `inside`.
   */
  tile(layer: number, cellX: number, cellY: number): number {
    const l = this.layers[layer];
    let col = cellX >> 2;
    let row = cellY >> 2;
    col %= l.columns;
    if (col < 0) col += l.columns;
    row %= l.rows;
    if (row < 0) row += l.rows;
    const chunk = l.romBase >= 0 ? this.rom![l.romBase + row * l.columns + col] : l.layout[row * l.columns + col];
    const at = (chunk << 5) + ((((cellY & 3) << 2) | (cellX & 3)) << 1);
    return ((this.chunks[at] << 8) | this.chunks[at + 1]) & l.mask;
  }

  /**
   * The chunk word of cell (cellX, cellY) of a layer as it stands in memory, with the game's own
   * flags still in it (bit 14 is the collision flag: see panels.ts). For a map kept as a band
   * without its place in the ROM, the row is read from its slot in the band (row modulo the rows
   * kept, as the game's own collision test does on the open field), which holds that row only
   * near the camera.
   */
  rawWord(layer: number, cellX: number, cellY: number): number {
    const l = this.layers[layer];
    if (l.columns <= 0 || l.rows <= 0) return 0;
    let col = (cellX >> 2) % l.columns;
    if (col < 0) col += l.columns;
    let row = (cellY >> 2) % l.rows;
    if (row < 0) row += l.rows;
    const chunk = l.romBase >= 0 ? this.rom![l.romBase + row * l.columns + col] : l.layout[(row % Math.max(1, l.kept)) * l.columns + col];
    const at = (chunk << 5) + ((((cellY & 3) << 2) | (cellX & 3)) << 1);
    return (this.chunks[at] << 8) | this.chunks[at + 1];
  }

  /**
   * True when this copy holds the same map at the same place as another: sizes, drawing masks,
   * cameras and every layout byte in use. The chunk definitions are not compared (the caller
   * knows which ones it trusts), nor the map's index (the game changes it early).
   */
  sameMapAs(other: MapCopy): boolean {
    for (let k = 0; k < 2; k++) {
      const a = this.layers[k];
      const b = other.layers[k];
      if (
        a.columns !== b.columns ||
        a.rows !== b.rows ||
        a.mask !== b.mask ||
        a.cameraX !== b.cameraX ||
        a.cameraY !== b.cameraY ||
        a.romBase !== b.romBase
      )
        return false;
      const bytes = a.columns * a.kept;
      for (let i = 0; i < bytes; i++) if (a.layout[i] !== b.layout[i]) return false;
    }
    return true;
  }

  /** True when cell (cellX, cellY) of the foreground's world lies on the map itself. */
  inside(cellX: number, cellY: number): boolean {
    const l = this.layers[0];
    return cellX >= 0 && cellY >= 0 && cellX < l.columns << 2 && cellY < l.rows << 2;
  }
}
