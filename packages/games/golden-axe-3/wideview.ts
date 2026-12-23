// Golden Axe III's wide view: in scrolling stages, both plane A (the stage foreground) and plane B
// (the parallax background) are drawn past the console's picture from the stage's chunked ROM maps.
// Each chunk is 10x14 metatiles (160x224 pixels, 140 bytes); each metatile is 16x16 pixels (4 VDP
// nametable words). The console's size is kept on the title, mode select, character select, world
// map, branching-path, bonus and ending screens. Pure. Never writes game memory.
//
// Stage camera and map records in work RAM ($FFDC9A for plane A, $FFDCBA for plane B; 32 bytes each):
//   +$00: -cameraX (HScroll word)
//   +$02: signed vertical plane scroll, independent of world height
//   +$04: (chunkX << 8) | cellX (live stream column, 20 cells per chunk, 6 cells left of screen)
//   +$06: (chunkY << 8) | cellY (live top-of-screen row, 28 cells per chunk)
//   +$0A: worldX = cameraX + 256
//   +$0C: world height with a 256-pixel bias
//   +$12: chunk grid width (word, including empty border columns)
//   +$14: ROM pointer to chunk index grid (1 byte per 160x224 chunk; 0 = empty layer cell)
//   +$18: ROM pointer to 32-bit chunk pointer table (low 24 bits = chunk ROM address, top 4 bits =
//         metatile-set index into the table at +$1C)
//   +$1C: ROM pointer to 6-byte metatile-set descriptors (long mtTable, word baseAttr)
//
// Four things are not in those maps, and the sides take them from where the game keeps them:
//   - a backdrop, or rows of one, that the game scrolls without drawing new columns (STILL_BACKDROP,
//     STILL_ROWS): plane B itself, which comes round every 64 cells;
//   - the wagon's wheels and cloth in Stage 1, redrawn as they move (MOVING_PARTS);
//   - a spell, drawn on plane B in place of the backdrop (SPELL_STEP);
//   - the row beside the map that a shake uncovers: the plane's own.

import { counters } from "./objects.ts";
import { GoldenAxeLines } from "../golden-axe/objects.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { isDark } from "../shared/fog.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The picture grows at a dark frame, or after this many frames in play in a row. */
const GROW_AFTER = 45;
/** Cells of plane A on the console's picture that may differ from the ROM map. */
export const MISMATCH_LIMIT = 24;
/** Chunk dimensions in 16x16 metatiles (160x224 px per chunk) and 8x8 cells. */
export const CHUNK_W_META = 10;
export const CHUNK_H_META = 14;
export const CHUNK_W_CELLS = CHUNK_W_META * 2;
export const CHUNK_H_CELLS = CHUNK_H_META * 2;
/** Work-RAM camera and stage-layout record bases (32 bytes each). */
export const REC_A = 0xdc9a;
export const REC_B = 0xdcba;
/** Offsets within each 32-byte plane record. */
export const OFF_CELL_X = 0x04;
export const OFF_CELL_Y = 0x06;
export const OFF_WORLD_X = 0x0a;
export const OFF_WORLD_Y = 0x0c;
export const OFF_GRID_W = 0x12;
export const OFF_GRID_PTR = 0x14;
export const OFF_CHUNK_TABLE = 0x18;
export const OFF_META_HEADER = 0x1c;

/** The game's scene (stage layout, then its part), and its table of the scroll routine for each. */
const SCENE = 0xc778;
const SCROLL_ROUTINES = 0xcab2;
/** The scroll routine that rolls plane B on for ever and never draws new columns: the whole backdrop is in the plane. */
const STILL_BACKDROP = 0xcbf2;
/** 6A's: no new columns either, but it stops before the plane's end, and the map says what lies beyond. */
const SHORT_BACKDROP = 0xcd18;
/** Two rows above the screen's top and down: 1 for the rows of plane B (sky, water) that no new columns are drawn in. */
const STILL_ROWS = 0xdf56;
/** Nonzero while the game redraws a whole plane row by row, counting the record's row on as it goes. */
const REDRAWING = 0xc47c;
/** How far a spell has come. From 5 to 7 and at 10, plane B is the spell's and not the backdrop. */
const SPELL_STEP = 0xdc4a;
/** The wagon's five moving parts: 18 bytes each, chunk and cell of the map, then the art's address, a list of steps and the base entry. */
const WAGON_GRID = 0x2ce2c;
const MOVING_PARTS = 0x818e;
/** That scene's last screen ends here. The map goes on with a piece of wall the camera never reaches. */
const WAGON_END = 14 * CHUNK_W_CELLS;

