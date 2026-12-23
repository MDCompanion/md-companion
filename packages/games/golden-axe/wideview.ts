// Golden Axe's wide view: in scrolling stages, plane B (the stage background) is drawn past the
// console's picture from the unpacked stage map in work RAM ($FF4000, fixed row stride 128 bytes,
// one byte per 16x16 metatile) and the ROM metatile table pointed to by $FFC214 (8 bytes per
// metatile: TL, TR, BL, BR name-table entries). Plane A holds the fixed HUD over the stage
// picture. Its counters can move to the edges. The console's size is kept on the title, mode,
// character select, world map, duel and ending screens. Pure. Never writes game memory.
// The camp after Stage 1 is that stage's last screen, drawn wide like the rest of it.
//
// Camera and stage layout words in work RAM (identical on World Rev 00 and Rev 01):
//   $FFC202: map width in 16x16 metatiles (e.g. 96 for Stage 1 = 1536 px)
//   $FFC210: camera X in pixels (plane B HScroll is -cameraX at $FFC21E)
//   $FFC214: ROM pointer to the stage's 16x16 metatile table
//   $FFC21C: camera Y in pixels (plane B VScroll)
//   $FFC226: max camera Y (mapHeight * 16 - 224)
//   $FFC228: max camera X (mapWidth * 16 - 320)

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { GoldenAxeLines } from "./objects.ts";
import { isDark } from "../shared/fog.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The picture grows at a dark frame, or after this many frames in play in a row. */
const GROW_AFTER = 45;
/** Cells of plane B on the console's picture that may differ from the unpacked map. */
export const MISMATCH_LIMIT = 24;
/** Unpacked stage map in work RAM (one byte per 16x16 metatile, fixed 128-byte row stride). */
export const MAP_RAM = 0x4000;
export const MAP_STRIDE = 128;
/** The solid black tile the game closes and opens a scene with, from the border inwards, on plane A. */
const WIPE_TILE = 0x55e;
/** The counters' own tiles on plane A: bars, faces, digits and letters. */
const FIRST_COUNTER = 0x55f;
const LAST_COUNTER = 0x5a0;
/** Their letters, A to Y. */
const LETTER_A = 0x58b;
const LETTER_Y = 0x599;
/** Opaque black, as the renderer packs a pixel. */
const BLACK = new Uint32Array(Uint8Array.of(0, 0, 0, 255).buffer)[0];
/** Work-RAM camera and stage-layout addresses (shared by Rev 00 and Rev 01). */
export const MAP_WIDTH = 0xc202;
export const CAM_X = 0xc210;
export const META_PTR = 0xc214;
export const CAM_Y = 0xc21c;
export const MAX_Y = 0xc226;
export const MAX_X = 0xc228;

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

function hScroll(machine: Genesis, layer: number): number {
  const vdp = machine.vdp;
  const base = (vdp.reg[13] & 0x3f) << 10;
  const at = (base + layer * 2) & 0xffff;
  return ((vdp.vram[at] << 8) | vdp.vram[(at + 1) & 0xffff]) & 0x3ff;
}

function vScroll(machine: Genesis, layer: number): number {
  return machine.vdp.vsram[layer] & 0x3ff;
}

/** Stage dimensions in 16x16 metatiles: [width, height]. */
export function mapSize(ram: Uint8Array): [number, number] {
  return [word(ram, MAP_WIDTH), (word(ram, MAX_Y) + SCREEN_HEIGHT) >> 4];
}

/** True when the stage-layout words describe a scrolling stage (wider than one 320px screen). */
export function layoutSane(ram: Uint8Array, romLength: number): boolean {
  const wMeta = word(ram, MAP_WIDTH);
  if (wMeta <= 20 || wMeta > MAP_STRIDE) return false;
  const maxX = word(ram, MAX_X);
  if (maxX !== wMeta * 16 - SCREEN_WIDTH) return false;
  const maxY = word(ram, MAX_Y);
  if (maxY > 288 || (maxY & 15) !== 0) return false;
  const metaBase = long(ram, META_PTR);
  if (metaBase < 0x200 || (metaBase & 1) !== 0 || metaBase + 0x800 > romLength) return false;
  return true;
}

/** Name-table entry for plane B cell (cellX, cellY) from the unpacked stage map, or 0 outside it. */
export function cellEntry(rom: Uint8Array, ram: Uint8Array, cellX: number, cellY: number): number {
  const [wMeta, hMeta] = mapSize(ram);
  const mx = cellX >> 1;
  const my = cellY >> 1;
  if (mx < 0 || mx >= wMeta || my < 0 || my >= hMeta) return 0;
  const metaIdx = ram[(MAP_RAM + my * MAP_STRIDE + mx) & 0xffff];
  const metaBase = long(ram, META_PTR);
  const quad = ((cellY & 1) << 1) | (cellX & 1);
  return romWord(rom, metaBase + metaIdx * 8 + quad * 2);
}

