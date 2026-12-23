// Streets of Rage 3's wide view: in single-player street stages, each plane is drawn past the
// console's picture from the level's 256x256-pixel screens unpacked in work RAM ($FF0000+), through
// the renderer's "map" source. Each plane has a camera and a 16-wide grid of screen offsets of its
// own. The rows the game does not take from the grid (sky, sea, lights) fill from video memory.
// Keeps the console's picture everywhere else (intro, title, menus, character select, two-player
// play, cutscenes, and the ending). Pure. Never writes the game's memory.
//
// Either plane can hold the street: both do in Stage 1's warehouses and Stage 2's street, Plane B
// alone on the quay (Plane A stands still there, with a boat on it) and in the disco (lights on
// Plane A), Plane A alone in the bar.
//
// Work RAM addresses match on all four verified releases (US, Europe Apr 1994, Europe May 1994,
// and Japan Bare Knuckle III):
//   $FF8890  Plane A camera x (unsigned word)
//   $FF8894  Plane A camera y (unsigned word)
//   $FF8C00  16-wide grid of 16-bit byte offsets into work RAM ($FF0000 + offset) per 256x256 screen
//   $FF8880, $FF8884, $FF8A00  the same three for Plane B
//   $FF885A, $FF885E  rows at the top and the bottom of the picture that Plane B does not take from its grid
//   $FFDF00  P1 entity state ($0002 when active in play)
//   $FFE000  P2 entity state ($005C when inactive in 1P mode)
//   $FFFB04  stage index (0 = Stage 1 .. 6 = Stage 7)
//   $FF8819  not 0 when the counters are on Plane A (Stage 2), 0 when they are on Plane B
// The counters are alone on the top five rows (lines 0-39) of their plane, which stand still. The
// other plane carries on behind them, so only the counters are moved to the edges (lines.ts).

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { isDark } from "../shared/fog.ts";
import { HUD_LINES, streetLines } from "./lines.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { WideRenderer } from "../../wideview/render.ts";
import type { StreetMap } from "./lines.ts";

export { HUD_LINES };

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The picture grows at a dark frame, or after this many frames in play in a row. */
const GROW_AFTER = 45;
/** Cells of Plane A on the picture (below the HUD) that may differ from the map. */
export const MISMATCH_LIMIT = 24;

/** Work RAM addresses (identical across US, Europe Apr/May 1994, and Japan Bare Knuckle III). */
export const CAM_AX_ADDR = 0x8890;
export const CAM_AY_ADDR = 0x8894;
export const GRID_ADDR = 0x8c00;
export const CAM_BX_ADDR = 0x8880;
export const CAM_BY_ADDR = 0x8884;
export const GRID_B_ADDR = 0x8a00;
const FREE_TOP_ADDR = 0x885a;
const FREE_BOTTOM_ADDR = 0x885e;
export const GRID_WIDTH = 16;
export const P1_STATE_ADDR = 0xdf00;
export const P2_STATE_ADDR = 0xe000;
export const PLAY_MODE = 0x0e;
export const P1_ACTIVE = 0x0002;
export const P2_INACTIVE = 0x005c;
export const STAGE_ADDR = 0xfb04;
/** Not 0: the counters are on Plane A, and Plane B has scenery up to the top line. */
export const COUNTERS_ON_A_ADDR = 0x8819;
/** Highest valid screen-bank offset in work RAM ($FF0000-$FF7800). */
const MAX_SCREEN_OFFSET = 0x7800;

function word(ram: Uint8Array, at: number): number {
  return (ram[at & 0xffff] << 8) | ram[(at + 1) & 0xffff];
}

/** Width in 256x256-pixel screens of screen row `sy` in a plane's grid, Plane A's if not said (0 when empty/invalid). */
export function rowScreens(ram: Uint8Array, sy: number, grid = GRID_ADDR): number {
  if (sy < 0 || sy >= 8) return 0;
  let last = -1;
  for (let sx = 0; sx < GRID_WIDTH; sx++) {
    const off = word(ram, grid + (sy * GRID_WIDTH + sx) * 2);
    if ((off & 0x7ff) !== 0 || off > MAX_SCREEN_OFFSET) return 0;
    if (off !== 0) last = sx;
  }
  return last >= 0 ? last + 1 : 0;
}

