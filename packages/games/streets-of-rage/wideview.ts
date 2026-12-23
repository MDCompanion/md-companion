// Streets of Rage's wide view: in single-player street stages, both planes drawn past the
// console's picture from the level's unpacked map in work RAM, through the renderer's "map"
// source. The console's size everywhere else (intro, title, menus, character select, Round 7's
// elevator, two-player play, and the ending). Pure. Never writes the game's memory.
//
// Each plane has a record in work RAM (identical on World revision 00 and revision 01), plane A's
// at $FFE000 and plane B's at $FFE100:
//   +$06 camera x (unsigned word); +$0A camera y (signed word: -3 for a moment as the picture shakes);
//   +$2A map pointer in work RAM (one byte per 16x16 metatile, row-major);
//   +$2E map width / stride in 16x16 metatiles (word);
//   +$30 map height in 16x16 metatiles (word);
//   +$32 metatile table pointer in work RAM (8 bytes per metatile: TL, TR, BL, BR name entries).
// The gameplay HUD is the top four rows of the window plane (VDP reg 17 = 0, reg 18 = $04), or the
// top five (reg 18 = $05) while a boss is on, for the boss's health bar and its label.

import { streetObjects } from "../streets-of-rage/objects.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { s16 } from "../shared/bytes.ts";
import { isDark } from "../shared/fog.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** Lines covered by the top HUD window (VDP reg 18 = $04). */
export const HUD_LINES = 32;
/** The same during a boss fight (VDP reg 18 = $05). */
export const BOSS_HUD_LINES = 40;
/** Where the HUD parts for the corners: after the police calls, or after the boss's label (columns 17 to 22). */
export const HUD_SPLIT = 144;
export const BOSS_HUD_SPLIT = 184;
/** The picture grows at a dark frame, or after this many frames in play in a row. */
const GROW_AFTER = 45;
/** Cells of plane A on the picture (below the HUD) that may differ from the map. */
export const MISMATCH_LIMIT = 24;
/** The planes' records: A ($FFE000), then B ($FFE100). */
export const LAYER = [0xe000, 0xe100] as const;
/** Game mode word ($FFFF00): $16 during active gameplay. */
export const MODE_ADDR = 0xff00;
export const MODE_PLAY = 0x16;
/** Zero-based stage index word ($FFFF02): 6 is Round 7 (the elevator). */
export const STAGE_ADDR = 0xff02;
export const ELEVATOR_STAGE = 6;
/** Active players bitmask ($FFFF18): bit 0 = P1, bit 1 = P2. */
export const PLAYERS_ADDR = 0xff18;
/** The first piece of the pair that keeps figures off the counters, as the game copies it from ROM $AF36. */
const MASK_START = 0x00800301;
const MASK_END = 0x00000040;

function word(mem: Uint8Array, at: number): number {
  return (mem[at & 0xffff] << 8) | mem[(at + 1) & 0xffff];
}

function long(mem: Uint8Array, at: number): number {
  return ((word(mem, at) << 16) | word(mem, at + 2)) >>> 0;
}

/** True when a plane's record holds valid work-RAM pointers and dimensions. */
export function recordSane(ram: Uint8Array, layer: number): boolean {
  const rec = LAYER[layer];
  const mapPtr = long(ram, rec + 0x2a);
  const metaPtr = long(ram, rec + 0x32);
  if ((mapPtr & 0xff0000) !== 0xff0000 || (metaPtr & 0xff0000) !== 0xff0000) return false;
  const stride = word(ram, rec + 0x2e);
  const height = word(ram, rec + 0x30);
  if (stride < 24 || stride > 512 || height < 14 || height > 64) return false;
  return true;
}

/**
 * The name-table entry of world cell (cellX, cellY) of a plane's map, or 0 outside it.
 */
export function cellEntry(ram: Uint8Array, layer: number, cellX: number, cellY: number): number {
  const rec = LAYER[layer];
  const stride = word(ram, rec + 0x2e);
  const height = word(ram, rec + 0x30);
  if (stride === 0 || height === 0) return 0;
  const mx = cellX >> 1;
  const my = cellY >> 1;
  if (mx < 0 || mx >= stride || my < 0 || my >= height) return 0;
  const mapPtr = long(ram, rec + 0x2a);
  const metaPtr = long(ram, rec + 0x32);
  const mt = ram[(mapPtr + my * stride + mx) & 0xffff];
  return word(ram, metaPtr + mt * 8 + ((cellY & 1) * 2 + (cellX & 1)) * 2);
}

/** In single-player street gameplay (not title, menus, elevator, or two-player). */
export function inPlay(machine: Genesis): boolean {
  const ram = machine.ram;
  if (word(ram, MODE_ADDR) !== MODE_PLAY) return false;
  if ((ram[PLAYERS_ADDR] & 2) !== 0) return false;
  if (word(ram, STAGE_ADDR) === ELEVATOR_STAGE) return false;
  const reg = machine.vdp.reg;
  if ((reg[12] & 0x81) !== 0x81 || (reg[16] & 0x33) !== 0x01 || (reg[11] & 4) !== 0) return false;
  if (reg[17] !== 0 || (reg[18] !== 0x04 && reg[18] !== 0x05)) return false;
  return recordSane(ram, 0);
}

