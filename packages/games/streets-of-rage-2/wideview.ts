// Streets of Rage 2's wide view: in single-player street stages, both planes drawn past the
// console's picture from the level's 256x256-pixel screens unpacked in work RAM ($FF0000-$FF9FFF)
// and the stage's screen grid in ROM, through the renderer's "map" source. Keeps the console's
// picture everywhere else (intro, title, menus, character select, Stage 7's elevator, two-player
// play, and the ending). Pure. Never writes the game's memory.
//
// Each stage and sub-area indexes two ROM tables (Plane A and Plane B) that point to a byte grid
// of 256x256-pixel screen indices (0..19 map to $FF0000 + id * $800; $14 is the blank sentinel).
// Work RAM addresses match on both verified releases (US and Japan/Europe Bare Knuckle II):
//   $FFFC18  2-player mode flag (0 = 1P)
//   $FFFC1A  Plane A horizontal scroll (-camX_A)
//   $FFFC1E  Plane A vertical scroll (camY_A)
//   $FFFC22  Plane B horizontal scroll (-camX_B)
//   $FFFC26  Plane B vertical scroll (camY_B)
//   $FFFC2C  map width / stride in 256x256-pixel screens
//   $FFFC42  stage index * 2 (0 = Stage 1 .. 14 = Stage 8; 12 = Stage 7, including the factory)
//   $FFFC44  scene / sub-area index * 2
//   $FFFC55  not 0: the two planes change places, the street on the chip's plane A
//   $FFF082  P2 lives ($FFFF when inactive in 1P mode)
// The gameplay HUD is the top five rows of the window plane (VDP reg 17 = 0, reg 18 = $05); at the
// edges only its own pixels are moved (counters.ts).

import { streetObjects } from "../streets-of-rage/objects.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { isDark } from "../shared/fog.ts";
import { movedCounters } from "./counters.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** Lines covered by the top HUD window (VDP reg 18 = $05). */
export const HUD_LINES = 40;
/** The picture grows at a dark frame, or after this many frames in play in a row. */
const GROW_AFTER = 45;
/** Cells of a plane on the picture (below the HUD) that may differ from the map. */
export const MISMATCH_LIMIT = 24;
/** No stage has more scenes than this many past its first. */
const LAST_SCENE = 9;
/** Number of unpacked 2KB (32x32-cell) screens in work RAM ($FF0000-$FF9FFF). */
export const MAX_RAM_SCREENS = 20;
/** The screen number of the game's own empty screen. Its tile is blank, which tile 0 is not. */
const EMPTY_SCREEN = 20;

/** Work RAM addresses (identical on US and Japan/Europe builds). */
export const TWO_PLAYER_ADDR = 0xfc18;
export const SCROLL_AX_ADDR = 0xfc1a;
export const SCROLL_AY_ADDR = 0xfc1e;
export const SCROLL_BX_ADDR = 0xfc22;
export const SCROLL_BY_ADDR = 0xfc26;
export const STRIDE_ADDR = 0xfc2c;
export const STAGE_ADDR = 0xfc42;
export const SCENE_ADDR = 0xfc44;
export const SWAPPED_ADDR = 0xfc55;
export const P2_LIVES_ADDR = 0xf082;
/** Stage 7 (factory and elevator): stage index 6 -> $FFFC42 = 12. */
export const ELEVATOR_STAGE = 12;

export interface RomMapTables {
  readonly tableA: number;
  readonly tableB: number;
  readonly ptrTable: number;
  /** Camera limits: eight bytes per scene, the first word minus the street camera's furthest x. */
  readonly limits: number;
  /** Where each scene's scroll routine is, a word per scene. */
  readonly scrolls: number;
  /** How a scene starts: four bytes, whether plane B then plane A is drawn afresh, the map width, planes swapped. */
  readonly starts: number;
}

const STREAMER_SIG = [0x40, 0xe7, 0x00, 0x7c, 0x07, 0x00, 0x30, 0x38, 0xfc, 0x44] as const;

const KNOWN_BUILDS: readonly (RomMapTables & { readonly streamer: number })[] = [
  // US (Steam / Rev 00)
  { streamer: 0x3be0, tableA: 0x3df6, tableB: 0x3de4, ptrTable: 0x4092, limits: 0x3996, scrolls: 0x3178, starts: 0x9384 },
  // Japan / Europe (Bare Knuckle II)
  { streamer: 0x3be4, tableA: 0x3dfa, tableB: 0x3de8, ptrTable: 0x4096, limits: 0x399a, scrolls: 0x317c, starts: 0x93a2 },
];

function u16(mem: Uint8Array, at: number): number {
  return (mem[at] << 8) | mem[at + 1];
}