// Stage 5 starts with a single repeating foreground screen. Offset
// zero is a real screen here, even though every grid entry is zero.
function repeatingStreet(ram: Uint8Array): boolean {
  return word(ram, STAGE_ADDR) === 4 && word(ram, 0xfb00) === PLAY_MODE && rowScreens(ram, 0) === 0;
}

// Verify both halves, including the parts outside the console. Plane B
// scrolls more slowly and uses two different screens below the counters.
function repeatedPlanesMatch(g: Genesis): boolean {
  const { reg, vram } = g.vdp;
  const a = (reg[2] & 56) << 10;
  const b = (reg[4] & 7) << 13;
  let distinct = false;
  for (let y = HUD_LINES / 8; y < SCREEN_HEIGHT / 8; y++) {
    for (let x = 0; x < 32; x++) {
      const cell = y * 64 + x * 2;
      const at = y * 128 + x * 2;
      const front = word(g.ram, cell);
      if (word(vram, a + at) !== front || word(vram, a + at + 64) !== front) return false;
      const left = word(g.ram, 0x800 + cell);
      const right = word(g.ram, 0x1000 + cell);
      if (word(vram, b + at) !== left || word(vram, b + at + 64) !== right) return false;
      if (left !== right) distinct = true;
    }
  }
  return distinct;
}

/** True when the $FF8C00 grid holds a valid multi-screen stage layout. */
export function gridSane(ram: Uint8Array): boolean {
  return rowScreens(ram, 0) >= 2;
}

/**
 * The name-table entry of world cell (cellX, cellY) from the unpacked RAM screens of a plane's
 * grid, Plane A's if not said, or 0 (the blank tile) outside the level's bounds.
 */
export function cellEntry(ram: Uint8Array, cellX: number, cellY: number, grid = GRID_ADDR): number {
  const sx = cellX >> 5;
  const sy = cellY >> 5;
  if (sy === 0 && grid === GRID_ADDR && repeatingStreet(ram)) return word(ram, (cellY * 32 + (cellX & 31)) * 2);
  if (sx < 0 || sy < 0 || sy >= 8) return 0;
  const width = rowScreens(ram, sy, grid);
  if (sx >= width) return 0;
  const off = word(ram, grid + (sy * GRID_WIDTH + sx) * 2);
  return word(ram, off + ((cellY & 31) * 32 + (cellX & 31)) * 2);
}

/** In single-player street gameplay (not title, menus, cutscenes, or two-player). */
export function inPlay(machine: Genesis): boolean {
  const ram = machine.ram;
  // The entity word also describes walking, hits and attacks. These
  // changes do not end gameplay or invalidate the street map.
  const state = word(ram, P1_STATE_ADDR);
  if (!state || (state !== P1_ACTIVE && word(ram, 0xfb00) !== PLAY_MODE)) return false;
  if (word(ram, P2_STATE_ADDR) !== P2_INACTIVE) return false;
  const reg = machine.vdp.reg;
  if ((reg[12] & 0x81) !== 0x81 || (reg[16] & 0x33) !== 0x01 || (reg[11] & 4) !== 0) return false;
  return gridSane(ram) || (repeatingStreet(ram) && repeatedPlanesMatch(machine));
}

/** A plane's horizontal scroll for picture line `line`, as the chip will use it. */
function hScroll(machine: Genesis, layer: number, line: number): number {
  const v = machine.vdp;
  const mode = v.reg[11] & 3;
  const at = ((v.reg[13] & 0x3f) << 10) + (mode === 0 ? 0 : mode === 3 ? line : line & ~7) * 4 + layer * 2;
  return ((v.vram[at] << 8) | v.vram[at + 1]) & 0x3ff;
}

/** A plane's vertical scroll word from VSRAM. */
function vScroll(machine: Genesis, layer: number): number {
  const at = layer * 2;
  return ((machine.vdp.vsram[at] << 8) | machine.vdp.vsram[at + 1]) & 0x3ff;
}

/** The world pixel congruent to `plane` (mod `page`) nearest to `want`. */
function nearest(want: number, plane: number, page: number): number {
  let x = (want & ~(page - 1)) + (plane & (page - 1));
  if (x - want > page >> 1) x -= page;
  if (want - x > page >> 1) x += page;
  return x;
}

