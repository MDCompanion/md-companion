// Golden Axe II's wide view: in scrolling stages, plane A (the stage foreground) is drawn past
// the console's picture from the stage's chunked ROM map. Each chunk is 10x14 metatiles (160x224
// pixels, 140 bytes); each metatile is 16x16 pixels (4 VDP nametable words). Plane B holds the
// fixed bottom HUD on rows 24-26, left out of the margins, and Stage 4's lava, which goes on there.
// The camp after a stage is that stage's last screen, drawn wide too. The console's size is kept
// on the title, mode select, character select, world map and ending screens. Pure. Never
// writes game memory.
//
// Stage camera and map record in work RAM ($FF1FD4):
//   $FF1FD4: -cameraX (plane A HScroll word)
//   $FF1FD8: cameraY (plane A VScroll word)
//   $FF1FDE: worldX = cameraX + 160 (chunk column 0 is a 160px empty border)
//   $FF1FE2: ROM pointer to chunk index grid (1 byte per 160x224 chunk; 0 = empty border)
//   $FF1FE6: ROM pointer to 32-bit chunk pointer table (low 19 bits = chunk ROM address, top 4
//            bits = metatile-set index into the table at $FF1FEE)
//   $FF1FEC: chunk grid width (word, including left and right empty border columns)
//   $FF1FEE: ROM pointer to 8-byte metatile-set descriptors (long mtTable, word baseTile, word attr)

import { AxeTwoLines } from "./objects.ts";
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
/** Chunk dimensions in 16x16 metatiles (160x224 px per chunk). */
export const CHUNK_W_META = 10;
export const CHUNK_H_META = 14;
/** Work-RAM camera and stage-layout addresses. */
export const CAM_Y = 0x1fd8;
export const WORLD_X = 0x1fde;
export const WORLD_Y = 0x1fe0;
export const GRID_PTR = 0x1fe2;
export const CHUNK_TABLE = 0x1fe6;
export const GRID_W = 0x1fec;
export const META_HEADER = 0x1fee;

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

/** True when the stage-layout pointers describe a scrolling stage (more than one 320px screen). */
export function layoutSane(ram: Uint8Array, romLength: number): boolean {
  const gridW = word(ram, GRID_W);
  if (gridW <= 4 || gridW > 64) return false;
  const worldX = word(ram, WORLD_X);
  if (worldX < 159 || worldX > gridW * 160) return false;
  const gridPtr = long(ram, GRID_PTR);
  const chunkTable = long(ram, CHUNK_TABLE);
  const metaHeader = long(ram, META_HEADER);
  if (gridPtr < 0x200 || gridPtr + gridW * 2 >= romLength) return false;
  if (chunkTable < 0x200 || (chunkTable & 1) !== 0 || chunkTable + 8 >= romLength) return false;
  if (metaHeader < 0x200 || (metaHeader & 1) !== 0 || metaHeader + 8 >= romLength) return false;
  return true;
}

/** Chunk index in the stage grid for 8x8 cell (cellX, cellY), or 0 outside the stage. */
export function chunkAt(rom: Uint8Array, ram: Uint8Array, cellX: number, cellY: number): number {
  const gridW = word(ram, GRID_W);
  const mx = cellX >> 1;
  const my = cellY >> 1;
  const cx = Math.floor(mx / CHUNK_W_META) + 1;
  const cy = Math.floor(my / CHUNK_H_META) + 1;
  if (cx < 1 || cx >= gridW - 1 || cy < 1 || cy > 2) return 0;
  const idxAt = long(ram, GRID_PTR) + cy * gridW + cx;
  if (idxAt < 0 || idxAt >= rom.length) return 0;
  return rom[idxAt];
}

/**
 * True for the one row of cells just above or below the stage map. A spell can shake the picture a
 * pixel past the map there, and the console then shows what the plane holds, which the map cannot say.
 */
export function besideMap(rom: Uint8Array, ram: Uint8Array, cellX: number, cellY: number): boolean {
  if (chunkAt(rom, ram, cellX, cellY) !== 0) return false;
  return chunkAt(rom, ram, cellX, cellY - 1) !== 0 || chunkAt(rom, ram, cellX, cellY + 1) !== 0;
}

/** Cells from the plane's row 0 to the map's. The chip's scroll wraps on its own, and each stage starts at a different height within its first chunk. */
function mapOffsetY(ram: Uint8Array): number {
  return (word(ram, WORLD_Y) - 480 - ((word(ram, CAM_Y) << 16) >> 16)) >> 3;
}