function word(mem: Uint8Array, at: number): number {
  return (mem[at & 0xffff] << 8) | mem[(at + 1) & 0xffff];
}

function long(mem: Uint8Array, at: number): number {
  return ((word(mem, at) << 16) | word(mem, at + 2)) >>> 0;
}

function romWord(rom: Uint8Array, at: number): number {
  if (at < 0 || at + 1 >= rom.length) return 0;
  return (rom[at] << 8) | rom[at + 1];
}

function romLong(rom: Uint8Array, at: number): number {
  if (at < 0 || at + 3 >= rom.length) return 0;
  return ((romWord(rom, at) << 16) | romWord(rom, at + 2)) >>> 0;
}

function hScroll(machine: Genesis, layer: number, line: number): number {
  const vdp = machine.vdp;
  const mode = vdp.reg[11] & 3;
  const row = mode === 0 ? 0 : mode === 3 ? line : line & ~7;
  const base = (vdp.reg[13] & 0x3f) << 10;
  const at = (base + row * 4 + layer * 2) & 0xffff;
  return ((vdp.vram[at] << 8) | vdp.vram[(at + 1) & 0xffff]) & 0x3ff;
}

function vScroll(machine: Genesis, layer: number): number {
  return machine.vdp.vsram[layer] & 0x3ff;
}

/** The world pixel congruent to `plane` (mod `page`) nearest to `want`. */
function nearest(want: number, plane: number, page: number): number {
  let x = (want & ~(page - 1)) + (plane & (page - 1));
  if (x - want > page >> 1) x -= page;
  if (want - x > page >> 1) x += page;
  return x;
}

/** True when the stage-layout record at `rec` describes a scrolling stage. */
export function layoutSane(ram: Uint8Array, romLength: number, rec = REC_A): boolean {
  const gridW = word(ram, rec + OFF_GRID_W);
  if (gridW <= 3 || gridW > 64) return false;
  const worldX = word(ram, rec + OFF_WORLD_X);
  const worldY = word(ram, rec + OFF_WORLD_Y);
  // Plane B's place grows without end where the backdrop moves by itself.
  if (rec === REC_A && (worldX < 256 || worldX > gridW * 160 + 256)) return false;
  if (worldY < 160 || worldY > 16 * 224 + 256) return false;
  const cellX = ram[(rec + OFF_CELL_X + 1) & 0xffff];
  const cellY = ram[(rec + OFF_CELL_Y + 1) & 0xffff];
  if (cellX >= CHUNK_W_CELLS || cellY >= CHUNK_H_CELLS) return false;
  const gridPtr = long(ram, rec + OFF_GRID_PTR);
  const chunkTable = long(ram, rec + OFF_CHUNK_TABLE);
  const metaHeader = long(ram, rec + OFF_META_HEADER);
  if (gridPtr < 0x200 || gridPtr + gridW * 2 >= romLength) return false;
  if (chunkTable < 0x200 || (chunkTable & 1) !== 0 || chunkTable + 8 >= romLength) return false;
  if (metaHeader < 0x200 || (metaHeader & 1) !== 0 || metaHeader + 6 >= romLength) return false;
  return true;
}

function planeY(ram: Uint8Array, rec: number) {
  return (word(ram, rec + 2) << 16) >> 16;
}

/** Map-space cell offset for the two independently scrolling planes. */
export function mapBaseCells(ram: Uint8Array, rec: number): { baseX: number; baseY: number } {
  const camX = word(ram, rec + OFF_WORLD_X) - 256;
  const camY = planeY(ram, rec);
  const ramChunkX = ram[(rec + OFF_CELL_X) & 0xffff];
  const ramCellX = ram[(rec + OFF_CELL_X + 1) & 0xffff];
  const ramChunkY = ram[(rec + OFF_CELL_Y) & 0xffff];
  const ramCellY = ram[(rec + OFF_CELL_Y + 1) & 0xffff];
  // The game's column is 6 cells left of the first whole cell of the screen, in step with the scroll.
  // A layer need not begin at a whole chunk: 6A's backdrop, and Stage 1 once the wagon has gone.
  const baseX = ramChunkX * CHUNK_W_CELLS + ramCellX + 6 + (-camX >> 3);
  const baseY = ramChunkY * CHUNK_H_CELLS + ramCellY - (camY >> 3);
  return { baseX, baseY };
}