function s16(mem: Uint8Array, at: number): number {
  const v = u16(mem, at);
  return v >= 0x8000 ? v - 0x10000 : v;
}

function u32(mem: Uint8Array, at: number): number {
  return ((u16(mem, at) << 16) | u16(mem, at + 2)) >>> 0;
}

function word(ram: Uint8Array, at: number): number {
  return (ram[at & 0xffff] << 8) | ram[(at + 1) & 0xffff];
}

/** Match a verified build's ROM map tables, or return null on an unverified layout. */
export function romTables(rom: Uint8Array): RomMapTables | null {
  for (const b of KNOWN_BUILDS) {
    if (b.ptrTable + MAX_RAM_SCREENS * 4 > rom.length) continue;
    let ok = true;
    for (let i = 0; i < STREAMER_SIG.length; i++) {
      if (rom[b.streamer + i] !== STREAMER_SIG[i]) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    if (u32(rom, b.ptrTable) === 0xff0000) return b;
  }
  return null;
}

/** The current stage's list in one of the ROM's stage tables: each word is relative to itself. */
function stageList(rom: Uint8Array, table: number, ram: Uint8Array): number {
  const at = table + word(ram, STAGE_ADDR);
  return at + s16(rom, at);
}

/** Resolve the current stage/scene's ROM screen-grid pointer for layer 0 (A) or 1 (B), or -1. */
export function mapGridPtr(rom: Uint8Array, tables: RomMapTables, ram: Uint8Array, layer: number): number {
  const stageOff = word(ram, STAGE_ADDR);
  const sceneOff = word(ram, SCENE_ADDR);
  if ((stageOff & 1) !== 0 || stageOff > 16 || (sceneOff & 1) !== 0 || sceneOff > 16) return -1;
  const table = layer === 0 ? tables.tableA : tables.tableB;
  if (table + stageOff + 2 > rom.length) return -1;
  // The stage offset is relative to its entry, the scene offset to its table.
  const stagePtr = table + stageOff + s16(rom, table + stageOff);
  if (stagePtr < 0 || stagePtr + sceneOff + 2 > rom.length) return -1;
  const mapPtr = stagePtr + s16(rom, stagePtr + sceneOff);
  return mapPtr >= 0 && mapPtr < rom.length ? mapPtr : -1;
}

/**
 * The scroll routines that send plane A new columns as the camera moves, counted from the scroll
 * table (the same in both builds). With any other the plane keeps what it holds and wraps.
 */
const REDRAW_FRONT: readonly number[] = [0xa0, 0xc2, 0x1cc, 0x33e, 0x49e, 0x54c, 0x5fe, 0x648, 0x67a];

/**
 * The scroll routine of Stage 2's truck, which leaves plane A still. Past the console's picture the
 * plane holds a hole in the wall, put by until the camera words jump to it.
 */
const STILL_FRONT = 0x110;

/** Which of the game's two layers (0 = "A", 1 = "B", the street) the chip's plane shows. */
function layerOn(ram: Uint8Array, plane: number): number {
  return ram[SWAPPED_ADDR] ? 1 - plane : plane;
}

/** One plane's map: a row (or two) of screen numbers in ROM. */
interface PlaneMap {
  /** Where its screen numbers are, or -1 for a plane the game left blank. */
  readonly grid: number;
  /** Screens in a row. */
  readonly width: number;
  readonly rows: number;
  /** The first cell past what the game shows. */
  readonly end: number;
  /** Two screens drawn once, repeating for ever. */
  readonly wraps: boolean;
}

const BLANK: PlaneMap = { grid: -1, width: 0, rows: 0, end: 0, wraps: false };

function planeMap(rom: Uint8Array, tables: RomMapTables, ram: Uint8Array, plane: number): PlaneMap {
  const layer = layerOn(ram, plane);
  const step = word(ram, STRIDE_ADDR);
  const list = stageList(rom, layer ? tables.tableB : tables.tableA, ram);
  const gridOf = (scene: number) => list + s16(rom, list + scene * 2);
  const scene = word(ram, SCENE_ADDR) >> 1;
  if (!layer) {
    const scrolls = stageList(rom, tables.scrolls, ram);
    const routine = (n: number) => scrolls + n * 2 + s16(rom, scrolls + n * 2) - tables.scrolls;
    const redraws = (n: number) => REDRAW_FRONT.includes(routine(n));
    if (!redraws(scene)) {
      const starts = stageList(rom, tables.starts, ram);
      let drawn = scene;
      while (drawn > 0 && rom[starts + drawn * 4 + 1] === 0) drawn--;
      // Stage 1's alley follows a street that ended in empty screens, and they are what is left.
      if (redraws(drawn)) return BLANK;
      const still = routine(scene) === STILL_FRONT;
      return { grid: gridOf(drawn), width: 2, rows: 1, end: still ? (camXWord(ram, plane) + SCREEN_WIDTH) >> 3 : 64, wraps: !still };
    }
  }
  const grid = gridOf(scene);
  if (step) return { grid, width: step, rows: 2, end: step * 32, wraps: false };
  // The game gives no width for a map of one row. Plane B's then ends where the street camera can
  // show no more: at the limit of the last scene that shares its grid. Plane A's ends where the
  // next scene's grid begins.
  let last = scene;
  while (last < LAST_SCENE && gridOf(last + 1) === grid) last++;
  const width = Math.max(
    0,
    layer ? (SCREEN_WIDTH - s16(rom, stageList(rom, tables.limits, ram) + last * 8) + 255) >> 8 : gridOf(last + 1) - grid,
  );
  return { grid, width, rows: 1, end: width * 32, wraps: false };
}

/** The entry of cell (cellX, cellY) of a plane's map; the game's own empty entry where it has none. */
function entryAt(rom: Uint8Array, tables: RomMapTables, ram: Uint8Array, map: PlaneMap, cellX: number, cellY: number): number {
  const x = map.wraps ? cellX & 63 : cellX;
  const row = map.wraps ? 0 : cellY >> 5;
  const inside = map.grid >= 0 && x >= 0 && x < map.end && row >= 0 && row < map.rows;
  const id = inside ? rom[map.grid + row * map.width + (x >> 5)] & 0x3f : EMPTY_SCREEN;
  const ptr = u32(rom, tables.ptrTable + id * 4);
  if (id >= MAX_RAM_SCREENS) return ptr + 2 <= rom.length ? u16(rom, ptr) : 0;
  return word(ram, (ptr & 0xffff) + ((cellY & 31) * 32 + (cellX & 31)) * 2);
}

/** The name-table entry of world cell (cellX, cellY) of a plane, or the game's own empty entry outside its map. */
export function cellEntry(rom: Uint8Array, tables: RomMapTables, ram: Uint8Array, layer: number, cellX: number, cellY: number): number {
  return entryAt(rom, tables, ram, planeMap(rom, tables, ram, layer), cellX, cellY);
}

/** In single-player street gameplay (not title, menus, the Stage 7 lift, or two-player). */
export function inPlay(machine: Genesis, tables: RomMapTables | null): boolean {
  if (!tables) return false;
  const ram = machine.ram;
  if (word(ram, TWO_PLAYER_ADDR) !== 0) return false;
  if ((ram[P2_LIVES_ADDR] & 0x80) === 0) return false;
  const stageOff = word(ram, STAGE_ADDR);
  if (
    (stageOff & 1) !== 0 ||
    stageOff > 14 ||
    (stageOff === ELEVATOR_STAGE && (word(ram, SCENE_ADDR) >= 6 || word(ram, STRIDE_ADDR) !== 0))
  )
    return false;
  const stride = word(ram, STRIDE_ADDR);
  if (stride === 1 || stride > 64) return false;
  const reg = machine.vdp.reg;
  if ((reg[12] & 0x81) !== 0x81 || (reg[16] & 0x33) !== 0x01 || (reg[11] & 4) !== 0) return false;
  if (reg[17] !== 0 || reg[18] !== 0x05) return false;
  return mapGridPtr(machine.rom, tables, ram, 0) >= 0 && mapGridPtr(machine.rom, tables, ram, 1) >= 0;
}

/** A plane's horizontal scroll for picture line `line`, as the chip will use it. */
function hScroll(machine: Genesis, layer: number, line: number): number {
  const v = machine.vdp;
  const mode = v.reg[11] & 3;
  const at = ((v.reg[13] & 0x3f) << 10) + (mode === 0 ? 0 : mode === 3 ? line : line & ~7) * 4 + layer * 2;
  return ((v.vram[at] << 8) | v.vram[at + 1]) & 0x3ff;
}

/** A plane's vertical scroll: one word per plane. */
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

function camXWord(ram: Uint8Array, layer: number): number {
  return (0x10000 - word(ram, layerOn(ram, layer) === 0 ? SCROLL_AX_ADDR : SCROLL_BX_ADDR)) & 0xffff;
}

function camYWord(ram: Uint8Array, layer: number): number {
  return s16(ram, layerOn(ram, layer) === 0 ? SCROLL_AY_ADDR : SCROLL_BY_ADDR);
}

/**
 * Cells of a plane wholly on the console's picture below the top HUD that differ from the map,
 * with the scroll now in video memory. Stops counting past `limit`; returns max int when blank.
 */
export function planeMismatches(machine: Genesis, tables: RomMapTables, layer: number, limit = 0x7fffffff): number {
  const ram = machine.ram;
  const vdp = machine.vdp;
  const vram = vdp.vram;
  const base = layer ? (vdp.reg[4] & 0x07) << 13 : (vdp.reg[2] & 0x38) << 10;
  const map = planeMap(machine.rom, tables, ram, layer);
  const camY = nearest(camYWord(ram, layer), vScroll(machine, layer), 256);
  let bad = 0;
  let drawn = 0;
  for (let cy = (camY + HUD_LINES + 7) >> 3; cy < (camY + SCREEN_HEIGHT) >> 3; cy++) {
    const line = cy * 8 - camY;
    const h = hScroll(machine, layer, line);
    if (hScroll(machine, layer, line + 7) !== h) continue;
    const camX = nearest(camXWord(ram, layer), -h, 512);
    for (let cx = (camX + 7) >> 3; cx < (camX + SCREEN_WIDTH) >> 3; cx++) {
      const at = base + ((cy & 31) * 64 + (cx & 63)) * 2;
      const entry = (vram[at] << 8) | vram[at + 1];
      if (entry !== 0) drawn++;
      if (entry !== entryAt(machine.rom, tables, ram, map, cx, cy) && ++bad > limit) return bad;
    }
  }
  return drawn === 0 ? 0x7fffffff : bad;
}

/** True when this frame may be wide: in play, and both planes match the map. */
export function mapShown(machine: Genesis, tables: RomMapTables | null): boolean {
  if (!tables || !inPlay(machine, tables)) return false;
  return (
    planeMismatches(machine, tables, 1, MISMATCH_LIMIT) <= MISMATCH_LIMIT &&
    planeMismatches(machine, tables, 0, MISMATCH_LIMIT) <= MISMATCH_LIMIT
  );
}

export class StreetsOfRage2WideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = false;
  readonly movesPanels = true;
  readonly topPanel = HUD_LINES;
  readonly topPanelSplit = 144;
  get topPanelInMiddle() {
    return !this.panelsAtEdges;
  }
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 1;
  /** Colour 1: black, past the level's ends. */
  readonly coverRgb = new Uint8Array([0, 0, 0, 0, 0, 0]);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  private on = false;
  private waited = 0;
  private readonly maps: PlaneMap[] = [BLANK, BLANK];
  private readonly machine: Genesis;
  private readonly tables: RomMapTables | null;

  constructor(machine: Genesis) {
    this.machine = machine;
    streetObjects(machine, this, hScroll);
    movedCounters(machine, this);
    this.tables = romTables(machine.rom);
  }

  cover(cellX: number, cellY: number): number {
    const street = this.maps[this.primary];
    return cellX < 0 || cellY < 0 || cellX >= street.end || cellY >> 5 >= street.rows ? 1 : 0;
  }

  ready(_renderer: WideRenderer): boolean {
    if (!this.on || !this.tables || isDark(this.machine) || !mapShown(this.machine, this.tables)) return false;
    this.primary = layerOn(this.machine.ram, 1);
    for (let layer = 0; layer < 2; layer++) this.maps[layer] = planeMap(this.machine.rom, this.tables, this.machine.ram, layer);
    return true;
  }

  tile(layer: number, cellX: number, cellY: number): number {
    return this.tables ? entryAt(this.machine.rom, this.tables, this.machine.ram, this.maps[layer], cellX, cellY) : 0;
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer || !this.tables) return false;
    const want = !this.forceConsole && (this.viewWidth > SCREEN_WIDTH || this.viewHeight > SCREEN_HEIGHT);
    const good = want && mapShown(this.machine, this.tables);
    if (!good) {
      this.on = false;
      this.waited = 0;
    } else if (!this.on && (isDark(this.machine) || ++this.waited > GROW_AFTER)) {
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
    const vdp = this.machine.vdp;
    const table = (vdp.reg[5] & 0x7e) << 9;
    for (let n = 0; n < 80; n++) {
      const x = ((vdp.vram[(table + n * 8 + 6) & 0xffff] << 8) | vdp.vram[(table + n * 8 + 7) & 0xffff]) & 0x1ff;
      this.spriteSet[n] = x === 0 ? 1 : 0;
      this.spriteEntry[n * 4 + 1] = 0x4000;
    }
    for (let layer = 0; layer < 2; layer++) {
      const h = hScroll(this.machine, layer, HUD_LINES);
      const v = vScroll(this.machine, layer);
      const sx = nearest(camXWord(ram, layer), -h, 512);
      const sy = nearest(camYWord(ram, layer), v, 256);
      this.originX[layer] = sx;
      this.originY[layer] = sy;
      this.scrollX[layer] = h;
      this.scrollY[layer] = v;
    }
  }
}

export function wideView(machine: Genesis): StreetsOfRage2WideView {
  return new StreetsOfRage2WideView(machine);
}