// Round 3 scrolls the upper foreground at half speed. Its page can
// be several wraps away from the pavement even when the low bits agree.
function streetX(ram: Uint8Array, layer: number, line: number) {
  if (layer === 0 && word(ram, STAGE_ADDR) === 2 && line < 96) return word(ram, LAYER[0] + 6) >>> 1;
  return word(ram, LAYER[layer] + 6);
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

/**
 * Cells of a plane wholly on the console's picture below the top HUD that differ from the map,
 * with the scroll now in video memory. Stops counting past `limit`; returns max int when blank.
 */
export function planeMismatches(machine: Genesis, layer: number, limit = 0x7fffffff): number {
  const ram = machine.ram;
  const vdp = machine.vdp;
  const vram = vdp.vram;
  const base = layer ? (vdp.reg[4] & 0x07) << 13 : (vdp.reg[2] & 0x38) << 10;
  const rec = LAYER[layer];
  const camY = nearest(s16(ram, rec + 0x0a), vScroll(machine, layer), 256);
  let bad = 0;
  let drawn = 0;
  for (let cy = (camY + HUD_LINES + 7) >> 3; cy < (camY + SCREEN_HEIGHT) >> 3; cy++) {
    const line = cy * 8 - camY;
    const h = hScroll(machine, layer, line);
    if (hScroll(machine, layer, line + 7) !== h) continue;
    const camX = nearest(streetX(ram, layer, line), -h, 512);
    for (let cx = (camX + 7) >> 3; cx < (camX + SCREEN_WIDTH) >> 3; cx++) {
      const at = base + ((cy & 31) * 64 + (cx & 63)) * 2;
      const entry = (vram[at] << 8) | vram[at + 1];
      if (entry !== 0) drawn++;
      if (entry !== cellEntry(ram, layer, cx, cy) && ++bad > limit) return bad;
    }
  }
  return drawn === 0 ? 0x7fffffff : bad;
}

/** True when this frame may be wide: in play, and plane A matches the map. */
export function mapShown(machine: Genesis): boolean {
  return inPlay(machine) && planeMismatches(machine, 0, MISMATCH_LIMIT) <= MISMATCH_LIMIT;
}

export class StreetsOfRageWideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = false;
  readonly movesPanels = true;
  // Read while the frame is drawn: the game changes the strip between two pictures.
  get topPanel() {
    return this.machine.vdp.reg[18] === 0x05 ? BOSS_HUD_LINES : HUD_LINES;
  }
  get topPanelSplit() {
    return this.machine.vdp.reg[18] === 0x05 ? BOSS_HUD_SPLIT : HUD_SPLIT;
  }
  get topPanelInMiddle() {
    return !this.panelsAtEdges;
  }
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
  private on = false;
  private waited = 0;
  private maxCol = 0;
  private maxRow = 0;
  private planeBFromMap = false;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    streetObjects(machine, this, hScroll);
  }

  private streetOffset = 0;
  cover(cellX: number, cellY: number): number {
    if (cellY >= 12) cellX += this.streetOffset;
    return cellX < 0 || cellY < 0 || cellX >= this.maxCol || cellY >= this.maxRow ? 1 : 0;
  }

  ready(_renderer: WideRenderer): boolean {
    if (!this.on || isDark(this.machine) || !mapShown(this.machine)) return false;
    this.hideParked();
    return true;
  }

  // Two entries of the game's sprite list are no figures', and the console never shows them. One is the
  // first half of the fixed pair (16 bytes at ROM $AF36) that keeps figures off the counters: 8x32, beside
  // the picture at the counters' height. The other closes the list: the game clears its first four bytes
  // ($AEEA) and leaves an old tile and place in the rest. A figure's piece is never like either: the game
  // drops one whose place is below $60 across or down ($B0E8, $B0FE).
  // Read as the picture starts, from the sprite list the chip is about to draw.
  private hideParked(): void {
    const { reg, vram } = this.machine.vdp;
    const table = (reg[5] & 0x7e) << 9;
    for (let n = 0; n < 80; n++) {
      const at = table + n * 8;
      const start = long(vram, at);
      if (start === 0 || (start === MASK_START && long(vram, at + 4) === MASK_END)) this.spriteSet[n] = 1;
    }
  }

  tile(layer: number, cellX: number, cellY: number): number {
    if (layer === 1 && !this.planeBFromMap) {
      const vdp = this.machine.vdp;
      const base = (vdp.reg[4] & 0x07) << 13;
      const at = base + ((cellY & 31) * 64 + (cellX & 63)) * 2;
      return (vdp.vram[at] << 8) | vdp.vram[at + 1];
    }
    return cellEntry(this.machine.ram, layer, cellX + (layer === 0 && cellY >= 12 ? this.streetOffset : 0), cellY);
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const want = !this.forceConsole && (this.viewWidth > SCREEN_WIDTH || this.viewHeight > SCREEN_HEIGHT);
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
    this.maxCol = word(ram, LAYER[0] + 0x2e) * 2;
    this.maxRow = word(ram, LAYER[0] + 0x30) * 2;
    this.planeBFromMap = recordSane(ram, 1) && planeMismatches(this.machine, 1, MISMATCH_LIMIT) <= MISMATCH_LIMIT;
    for (let layer = 0; layer < 2; layer++) {
      const rec = LAYER[layer];
      const h = hScroll(this.machine, layer, HUD_LINES);
      const v = vScroll(this.machine, layer);
      const sx = nearest(streetX(ram, layer, HUD_LINES), -h, 512);
      const sy = nearest(s16(ram, rec + 0x0a), v, 256);
      if (!layer) {
        const lower = hScroll(this.machine, 0, 96);
        this.streetOffset =
          word(ram, STAGE_ADDR) === 2 ? (nearest(streetX(ram, 0, 96), -lower, 512) - sx - (((h - lower + 256) & 511) - 256)) >> 3 : 0;
      }
      this.originX[layer] = sx;
      this.originY[layer] = sy;
      this.scrollX[layer] = h;
      this.scrollY[layer] = v;
    }
  }
}

export function wideView(machine: Genesis): StreetsOfRageWideView {
  return new StreetsOfRageWideView(machine);
}