/** Chunk index in the stage grid for 8x8 cell (cellX, cellY), or 0 outside the stage. */
export function chunkAt(
  rom: Uint8Array,
  ram: Uint8Array,
  cellX: number,
  cellY: number,
  rec = REC_A,
  base = mapBaseCells(ram, rec),
): number {
  const gridW = word(ram, rec + OFF_GRID_W);
  const { baseX, baseY } = base;
  const mapX = cellX + baseX;
  const mapY = cellY + baseY;
  const cx = Math.floor(mapX / CHUNK_W_CELLS);
  const cy = Math.floor(mapY / CHUNK_H_CELLS);
  if (cx < 0 || cx >= gridW || cy < 0 || cy > 16) return 0;
  const idxAt = long(ram, rec + OFF_GRID_PTR) + cy * gridW + cx;
  if (idxAt < 0 || idxAt >= rom.length) return 0;
  return rom[idxAt];
}

/** Name-table entry for cell (cellX, cellY) from the plane's chunked ROM map, or 0 outside it. */
export function cellEntry(
  rom: Uint8Array,
  ram: Uint8Array,
  cellX: number,
  cellY: number,
  rec = REC_A,
  base = mapBaseCells(ram, rec),
): number {
  const chunkIdx = chunkAt(rom, ram, cellX, cellY, rec, base);
  if (chunkIdx === 0) {
    // Empty cells inside the stage use a RAM chunk. Its blank tile still
    // carries the layer palette and base tile, even over visible parallax.
    const empty = romLong(rom, long(ram, rec + OFF_CHUNK_TABLE)) & 0xffffff;
    return empty >= 0xff0000 ? romWord(rom, long(ram, rec + OFF_META_HEADER) + 4) : 0;
  }
  const mapX = cellX + base.baseX;
  const mapY = cellY + base.baseY;
  const lxCell = ((mapX % CHUNK_W_CELLS) + CHUNK_W_CELLS) % CHUNK_W_CELLS;
  const lyCell = ((mapY % CHUNK_H_CELLS) + CHUNK_H_CELLS) % CHUNK_H_CELLS;
  const rawPtr = romLong(rom, long(ram, rec + OFF_CHUNK_TABLE) + chunkIdx * 4);
  const chunkPtr = rawPtr & 0xffffff;
  if (chunkPtr >= rom.length) return 0;
  const setIdx = (rawPtr >>> 28) & 0x0f;
  const metaHeader = long(ram, rec + OFF_META_HEADER) + setIdx * 6;
  const mtTable = romLong(rom, metaHeader);
  const baseAttr = romWord(rom, metaHeader + 4);
  const mtAt = chunkPtr + (lyCell >> 1) * CHUNK_W_META + (lxCell >> 1);
  if (mtAt < 0 || mtAt >= rom.length) return 0;
  const mtIdx = rom[mtAt];
  const quad = ((lyCell & 1) << 1) | (lxCell & 1);
  return (romWord(rom, mtTable + mtIdx * 8 + quad * 2) + baseAttr) & 0xffff;
}

/** The map's rows, in cells of the layer's own world: from the first chunk row to the last one with anything in it. */
export function mapRows(rom: Uint8Array, ram: Uint8Array, rec: number, base = mapBaseCells(ram, rec)): { first: number; last: number } {
  const grid = long(ram, rec + OFF_GRID_PTR);
  const width = word(ram, rec + OFF_GRID_W);
  let rows = 0;
  // A clear row after the ground ends the grid. Stage 6A has clear sky before its first ground row as well.
  for (let row = 1; row < 16; row++) {
    const at = grid + row * width;
    if (at + width > long(ram, rec + OFF_CHUNK_TABLE)) break;
    if (rom.subarray(at, at + width).some(Boolean)) rows = row;
    else if (rows) break;
  }
  const first = CHUNK_H_CELLS - base.baseY;
  return { first, last: first + rows * CHUNK_H_CELLS };
}