/** The planes' cameras. The game may clear and work out these words while a frame is drawn, so a frame goes by what they were before it. */
interface Cameras {
  readonly x: readonly [number, number];
  readonly y: readonly [number, number];
}

function cameras(ram: Uint8Array): Cameras {
  return { x: [word(ram, CAM_AX_ADDR), word(ram, CAM_BX_ADDR)], y: [word(ram, CAM_AY_ADDR), word(ram, CAM_BY_ADDR)] };
}

/** True for a row of cells that Plane B takes from its grid. The rows are counted down the picture. */
function streetRow(ram: Uint8Array, cameraY: number, cellY: number): boolean {
  const row = cellY - Math.max(0, (cameraY >> 3) - 1);
  return row >= word(ram, FREE_TOP_ADDR) && row < 32 - word(ram, FREE_BOTTOM_ADDR);
}

/**
 * Cells of a plane wholly on the console's picture below the top HUD that differ from the map,
 * with the scroll now in video memory. Stops counting past `limit`; returns max int when blank.
 */
export function planeMismatches(machine: Genesis, layer: 0 | 1, limit = 0x7fffffff, camera = cameras(machine.ram)): number {
  const ram = machine.ram;
  const vdp = machine.vdp;
  const vram = vdp.vram;
  const base = layer ? (vdp.reg[4] & 0x07) << 13 : (vdp.reg[2] & 0x38) << 10;
  const grid = layer ? GRID_B_ADDR : GRID_ADDR;
  const camY = nearest(camera.y[layer], vScroll(machine, layer), 256);
  let bad = 0;
  let drawn = 0;
  for (let cy = (camY + HUD_LINES + 7) >> 3; cy < (camY + SCREEN_HEIGHT) >> 3; cy++) {
    if (layer && !streetRow(ram, camera.y[1], cy)) continue;
    const line = cy * 8 - camY;
    const h = hScroll(machine, layer, line);
    if (hScroll(machine, layer, line + 7) !== h) continue;
    const camX = nearest(camera.x[layer], -h, 512);
    for (let cx = (camX + 7) >> 3; cx < (camX + SCREEN_WIDTH) >> 3; cx++) {
      const at = base + ((cy & 31) * 64 + (cx & 63)) * 2;
      const entry = (vram[at] << 8) | vram[at + 1];
      if (entry !== 0) drawn++;
      if (entry !== cellEntry(ram, cx, cy, grid) && ++bad > limit) return bad;
    }
  }
  return drawn === 0 ? 0x7fffffff : bad;
}

export function planeAMismatches(machine: Genesis, limit?: number): number {
  return planeMismatches(machine, 0, limit);
}

/** Where a plane's cells past the console's picture come from: its grid, video memory as it stands, or the quay's Plane A. */
type Source = "map" | "plane" | "quay";
interface Street {
  readonly front: Source;
  readonly back: Source;
}

const BOTH: Street = { front: "map", back: "map" };
const FRONT_ONLY: Street = { front: "map", back: "plane" };
const QUAY: Street = { front: "quay", back: "map" };
const DISCO: Street = { front: "plane", back: "map" };

// The quay, Stage 1. From here the game no longer moves Plane A, its warehouse just out of sight,
// and the street goes on without it. Seven of its rows then hold the boat, in the plane's last 24 columns.
const QUAY_FIRST_SCREEN = 0x4800;
const QUAY_FROM = 0x340;
/** Where the camera next stops, and the boat comes in from the left. */
const QUAY_STOP = 1216;
/** The street's pixel where the last of the warehouse and its ramp ends. */
const WAREHOUSE_END = 840;
const BOAT_ROWS = [14, 20] as const;
const BOAT_CELLS = [104, 128] as const;
/** Two rows of the sea that stand still. The game draws them only as wide as the console: five tiles, over and over. */
const SEA_ROWS = [17, 18] as const;
const SEA_TILE = 0x4118;
const SEA_REPEAT = 5;
/** A row of cells on the bar's floor, and the blank tile the map holds past its end. */
const BAR_FLOOR_ROW = 27;
const BAR_BLANK_TILE = 1;
/** Rows the disco's Plane B keeps for the lights on the floor. */
const DISCO_FLOOR_ROWS = 12;