/** The entry a plane (0 = A, 1 = B) holds at a cell. Both are 64 cells wide in play, and come round after that. */
function planeEntry(machine: Genesis, layer: number, cellX: number, cellY: number): number {
  const r = machine.vdp.reg;
  const base = layer ? (r[4] & 7) << 13 : (r[2] & 0x38) << 10;
  const rows = [32, 64, 32, 128][(r[16] >> 4) & 3];
  return word(machine.vdp.vram, base + (cellY & (rows - 1)) * 128 + (cellX & 63) * 2);
}

/**
 * The column where a line of the counters is parted for the two edges: the middle, or past the end
 * of a text that crosses it (the continue prompt's credits), which then stays with the left part.
 */
export function countersSplit(machine: Genesis, y: number): number {
  const row = (y + vScroll(machine, 1)) >> 3;
  const ink = (x: number) => {
    const entry = planeEntry(machine, 1, x, row);
    return (entry & 0xe000) === 0x8000 && (entry & 0x7ff) !== 0;
  };
  let x = 20;
  // Cells up to one blank apart are one text. The two players' counters are further apart.
  while (x < 40 && ((ink(x - 1) && (ink(x) || ink(x + 1))) || (ink(x - 2) && ink(x)))) x++;
  return x;
}

/** Name-table entry for plane A cell (cellX, cellY) from the stage's chunked ROM map, or 0 outside it. */
export function cellEntry(rom: Uint8Array, ram: Uint8Array, cellX: number, cellY: number): number {
  const chunkIdx = chunkAt(rom, ram, cellX, cellY);
  if (chunkIdx === 0) return 0;
  const mx = cellX >> 1;
  const my = cellY >> 1;
  const lx = ((mx % CHUNK_W_META) + CHUNK_W_META) % CHUNK_W_META;
  const ly = ((my % CHUNK_H_META) + CHUNK_H_META) % CHUNK_H_META;
  const rawPtr = romLong(rom, long(ram, CHUNK_TABLE) + chunkIdx * 4);
  const chunkPtr = rawPtr & 0x7ffff;
  const setIdx = (rawPtr >>> 28) & 0x0f;
  const metaHeader = long(ram, META_HEADER) + setIdx * 8;
  const mtTable = romLong(rom, metaHeader);
  const baseTile = romWord(rom, metaHeader + 4);
  const attr = romWord(rom, metaHeader + 6);
  const mtAt = chunkPtr + ly * CHUNK_W_META + lx;
  if (mtAt < 0 || mtAt >= rom.length) return 0;
  const mtIdx = rom[mtAt];
  const quad = ((cellY & 1) << 1) | (cellX & 1);
  return (romWord(rom, mtTable + mtIdx * 8 + quad * 2) + baseTile) | attr;
}

/** True when the VDP and work-RAM state are in a scrolling stage (not title, menus, map or ending). */
export function inPlay(machine: Genesis): boolean {
  const r = machine.vdp.reg;
  if ((r[12] & 0x81) !== 0x81) return false; // H40 (320px)
  if ((r[11] & 4) !== 0) return false; // whole-screen vertical scroll
  if ((r[16] & 3) !== 1) return false; // 64-cell-wide plane
  if (!layoutSane(machine.ram, machine.rom.length)) return false;
  const camX = word(machine.ram, WORLD_X) - 160;
  const camY = word(machine.ram, CAM_Y);
  const hsA = hScroll(machine, 0, 100);
  const vsA = vScroll(machine, 0);
  if (Math.abs(nearest(camX, -hsA, 512) - camX) > 16) return false;
  if (Math.abs(nearest(camY, vsA, 256) - camY) > 16) return false;
  return true;
}

/** Count visible plane A cells that disagree with the ROM map (stops early past `limit`). */
export function planeAMismatches(machine: Genesis, limit = MISMATCH_LIMIT): number {
  const r = machine.vdp.reg;
  const base = (r[2] & 0x38) << 10;
  const planeW = [32, 64, 32, 128][r[16] & 3];
  const planeH = [32, 64, 32, 128][(r[16] >> 4) & 3];
  const camX = nearest(word(machine.ram, WORLD_X) - 160, -hScroll(machine, 0, 100), 512);
  const camY = nearest((word(machine.ram, CAM_Y) << 16) >> 16, vScroll(machine, 0), planeH * 8);
  const baseX = camX >> 3;
  const baseY = camY >> 3;
  const offsetY = mapOffsetY(machine.ram);
  let bad = 0;
  let drawn = 0;
  for (let row = 0; row < 28; row++) {
    const cy = baseY + row;
    const vy = ((cy % planeH) + planeH) % planeH;
    for (let col = 0; col < 40; col++) {
      const cx = baseX + col;
      // Stages 3 and 4 begin one pixel before column zero, on border art.
      if (cx < 0) continue;
      if (besideMap(machine.rom, machine.ram, cx, cy + offsetY)) continue;
      const vx = ((cx % planeW) + planeW) % planeW;
      const off = (base + (vy * planeW + vx) * 2) & 0xffff;
      const vramEntry = (machine.vdp.vram[off] << 8) | machine.vdp.vram[(off + 1) & 0xffff];
      const mapEntry = cellEntry(machine.rom, machine.ram, cx, cy + offsetY);
      if ((vramEntry & 0x7ff) !== 0 || (mapEntry & 0x7ff) !== 0) drawn++;
      if (vramEntry !== mapEntry && ++bad > limit) return bad;
    }
  }
  return drawn === 0 ? 0x7fffffff : bad;
}