/** The entry a plane (0 = A, 1 = B) holds at a cell. Both are 64 cells wide in play, and come round after that. */
function planeEntry(machine: Genesis, layer: number, cellX: number, cellY: number): number {
  const r = machine.vdp.reg;
  const base = layer ? (r[4] & 7) << 13 : (r[2] & 0x38) << 10;
  const rows = [32, 64, 32, 128][(r[16] >> 4) & 3];
  return word(machine.vdp.vram, base + (cellY & (rows - 1)) * 128 + (cellX & 63) * 2);
}

/** The game's own scroll routine for the scene. */
function scrollRoutine(rom: Uint8Array, ram: Uint8Array): number {
  const scenes = SCROLL_ROUTINES + romWord(rom, SCROLL_ROUTINES + 2 * word(ram, SCENE));
  return scenes + romWord(rom, scenes + 2 * word(ram, SCENE + 2));
}

/** A part of the wagon the game redraws in place: its rectangle in the map, and its pictures (entries, row by row). */
interface MovingPart {
  col: number;
  row: number;
  width: number;
  height: number;
  /** The map's own cells first (what a redraw of the plane leaves there), then the moving pictures. */
  pictures: number[][];
  /** Which of the pictures it shows. */
  shown: number;
}

/** The wagon's parts, for the scene whose map record is in `ram`. */
function movingParts(rom: Uint8Array, ram: Uint8Array): MovingPart[] {
  const world = { baseX: 0, baseY: 0 };
  return Array.from({ length: 5 }, (_, i) => {
    const at = MOVING_PARTS + 18 * i;
    const art = romLong(rom, at + 8);
    const attr = romWord(rom, at + 16);
    const size = romWord(rom, art + romWord(rom, art));
    const width = size >> 8;
    const height = size & 255;
    const col = romWord(rom, at) * CHUNK_W_CELLS + romWord(rom, at + 2);
    const row = romWord(rom, at + 4) * CHUNK_H_CELLS + romWord(rom, at + 6);
    const picture = (cell: (k: number) => number) => Array.from({ length: width * height }, (_, k) => cell(k));
    const pictures = [picture((k) => cellEntry(rom, ram, col + (k % width), row + Math.floor(k / width), REC_A, world))];
    for (const n of [0, 1]) {
      const cells = art + romWord(rom, art + 2 * n) + 2;
      pictures.push(picture((k) => (romWord(rom, cells + 2 * k) + attr) & 0xffff));
    }
    return { col, row, width, height, pictures, shown: 0 };
  });
}

/** True when the VDP and work-RAM state are in a scrolling stage (not title, menus, map or ending). */
export function inPlay(machine: Genesis): boolean {
  const r = machine.vdp.reg;
  if ((r[12] & 0x81) !== 0x81) return false; // H40 (320px)
  if ((r[11] & 4) !== 0) return false; // whole-screen vertical scroll
  if ((r[16] & 3) !== 1) return false; // 64-cell-wide plane
  if (!layoutSane(machine.ram, machine.rom.length, REC_A)) return false;
  // Stage 7 repeats one foreground chunk across a stationary arena.
  if (long(machine.ram, REC_A + OFF_GRID_PTR) === 0x2db3a) return false;
  const camX = word(machine.ram, REC_A + OFF_WORLD_X) - 256;
  const camY = planeY(machine.ram, REC_A);
  const hsA = hScroll(machine, 0, 100);
  const vsA = vScroll(machine, 0);
  if (Math.abs(nearest(camX, -hsA, 512) - camX) > 16) return false;
  if (Math.abs(nearest(camY, vsA, 256) - camY) > 16) return false;
  return true;
}

/**
 * Count visible plane A cells that disagree with the ROM map, or with what `ground` expects
 * (stops early past `limit`). The rows beside the map are left out: a shake shows them, and the map cannot say what they hold.
 */