/** Stage 1's second area: the warehouse on the water, the quay and the pier. */
function atSea(ram: Uint8Array): boolean {
  return word(ram, STAGE_ADDR) === 0 && word(ram, GRID_ADDR) === QUAY_FIRST_SCREEN;
}

/**
 * Which planes hold this frame's street, or null when it may not be wide: not in play, or the
 * planes are not the map's. Plane A may differ from its grid only in the two places known to.
 */
function street(machine: Genesis, camera = cameras(machine.ram)): Street | null {
  if (!inPlay(machine)) return null;
  const ram = machine.ram;
  const back = planeMismatches(machine, 1, MISMATCH_LIMIT, camera) <= MISMATCH_LIMIT;
  if (planeMismatches(machine, 0, MISMATCH_LIMIT, camera) <= MISMATCH_LIMIT) return back ? BOTH : FRONT_ONLY;
  if (!back) return null;
  const stage = word(ram, STAGE_ADDR);
  if (atSea(ram) && camera.x[1] >= QUAY_FROM) return QUAY;
  if (stage === 1 && word(ram, FREE_BOTTOM_ADDR) === DISCO_FLOOR_ROWS) return DISCO;
  return null;
}

/** True when this frame may be wide. */
export function mapShown(machine: Genesis): boolean {
  return street(machine) !== null;
}