/** The world pixel congruent to `plane` (mod `page`) nearest to `want`. */
function nearest(want: number, plane: number, page: number): number {
  let x = (want & ~(page - 1)) + (plane & (page - 1));
  if (x - want > page >> 1) x -= page;
  if (want - x > page >> 1) x += page;
  return x;
}

/** True when the VDP and work-RAM state are in a scrolling stage (not title, menus, map or bonus). */
export function inPlay(machine: Genesis): boolean {
  const r = machine.vdp.reg;
  if ((r[12] & 0x81) !== 0x81) return false; // H40 (320px) only; title/menus/select are H32
  if ((r[11] & 7) !== 0) return false; // whole-screen scroll only
  if ((r[16] & 3) !== 1) return false; // 64-cell-wide plane
  if (!layoutSane(machine.ram, machine.rom.length)) return false;
  const camX = word(machine.ram, CAM_X);
  const camY = word(machine.ram, CAM_Y);
  const hsB = hScroll(machine, 1);
  const vsB = vScroll(machine, 1);
  if (Math.abs(nearest(camX, -hsB, 512) - camX) > 16) return false;
  if (Math.abs(nearest(camY, vsB, 512) - camY) > 16) return false;
  return true;
}

/** Name-table entry of a cell of plane A, which never scrolls in this game. */
function panelCell(machine: Genesis, x: number, y: number): number {
  return word(machine.vdp.vram, ((machine.vdp.reg[2] & 0x38) << 10) + y * 128 + x * 2);
}

/** True while a scene closes or opens: the wipe's outer ring is the first part to come and the last to go. */
export function wiping(machine: Genesis): boolean {
  return (panelCell(machine, 0, 0) & 0x7ff) === WIPE_TILE && (panelCell(machine, 39, 27) & 0x7ff) === WIPE_TILE;
}

/** True while the continue prompt is up: it writes its credits line in the row above the bottom counters. Magic draws there too, but not with letters. */
export function prompting(machine: Genesis): boolean {
  for (let x = 0; x < 40; x++) {
    const tile = panelCell(machine, x, 24) & 0x7ff;
    if (tile >= LETTER_A && tile <= LETTER_Y) return true;
  }
  return false;
}

/**
 * True when rows first to last of plane A hold counters and nothing else. A magic spell takes the
 * counters away and draws its fire on the same rows: that belongs where the console shows it.
 */
export function countersOnly(machine: Genesis, first: number, last: number): boolean {
  for (let y = first; y <= last; y++)
    for (let x = 0; x < 40; x++) {
      const tile = panelCell(machine, x, y) & 0x7ff;
      if (tile && (tile < FIRST_COUNTER || tile > LAST_COUNTER)) return false;
    }
  return true;
}

/**
 * The row just below the map, which a spell shows by shaking the picture 4 pixels past the bottom.
 * The plane holds the game's own ground there, but only for the 64 columns round the camera. A wider
 * picture shows more: a column whose last map row is not the plane's repeats the map's last metatile.
 */
function belowMap(machine: Genesis, x: number, end: number): number {
  const plane = (y: number) => word(machine.vdp.vram, ((machine.vdp.reg[4] & 7) << 13) + (y & 63) * 128 + (x & 63) * 2);
  const entry = plane(end);
  if (!entry || plane(end - 1) === cellEntry(machine.rom, machine.ram, x, end - 1)) return entry;
  return cellEntry(machine.rom, machine.ram, x, end - 2);
}

// The two ground patches in Stage 5 are stamped on the live plane, not
// written back into the metatile map. Only accept their own tile range.
function ground(machine: Genesis, x: number, y: number): number {
  const end = mapSize(machine.ram)[1] * 2;
  if (y >= end) return belowMap(machine, x, end);
  if (word(machine.ram, 0xfe2c) === 4 && ((x >= 16 && x < 22 && y >= 14 && y < 18) || (x >= 19 && x < 25 && y >= 18 && y < 22))) {
    const base = (machine.vdp.reg[4] & 7) << 13;
    const entry = word(machine.vdp.vram, base + y * 128 + x * 2);
    const tile = entry & 0xf7ff;
    if (tile >= 0x6001 && tile <= 0x6011) return entry;
  }
  return cellEntry(machine.rom, machine.ram, x, y);
}

/** Count visible plane B cells that disagree with the unpacked map (stops early past `limit`). */
export function planeBMismatches(machine: Genesis, limit = MISMATCH_LIMIT): number {
  const r = machine.vdp.reg;
  const base = (r[4] & 0x07) << 13;
  const planeW = [32, 64, 32, 128][r[16] & 3];
  const planeH = [32, 64, 32, 128][(r[16] >> 4) & 3];
  const camX = nearest(word(machine.ram, CAM_X), -hScroll(machine, 1), 512);
  const camY = nearest(word(machine.ram, CAM_Y), vScroll(machine, 1), 512);
  const baseX = camX >> 3;
  const baseY = camY >> 3;
  let bad = 0;
  let drawn = 0;
  for (let row = 0; row < 28; row++) {
    const cy = baseY + row;
    const vy = ((cy % planeH) + planeH) % planeH;
    for (let col = 0; col < 40; col++) {
      const cx = baseX + col;
      const vx = ((cx % planeW) + planeW) % planeW;
      const off = (base + (vy * planeW + vx) * 2) & 0xffff;
      const vramEntry = (machine.vdp.vram[off] << 8) | machine.vdp.vram[(off + 1) & 0xffff];
      const mapEntry = ground(machine, cx, cy);
      if ((vramEntry & 0x7ff) !== 0 || (mapEntry & 0x7ff) !== 0) drawn++;
      if (vramEntry !== mapEntry && ++bad > limit) return bad;
    }
  }
  return drawn === 0 ? 0x7fffffff : bad;
}