export function planeAMismatches(
  machine: Genesis,
  limit = MISMATCH_LIMIT,
  ground = (cellX: number, cellY: number) => cellEntry(machine.rom, machine.ram, cellX, cellY, REC_A),
  base = mapBaseCells(machine.ram, REC_A),
  mask = 0xffff,
): number {
  const { first, last } = mapRows(machine.rom, machine.ram, REC_A, base);
  const planeH = [32, 64, 32, 128][(machine.vdp.reg[16] >> 4) & 3];
  const camX = nearest(word(machine.ram, REC_A + OFF_WORLD_X) - 256, -hScroll(machine, 0, 100), 512);
  const camY = nearest(planeY(machine.ram, REC_A), vScroll(machine, 0), planeH * 8);
  const baseX = camX >> 3;
  const baseY = camY >> 3;
  let bad = 0;
  let drawn = 0;
  for (let row = 0; row < 28; row++) {
    const cy = baseY + row;
    if (cy < first || cy >= last) continue;
    for (let col = 0; col < 40; col++) {
      const cx = baseX + col;
      const vramEntry = planeEntry(machine, 0, cx, cy);
      const mapEntry = ground(cx, cy);
      if ((vramEntry & 0x7ff) !== 0 || (mapEntry & 0x7ff) !== 0) drawn++;
      if (((vramEntry ^ mapEntry) & mask) !== 0 && ++bad > limit) return bad;
    }
  }
  return drawn === 0 ? 0x7fffffff : bad;
}

/** True when plane A matches the ROM map closely enough to draw the margins. */
export function mapShown(machine: Genesis): boolean {
  return inPlay(machine) && planeAMismatches(machine, MISMATCH_LIMIT) <= MISMATCH_LIMIT;
}