export class StreetsOfRage3WideView implements WideViewRules, StreetMap {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = false;
  readonly movesPanels = true;
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 0;
  /** Colour 1: black, past the level's ends. */
  readonly coverRgb = new Uint8Array([0, 0, 0, 0, 0, 0]);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  streetX = 0;
  streetFrom = 0;
  streetTo = 0;
  private street: Street = FRONT_ONLY;
  private camera: Cameras = { x: [0, 0], y: [0, 0] };
  /** On the quay: the line under way shows the boat on Plane A, not the warehouse. */
  private boat = false;
  private on = false;
  private waited = 0;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    streetLines(machine, this);
  }

  get countersOn(): number {
    return this.machine.ram[COUNTERS_ON_A_ADDR] ? 0 : 1;
  }

  /** Above and below the street. Past its left and right ends, lines.ts draws the black. */
  cover(_cellX: number, cellY: number): number {
    if (repeatingStreet(this.machine.ram)) return cellY >= 0 && cellY < 32 ? 0 : 1;
    return rowScreens(this.machine.ram, cellY >> 5, this.primary ? GRID_B_ADDR : GRID_ADDR) === 0 ? 1 : 0;
  }

  ready(_renderer: WideRenderer): boolean {
    const now = this.on && !isDark(this.machine) ? street(this.machine, this.camera) : null;
    if (!now) return false;
    this.street = now;
    this.place();
    this.atLine(0);
    return true;
  }

  /**
   * On the quay each line of Plane A shows one of two things past the console's picture: the
   * warehouse, which slides away with the street, or the boat. The boat waits out of sight to the
   * left; until the camera stops, it is held further back, so that it comes alongside, and not
   * before the warehouse is gone, which on a very wide picture takes longer.
   */
  atLine(y: number): void {
    if (this.street.front !== "quay") return;
    const row = ((y + this.machine.vdp.vsram[0]) & 255) >> 3;
    const side = (this.viewWidth - SCREEN_WIDTH) >> 1;
    const pace = Math.max(1, side / Math.max(1, QUAY_STOP - WAREHOUSE_END - side));
    const back = Math.ceil(Math.max(0, QUAY_STOP - this.streetX) * pace);
    this.boat = row >= BOAT_ROWS[0] && row <= BOAT_ROWS[1] && back < side;
    this.scrollX[0] = hScroll(this.machine, 0, y);
    this.originX[0] = this.boat ? (-this.scrollX[0] & 0x3ff || 0x400) + back : this.streetX;
  }

  tile(layer: number, cellX: number, cellY: number): number {
    const ram = this.machine.ram;
    // The counters' own rows hold nothing else. Never repeat them as scenery. Tile 0 is blank.
    if (layer === this.countersOn && (cellY & 31) < HUD_LINES / 8) return 0;
    if (layer === 1) {
      const sea = (cellY & 31) - SEA_ROWS[0];
      if (sea >= 0 && sea < SEA_ROWS.length && atSea(ram)) {
        // Counted from the console's left edge, wherever the street's own cells begin.
        const x = cellX - ((this.originX[1] + ((this.scrollX[1] + 256) & 511) - 256) >> 3);
        return SEA_TILE + sea * SEA_REPEAT + (((x % SEA_REPEAT) + SEA_REPEAT) % SEA_REPEAT);
      }
      return this.street.back === "map" && streetRow(ram, this.camera.y[1], cellY)
        ? cellEntry(ram, cellX, cellY, GRID_B_ADDR)
        : this.shown(1, cellX, cellY);
    }
    if (this.street.front === "plane") return this.shown(0, cellX, cellY);
    if (this.boat) return cellX >= BOAT_CELLS[0] && cellX < BOAT_CELLS[1] ? this.shown(0, cellX, cellY) : 0;
    return cellEntry(ram, cellX, cellY);
  }

  /** The entry the plane itself holds, which repeats every 64 cells. */
  private shown(layer: number, cellX: number, cellY: number): number {
    const { reg, vram } = this.machine.vdp;
    const at = (layer ? (reg[4] & 0x07) << 13 : (reg[2] & 0x38) << 10) + ((cellY & 31) * 64 + (cellX & 63)) * 2;
    return (vram[at] << 8) | vram[at + 1];
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const want = !this.forceConsole && (this.viewWidth > SCREEN_WIDTH || this.viewHeight > SCREEN_HEIGHT);
    this.camera = cameras(this.machine.ram);
    const good = want && mapShown(this.machine);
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
    this.hideMasks();
    const w = Math.max(0, this.viewWidth - SCREEN_WIDTH);
    const h = Math.max(0, this.viewHeight - SCREEN_HEIGHT);
    return renderer.setView(w >> 1, w - (w >> 1), h >> 1, h - (h >> 1));
  }

  /** Sprites at x 0 hide others on the console's lines only. */
  private hideMasks(): void {
    const vdp = this.machine.vdp;
    const table = (vdp.reg[5] & 0x7e) << 9;
    for (let n = 0; n < 80; n++) {
      const x = ((vdp.vram[(table + n * 8 + 6) & 0xffff] << 8) | vdp.vram[(table + n * 8 + 7) & 0xffff]) & 0x1ff;
      this.spriteSet[n] = x === 0 ? 1 : 0;
      this.spriteEntry[n * 4 + 1] = 0x4000;
    }
  }

  /** Where each plane stands, by a line that goes with the street, and where the street ends. */
  private place(): void {
    const ram = this.machine.ram;
    const { front, back } = this.street;
    const { x, y } = this.camera;
    const hA = hScroll(this.machine, 0, HUD_LINES);
    const vA = vScroll(this.machine, 0);
    this.originX[0] = front === "plane" ? -hA & 511 : nearest(x[0], -hA, 512);
    this.originY[0] = nearest(y[0], vA, 256);
    this.scrollX[0] = hA;
    this.scrollY[0] = vA;

    const map = back === "map";
    const hB = hScroll(this.machine, 1, map ? Math.max(HUD_LINES, word(ram, FREE_TOP_ADDR) * 8) : HUD_LINES);
    const vB = vScroll(this.machine, 1);
    this.originX[1] = map ? nearest(x[1], -hB, 512) : -hB & 511;
    this.originY[1] = map ? nearest(y[1], vB, 256) : vB & 255;
    this.scrollX[1] = hB;
    this.scrollY[1] = vB;

    this.primary = map ? 1 : 0;
    this.streetX = this.originX[this.primary];
    const endless = repeatingStreet(ram);
    const wide = rowScreens(ram, Math.max(0, this.originY[this.primary]) >> 8, map ? GRID_B_ADDR : GRID_ADDR);
    this.streetFrom = endless ? -Infinity : 0;
    this.streetTo = endless ? Infinity : wide * 256;
    // Stage 2's bar ends part of the way across its last screen: its floor is not drawn past there.
    if (!map && word(ram, STAGE_ADDR) === 1)
      while (this.streetTo > 0 && (cellEntry(ram, (this.streetTo >> 3) - 1, BAR_FLOOR_ROW) & 0x7ff) === BAR_BLANK_TILE) this.streetTo -= 8;
  }
}

export function wideView(machine: Genesis): StreetsOfRage3WideView {
  return new StreetsOfRage3WideView(machine);
}