/** True when plane B matches the unpacked map closely enough to draw the margins. */
export function mapShown(machine: Genesis): boolean {
  return inPlay(machine) && planeBMismatches(machine, MISMATCH_LIMIT) <= MISMATCH_LIMIT;
}

export class GoldenAxeWideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = true;
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 1;
  /** Colour 1: black, past the stage's ends. */
  readonly coverRgb = new Uint8Array([0, 0, 0, 0, 0, 0]);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  private on = false;
  private waited = 0;
  private maxCol = 0;
  private maxRow = 0;
  /** True while a spell's shaking shows the row below the map. */
  private pastMap = false;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    const renderer = wideRenderer(machine);
    if (!renderer) return;
    const draw = renderer.renderLine.bind(renderer);
    renderer.renderLine = (y) => {
      draw(y);
      if (renderer.map !== this || !renderer.mapDrawn) return;
      if (y === SCREEN_HEIGHT - 1 && this.pastMap) this.blackBelow(renderer);
      if (!(machine.vdp.reg[1] & 0x40)) return;
      const row = (renderer.top + y) * renderer.outWidth;
      const start = renderer.left - nearest(this.originX[1], -hScroll(machine, 1), 512);
      if (start > 0) GoldenAxeLines.edgeObjects(renderer, row, y, 0, start);
      const end = start + this.maxCol * 8;
      if (end < renderer.outWidth) GoldenAxeLines.edgeObjects(renderer, row, y, end, renderer.outWidth);
      const top = y >= 8 && y < 32 && countersOnly(machine, 1, 3);
      const bottom = y >= 200 && y < 216 && countersOnly(machine, 25, 26) && !prompting(machine);
      if (this.panelsAtEdges && (top || bottom)) GoldenAxeLines.moveCounters(renderer, row, machine.vdp.reg[7] & 63);
    };
  }

  cover(cellX: number, cellY: number): number {
    return cellX < 0 || cellY < 0 || cellX >= this.maxCol || cellY >= this.maxRow ? 1 : 0;
  }

  ready(_renderer: WideRenderer): boolean {
    // Asked here, not in `place`: the game writes a shake's scroll after `beforeFrame`.
    const rows = mapSize(this.machine.ram)[1] * 2;
    this.pastMap = nearest(word(this.machine.ram, CAM_Y), vScroll(this.machine, 1), 512) + SCREEN_HEIGHT > rows * 8;
    this.maxRow = this.pastMap ? rows + 1 : rows;
    return this.on && !isDark(this.machine) && !wiping(this.machine) && mapShown(this.machine);
  }

  tile(layer: number, cellX: number, cellY: number): number {
    // Plane A holds the fixed HUD over the stage picture; keep it transparent in the margins.
    if (layer === 0) return 0;
    return ground(this.machine, cellX, cellY);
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

  /** The console shows only the top of the row below the map. A taller picture has room for the rest of it: black, as at any other time. */
  private blackBelow(renderer: WideRenderer): void {
    const { pixels, outWidth, chip } = renderer;
    const first = renderer.top + SCREEN_HEIGHT;
    for (let row = first; row < Math.min(first + 8, renderer.outHeight); row++) {
      pixels.fill(BLACK, row * outWidth, (row + 1) * outWidth);
      if (!chip?.active) continue;
      chip.dirty[row] = chip.changed[row] = 1;
      chip.reference?.fill(BLACK, row * outWidth, (row + 1) * outWidth);
    }
  }

  private place(): void {
    const ram = this.machine.ram;
    this.maxCol = mapSize(ram)[0] * 2;
    this.originX[0] = 0;
    this.originY[0] = 0;
    this.scrollX[0] = hScroll(this.machine, 0);
    this.scrollY[0] = vScroll(this.machine, 0);
    const hsB = hScroll(this.machine, 1);
    const vsB = vScroll(this.machine, 1);
    this.originX[1] = nearest(word(ram, CAM_X), -hsB, 512);
    this.originY[1] = nearest(word(ram, CAM_Y), vsB, 512);
    this.scrollX[1] = hsB;
    this.scrollY[1] = vsB;
  }
}

export function wideView(machine: Genesis): GoldenAxeWideView {
  return new GoldenAxeWideView(machine);
}