export class GoldenAxe3WideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = true;
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 0;
  /** Colour 1: black, past the stage's ends (plane A empty border chunk 0). */
  readonly coverRgb = new Uint8Array([0, 0, 0, 0, 0, 0]);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  private on = false;
  private waited = 0;
  private planeBOk = false;
  /** Where each layer's map lies and which rows it has, as of the last frame the game was not redrawing a plane. */
  private readonly bases = [
    { baseX: 0, baseY: 0 },
    { baseX: 0, baseY: 0 },
  ];
  private readonly rows = [
    { first: 0, last: 0 },
    { first: 0, last: 0 },
  ];
  private readonly grids = [-1, -1];
  /** False for a place that may have been read half way through a redraw, as after loading a state: it is read again each frame. */
  private readonly settled = [false, false];
  /** While the game redraws plane A for another place in its map: that place, and the rows it has done. */
  private next = { baseX: 0, baseY: 0 };
  private readonly redrawn = new Set<number>();
  /** The line being drawn: a spell can give each its own scroll. */
  private line = 0;
  /** Plane B holds a spell in place of the backdrop. */
  private spell = false;
  /** The game has redrawn the ground behind everything for a spell. */
  private lowered = false;
  /** Plane B is the whole backdrop (see STILL_BACKDROP). */
  private still = false;
  /** Plane B is 6A's (see SHORT_BACKDROP). */
  private short = false;
  /** The wagon's moving parts, or none in other scenes. */
  private parts: MovingPart[] = [];
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    const renderer = wideRenderer(machine);
    if (!renderer) return;
    const draw = renderer.renderLine.bind(renderer);
    renderer.renderLine = (y) => {
      this.line = y;
      draw(y);
      if (renderer.map !== this || !renderer.mapDrawn || !(machine.vdp.reg[1] & 64)) return;
      const row = (renderer.top + y) * renderer.outWidth;
      const start = renderer.left - nearest(this.originX[0], -hScroll(machine, 0, y), 512) + (CHUNK_W_CELLS - this.bases[0].baseX) * 8;
      const end = start + this.columns() * 8;
      if (start > 0) GoldenAxeLines.edgeObjects(renderer, row, y, 0, start);
      if (end < renderer.outWidth) GoldenAxeLines.edgeObjects(renderer, row, y, end, renderer.outWidth);
    };
  }

  /** The stage's width in cells. */
  private columns(): number {
    const width = (word(this.machine.ram, REC_A + OFF_GRID_W) - 2) * CHUNK_W_CELLS;
    return this.grids[0] === WAGON_GRID ? WAGON_END - CHUNK_W_CELLS : width;
  }

  cover(cellX: number, cellY: number): number {
    const column = cellX + this.bases[0].baseX - CHUNK_W_CELLS;
    if (column < 0 || column >= this.columns()) return 1;
    // A blank foreground chunk in Stage 8 reveals the parallax behind it.
    const { first, last } = this.rows[0];
    // At the console's height a shake shows the row beside the map. In a taller view the map ends in black.
    const beside = this.viewHeight <= SCREEN_HEIGHT ? 1 : 0;
    if (cellY < first - beside || cellY >= last + beside) return 1;
    // A taller view can reach below the backdrop, where its map only repeats a filler: black, where the ground lets it through.
    if (beside || !this.planeBOk) return 0;
    const line = cellY * 8 - this.top(0);
    return line >= SCREEN_HEIGHT && line + this.top(1) >= this.rows[1].last * 8 && this.clear(this.groundEntry(cellX, cellY)) ? 1 : 0;
  }

  /** The layer's row of pixels at the top of the console's picture, as the chip scrolls it now. */
  private top(layer: number): number {
    return nearest(this.originY[layer], vScroll(this.machine, layer), 256);
  }

  /** True for a tile with nothing drawn in it. */
  private clear(entry: number): boolean {
    const at = (entry & 0x7ff) * 32;
    return this.machine.vdp.vram.subarray(at, at + 32).every((b) => b === 0);
  }

  ready(renderer: WideRenderer): boolean {
    counters(this.machine, this.spriteSet, this.spriteEntry, this.panelsAtEdges ? renderer.left : 0);
    if (!this.on || isDark(this.machine) || !inPlay(this.machine)) return false;
    const step = this.machine.ram[SPELL_STEP];
    const casting = (step >= 5 && step <= 7) || step === 10;
    // The first and last of these steps still show the backdrop, or show it again.
    this.spell = casting && (this.still ? step !== 7 : this.backdropGone());
    this.followParts();
    this.followRedraw();
    const ground = (cellX: number, cellY: number) => this.groundSeen(cellX, cellY);
    this.lowered = false;
    if (planeAMismatches(this.machine, MISMATCH_LIMIT, ground, this.bases[0]) <= MISMATCH_LIMIT) return true;
    // For a spell the game redraws the ground without its priority bits, so that the spell is in front of all of it.
    this.lowered = casting;
    return this.lowered && planeAMismatches(this.machine, MISMATCH_LIMIT, ground, this.bases[0], 0x7fff) <= MISMATCH_LIMIT;
  }

  tile(layer: number, cellX: number, cellY: number): number {
    if (layer === 1) return this.backdropEntry(cellX, cellY);
    const { first, last } = this.rows[0];
    return cellY < first || cellY >= last ? planeEntry(this.machine, 0, cellX, cellY) : this.groundEntry(cellX, cellY);
  }

  private partAt(mapX: number, mapY: number): MovingPart | undefined {
    if (this.parts.length === 0) return undefined;
    return this.parts.find((p) => mapX >= p.col && mapX < p.col + p.width && mapY >= p.row && mapY < p.row + p.height);
  }

  /** What to compare the plane with: a moving part caught half way through a redraw may show rows of two of its pictures. */
  private groundSeen(cellX: number, cellY: number): number {
    const { baseX, baseY } = this.bases[0];
    const part = this.partAt(cellX + baseX, cellY + baseY);
    if (!part) return this.groundEntry(cellX, cellY);
    const cell = (cellY + baseY - part.row) * part.width + cellX + baseX - part.col;
    const entry = planeEntry(this.machine, 0, cellX, cellY);
    return part.pictures.some((p) => ((p[cell] ^ entry) & 0x7fff) === 0) ? entry : part.pictures[part.shown][cell];
  }

  /** Plane A's entry from the stage map, with the wagon's moving parts as they stand now. */
  private groundEntry(cellX: number, cellY: number): number {
    const base = this.redrawn.has(cellY) ? this.next : this.bases[0];
    const part = this.partAt(cellX + base.baseX, cellY + base.baseY);
    const entry = part
      ? part.pictures[part.shown][(cellY + base.baseY - part.row) * part.width + cellX + base.baseX - part.col]
      : cellEntry(this.machine.rom, this.machine.ram, cellX, cellY, REC_A, base);
    return this.lowered ? entry & 0x7fff : entry;
  }

  /**
   * Once the wagon has gone the game moves the ground on to another part of its map, and takes some
   * frames to redraw the plane. Each row is drawn from whichever place the console shows it at.
   */
  private followRedraw(): void {
    const { rom, ram } = this.machine;
    const held = this.bases[0];
    this.next = { baseX: mapBaseCells(ram, REC_A).baseX, baseY: held.baseY };
    this.redrawn.clear();
    if (this.next.baseX === held.baseX) return;
    const left = this.originX[0] >> 3;
    for (let y = this.rows[0].first; y < this.rows[0].last; y++) {
      let lead = 0;
      for (let x = left; x < left + 40; x++) {
        const entry = planeEntry(this.machine, 0, x, y);
        if (entry === cellEntry(rom, ram, x, y, REC_A, this.next)) lead++;
        if (entry === cellEntry(rom, ram, x, y, REC_A, held)) lead--;
      }
      if (lead > 0) this.redrawn.add(y);
    }
  }

  /**
   * Which picture each moving part of the wagon shows, by its cells in the plane. The plane holds
   * from 6 cells left of the screen to 56 right of its left edge; a part past that keeps its last one.
   */
  private followParts(): void {
    const { baseX, baseY } = this.bases[0];
    const left = this.originX[0] >> 3;
    for (const part of this.parts) {
      let best = 0;
      for (let n = 0; n < part.pictures.length; n++) {
        let same = 0;
        for (let k = 0; k < part.pictures[n].length; k++) {
          const cellX = part.col - baseX + (k % part.width);
          if (cellX < left - 6 || cellX > left + 56) continue;
          const cellY = part.row - baseY + Math.floor(k / part.width);
          if (((planeEntry(this.machine, 0, cellX, cellY) ^ part.pictures[n][k]) & 0x7fff) === 0) same++;
        }
        if (same > best || (same > 0 && same === best && n === part.shown)) {
          best = same;
          part.shown = n;
        }
      }
    }
  }

  /**
   * Where 6A's backdrop lies in its map. The record's column stays at the one the plane was drawn
   * from, at the stage's start or again after a spell, wherever the scroll was then. Only an exact fit will do.
   */
  private findBackdrop(): void {
    const held = this.bases[1];
    if (!this.backdropGone(0)) return;
    const { ram } = this.machine;
    const drawn = ram[REC_B + OFF_CELL_X] * CHUNK_W_CELLS + ram[REC_B + OFF_CELL_X + 1] + 6 + (-this.originX[1] >> 3);
    for (let away = 0; away <= 64; away++)
      for (const baseX of [drawn + away, drawn - away]) {
        this.bases[1] = { baseX, baseY: held.baseY };
        if (!this.backdropGone(0)) return;
      }
    this.bases[1] = held;
  }

  /** True when plane B does not hold the backdrop's map where the console shows it. */
  private backdropGone(limit = MISMATCH_LIMIT): boolean {
    const left = this.originX[1] >> 3;
    const top = this.originY[1] >> 3;
    let bad = 0;
    for (let y = top; y < top + 28; y++) {
      // These rows have moved on from the map long before.
      if (this.machine.ram[STILL_ROWS + y - top + 2] !== 0) continue;
      for (let x = left; x < left + 40; x++) {
        const entry = cellEntry(this.machine.rom, this.machine.ram, x, y, REC_B, this.bases[1]);
        if (planeEntry(this.machine, 1, x, y) !== entry && ++bad > limit) return true;
      }
    }
    return false;
  }

  /** Plane B's entry: the backdrop's map, or the plane itself where the map is not what the game shows. */
  private backdropEntry(cellX: number, cellY: number): number {
    if (this.spell) {
      // The plane once, centred on the console's picture: a wider view has nothing more of the spell, a taller one only pieces.
      const line = cellY * 8 - this.top(1);
      if (line <= -8 || line >= SCREEN_HEIGHT) return 0;
      const column = cellX - (nearest(this.originX[1], -hScroll(this.machine, 1, this.line), 512) >> 3);
      return column >= -12 && column < 52 ? planeEntry(this.machine, 1, cellX, cellY) : 0;
    }
    if (!this.planeBOk) return 0;
    const { rom, ram } = this.machine;
    const { first, last } = this.rows[1];
    if (cellY >= first && cellY < last) {
      const row = cellY - (planeY(ram, REC_B) >> 3) + 2;
      if (this.still || (row >= 0 && row < 32 && ram[STILL_ROWS + row] !== 0)) return planeEntry(this.machine, 1, cellX, cellY);
    }
    const entry = cellEntry(rom, ram, cellX, cellY, REC_B, this.bases[1]);
    // Past the columns 6A ever draws, its map has stray tiles in front of everything: clear sky there, as round them.
    return this.short && entry & 0x8000 ? cellEntry(rom, ram, cellX, first, REC_B, this.bases[1]) : entry;
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const want = !this.forceConsole && (this.viewWidth > SCREEN_WIDTH || this.viewHeight > SCREEN_HEIGHT);
    const playing = want && inPlay(this.machine);
    if (!playing) {
      this.on = false;
      this.waited = 0;
    } else if (!this.on && mapShown(this.machine) && (isDark(this.machine) || ++this.waited > GROW_AFTER)) {
      this.on = true;
      this.waited = 0;
    }
    this.scene = this.on ? "level" : "console";
    renderer.map = this;
    renderer.around = this.on ? "map" : "none";
    if (!this.on) return renderer.setView(0, 0, 0, 0);
    this.place();
    const w = Math.max(0, this.viewWidth - SCREEN_WIDTH);
    const h = Math.max(0, this.viewHeight - SCREEN_HEIGHT);
    return renderer.setView(w >> 1, w - (w >> 1), h >> 1, h - (h >> 1));
  }

  private place(): void {
    const ram = this.machine.ram;
    const planeH = [32, 64, 32, 128][(this.machine.vdp.reg[16] >> 4) & 3];
    const hsA = hScroll(this.machine, 0, 100);
    const vsA = vScroll(this.machine, 0);
    this.originX[0] = nearest(word(ram, REC_A + OFF_WORLD_X) - 256, -hsA, 512);
    this.originY[0] = nearest(planeY(ram, REC_A), vsA, planeH * 8);
    this.scrollX[0] = hsA;
    this.scrollY[0] = vsA;
    this.planeBOk = layoutSane(ram, this.machine.rom.length, REC_B);
    const routine = scrollRoutine(this.machine.rom, ram);
    this.still = routine === STILL_BACKDROP;
    this.short = routine === SHORT_BACKDROP;
    const redrawing = word(ram, REDRAWING) !== 0;
    [REC_A, REC_B].forEach((rec, layer) => {
      const grid = long(ram, rec + OFF_GRID_PTR);
      // While the game redraws a plane its record counts through the rows: the place before that still holds.
      const base = mapBaseCells(ram, rec);
      if (layer === 1 && this.short && grid === this.grids[1]) base.baseX = this.bases[1].baseX;
      if (redrawing && this.settled[layer] && grid === this.grids[layer]) {
        // A spell's redraws leave the column alone, so it still tells a loaded state from the place shown before.
        if (ram[SPELL_STEP] !== 0) this.bases[layer].baseX = base.baseX;
        return;
      }
      // The mark stays set long after a redraw, but the row only moves during one: two readings alike are sound.
      this.settled[layer] = !redrawing || (grid === this.grids[layer] && base.baseY === this.bases[layer].baseY);
      this.bases[layer] = base;
      this.rows[layer] = mapRows(this.machine.rom, ram, rec, this.bases[layer]);
      if (layer === 0 && grid !== this.grids[0]) {
        this.parts = grid === WAGON_GRID ? movingParts(this.machine.rom, ram) : [];
      }
      this.grids[layer] = grid;
    });
    // Lines with a scroll of their own are placed from the record's, not from line 0's.
    // 6A's record keeps its scroll only.
    this.originX[1] = this.short ? -((word(ram, REC_B) << 16) >> 16) : word(ram, REC_B + OFF_WORLD_X) - 256;
    this.scrollX[1] = -this.originX[1] & 0x3ff;
    this.scrollY[1] = vScroll(this.machine, 1);
    this.originY[1] = this.planeBOk ? nearest(planeY(ram, REC_B), this.scrollY[1], planeH * 8) : 0;
    if (this.short && this.planeBOk) this.findBackdrop();
  }
}

export function wideView(machine: Genesis): GoldenAxe3WideView {
  return new GoldenAxe3WideView(machine);
}