/** True when plane A matches the ROM map closely enough to draw the margins. */
export function mapShown(machine: Genesis): boolean {
  return inPlay(machine) && planeAMismatches(machine, MISMATCH_LIMIT) <= MISMATCH_LIMIT;
}

export class GoldenAxe2WideView implements WideViewRules, MapSource {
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
  /** Colour 1: black, past the stage's ends (empty border chunk 0). */
  readonly coverRgb = new Uint8Array([0, 0, 0, 0, 0, 0]);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  private on = false;
  private waited = 0;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    const renderer = wideRenderer(machine);
    if (!renderer) return;
    const draw = renderer.renderLine.bind(renderer);
    renderer.renderLine = (y) => {
      draw(y);
      if (renderer.map !== this || !renderer.mapDrawn || !(machine.vdp.reg[1] & 64)) return;
      const row = (renderer.top + y) * renderer.outWidth;
      const start = renderer.left - nearest(this.originX[0], -hScroll(machine, 0, y), 512);
      const end = start + (word(machine.ram, GRID_W) - 2) * 160;
      if (start > 0) AxeTwoLines.edgeObjects(renderer, row, y, 0, start);
      if (end < renderer.outWidth) AxeTwoLines.edgeObjects(renderer, row, y, end, renderer.outWidth);
      if (this.panelsAtEdges && y >= 192 && y < 216)
        AxeTwoLines.counters(renderer, row, machine.vdp.reg[7] & 63, countersSplit(machine, y) * 8);
    };
  }

  cover(cellX: number, cellY: number): number {
    return chunkAt(this.machine.rom, this.machine.ram, cellX, cellY) === 0 && !this.shaken(cellX, cellY) ? 1 : 0;
  }

  ready(_renderer: WideRenderer): boolean {
    return this.on && !isDark(this.machine) && mapShown(this.machine);
  }

  tile(layer: number, cellX: number, cellY: number): number {
    if (layer === 1) return this.behind(cellX, cellY);
    if (this.shaken(cellX, cellY)) return planeEntry(this.machine, 0, cellX, cellY - mapOffsetY(this.machine.ram));
    return cellEntry(this.machine.rom, this.machine.ram, cellX, cellY);
  }

  /**
   * Plane B goes on in the sides as the plane holds it: the lava behind Stage 4, repeated over the
   * whole plane, or a spell's whirlwind. The counters' rows and the unused ones below stay empty.
   */
  private behind(cellX: number, cellY: number): number {
    const row = cellY & 31;
    if (row >= 24 && row < 30) return 0;
    const entry = planeEntry(this.machine, 1, cellX, cellY);
    // A picture wider than the plane comes round to the same cells: the lava may, a spell (in front, by its priority bit) not.
    const col = cellX - (this.originX[1] >> 3);
    return entry & 0x8000 && (col < -12 || col >= 52) ? 0 : entry;
  }

  /** A cell of the row a shake uncovers. In a taller view the map ends in black. */
  private shaken(cellX: number, cellY: number): boolean {
    return this.viewHeight <= SCREEN_HEIGHT && besideMap(this.machine.rom, this.machine.ram, cellX, cellY);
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
    this.originX[0] = nearest(word(ram, WORLD_X) - 160, -hsA, 512);
    const planeY = word(ram, CAM_Y);
    this.originY[0] = word(ram, WORLD_Y) - 480 + nearest(planeY, vsA, planeH * 8) - planeY;
    this.scrollX[0] = hsA;
    this.scrollY[0] = vsA;
    // Plane B's cells are the plane's own.
    this.scrollX[1] = hScroll(this.machine, 1, 100);
    this.scrollY[1] = vScroll(this.machine, 1);
    this.originX[1] = -this.scrollX[1];
    this.originY[1] = this.scrollY[1];
  }
}

export function wideView(machine: Genesis): GoldenAxe2WideView {
  return new GoldenAxe2WideView(machine);
}
