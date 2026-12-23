// Asterix and the Great Rescue's wide view: in scrolling stages, both planes drawn past the
// console's picture from the level's unpacked 16x16 metatile grids in work RAM, through the
// renderer's "map" source. The console's size everywhere else (title, menus, cutscenes, map
// screens, and locked one-screen boss rooms). Pure. Never writes the game's memory.
//
// In the US build (and shifted by -2 bytes in the Europe build), the map header in work RAM holds:
//   $FFAB96 / $FFAB9C: Plane A camera X / Y (words)
//   $FFABA2 / $FFABA6: Plane B camera X / Y (words)
//   $FFABB8 / $FFABBC: Plane A row stride in bytes (2 * width in 16x16 blocks) / height in blocks
//   $FFABC0 / $FFABC2: Plane B width / height in 16x16 blocks
//   $FFABC4 / $FFABC8: Plane A / B metatile table pointers in ROM (8 bytes per block: TL, TR, BL, BR)
//   $FFABD0: Plane B stream enable (non-zero when Plane B streams from $FF8000)
//   $FFABE8: Plane B tile-index addend (repeated in both halves of the longword)
// Plane A's grid sits at $FF0000 (16-bit block index per 16x16 block, with a 7-block = $70 pixel
// border on the top and left). Plane B's grid sits at $FF8000 (8-bit block index, no border).

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { asterixAndTheGreatRescue } from "../catalogue/games.ts";
import { pieces } from "./objects.ts";
import { isDark } from "../shared/fog.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The picture grows at a dark frame, or after this many frames in play in a row. */
const GROW_AFTER = 45;
/** Cells of Plane A on the console's picture that may differ from the map (dynamic pickups/blocks). */
export const MISMATCH_LIMIT = 24;
/** Left and top border padding in pixels of the Plane A work-RAM grid ($70 = 7 blocks). */
export const BORDER_PX = 0x70;

/** RAM address delta from the US build: 0 for US, -2 for Europe. */
export const US_DELTA = 0;
export const EU_DELTA = -2;

function u16(mem: Uint8Array, at: number): number {
  return (mem[at & 0xffff] << 8) | mem[(at + 1) & 0xffff];
}

function u32(mem: Uint8Array, at: number): number {
  return ((u16(mem, at) << 16) | u16(mem, at + 2)) >>> 0;
}

function rom16(rom: Uint8Array, at: number): number {
  return at >= 0 && at + 1 < rom.length ? (rom[at] << 8) | rom[at + 1] : 0;
}

/** Outer bounds in cells. The actual playable rows are limited by the row table below. */
export function areaCells(ram: Uint8Array, delta: number): [number, number] {
  const stride = u16(ram, 0xabb8 + delta);
  const rows = u16(ram, 0xabbc + delta);
  if (stride === 0 || (stride & 1) !== 0 || stride > 1024) return [0, 0];
  const widthBlocks = stride >> 1;
  if (widthBlocks <= 8 || rows <= 7 || rows > 256) return [0, 0];
  if (rows & 1 || stride * (rows >> 1) > 0x8000) return [0, 0];
  // Keep the original outer extent for callers. The camera and the row
  // table count 8-pixel rows, so use playableRows for the actual clip.
  return [(widthBlocks - 8) * 2, (rows - 7) * 2];
}

function playableRows(ram: Uint8Array, delta: number): number {
  return u16(ram, 0xabbc + delta) - BORDER_PX / 8;
}

/** True when Plane A's work-RAM map header points to a valid scrollable level. */
export function recordSane(ram: Uint8Array, romLength: number, delta: number): boolean {
  const [wCells] = areaCells(ram, delta);
  const hCells = playableRows(ram, delta);
  if (wCells * 8 <= SCREEN_WIDTH || hCells * 8 < SCREEN_HEIGHT) return false;
  const metaPtr = u32(ram, 0xabc4 + delta);
  if (metaPtr < 0x200 || metaPtr + 8 > romLength) return false;
  return true;
}

/** True when Plane B's work-RAM map header points to a valid streamed backdrop. */
export function planeBSane(ram: Uint8Array, romLength: number, delta: number): boolean {
  if (u32(ram, 0xabd0 + delta) === 0) return false;
  const w = u16(ram, 0xabc0 + delta);
  const h = u16(ram, 0xabc2 + delta);
  if (w === 0 || h === 0 || w > 512 || h > 128 || w * h > 0x2000) return false;
  const metaPtr = u32(ram, 0xabc8 + delta);
  if (metaPtr < 0x200 || metaPtr + 8 > romLength) return false;
  return true;
}

/**
 * The VDP nametable entry at world 8x8 cell (cellX, cellY) for Plane A (layer 0) or Plane B
 * (layer 1), or 0 outside the map. Plane B repeats horizontally across its width.
 */
export function cellEntry(ram: Uint8Array, rom: Uint8Array, delta: number, layer: number, cellX: number, cellY: number): number {
  const px = cellX * 8;
  const py = cellY * 8;
  const subX = cellX & 1;
  const subY = cellY & 1;
  if (layer === 0) {
    const stride = u16(ram, 0xabb8 + delta);
    const heightBlocks = u16(ram, 0xabbc + delta) >> 1;
    const bx = (px + BORDER_PX) >> 4;
    const by = (py + BORDER_PX) >> 4;
    if (stride === 0 || bx < 0 || by < 0 || bx * 2 >= stride || by >= heightBlocks) return 0;
    const off = by * stride + bx * 2;
    if (off + 1 >= 0x8000) return 0;
    const blk = u16(ram, off);
    const metaPtr = u32(ram, 0xabc4 + delta);
    // The streamer indexes the table with d0.w after three word doublings.
    const offset = (blk << 19) >> 16;
    return rom16(rom, metaPtr + offset + (subY * 2 + subX) * 2);
  }
  const stride = u16(ram, 0xabc0 + delta);
  const heightBlocks = u16(ram, 0xabc2 + delta);
  if (stride === 0 || heightBlocks === 0) return 0;
  let bx = px >> 4;
  const by = heightBlocks === 16 ? (py >> 4) & 15 : py >> 4;
  if (by < 0 || by >= heightBlocks) return 0;
  bx = ((bx % stride) + stride) % stride;
  const off = 0x8000 + by * stride + bx;
  if (off >= 0xa000) return 0;
  const blk = ram[off];
  const metaPtr = u32(ram, 0xabc8 + delta);
  const addend = u16(ram, 0xabe8 + delta);
  return (rom16(rom, metaPtr + blk * 8 + (subY * 2 + subX) * 2) + addend) & 0xffff;
}

/** True when the VDP is in H40 64x32 full-screen scroll mode with a valid stage map. */
export function inPlay(machine: Genesis, delta: number): boolean {
  const reg = machine.vdp.reg;
  if ((reg[12] & 0x81) !== 0x81) return false;
  if ((reg[16] & 0x33) !== 0x01) return false;
  if ((reg[11] & 0x07) !== 0x00) return false;
  if ((reg[17] & 0x1f) !== 0 || (reg[18] & 0x1f) !== 0) return false;
  return recordSane(machine.ram, machine.rom.length, delta);
}

function hScroll(machine: Genesis, layer: number): number {
  const at = ((machine.vdp.reg[13] & 0x3f) << 10) + layer * 2;
  return ((machine.vdp.vram[at] << 8) | machine.vdp.vram[at + 1]) & 0x3ff;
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

/**
 * Cells of Plane A wholly on the console's picture that differ from the map, using the VDP's
 * current scroll. Stops counting past `limit`; returns max int when blank.
 */
export function planeMismatches(machine: Genesis, delta: number, limit = 0x7fffffff): number {
  const ram = machine.ram;
  const rom = machine.rom;
  const vdp = machine.vdp;
  const vram = vdp.vram;
  const base = (vdp.reg[2] & 0x38) << 10;
  const camX = nearest(u16(ram, 0xab96 + delta), -hScroll(machine, 0), 512);
  const camY = nearest(u16(ram, 0xab9c + delta), vScroll(machine, 0), 256);
  let bad = 0;
  let drawn = 0;
  for (let cy = (camY + 7) >> 3; cy < (camY + SCREEN_HEIGHT) >> 3; cy++) {
    for (let cx = (camX + 7) >> 3; cx < (camX + SCREEN_WIDTH) >> 3; cx++) {
      const at = base + ((cy & 31) * 64 + (cx & 63)) * 2;
      const entry = (vram[at] << 8) | vram[at + 1];
      if (entry !== 0) drawn++;
      if (entry !== cellEntry(ram, rom, delta, 0, cx, cy) && ++bad > limit) return bad;
    }
  }
  return drawn === 0 ? 0x7fffffff : bad;
}

/** True when this frame may be wide: in a scrolling stage, and Plane A matches the map. */
export function mapShown(machine: Genesis, delta: number): boolean {
  return inPlay(machine, delta) && planeMismatches(machine, delta, MISMATCH_LIMIT) <= MISMATCH_LIMIT;
}

export class AsterixWideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = true;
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
  readonly extraEntry = new Int16Array(320 * 4);
  readonly extraTiles = new Uint8Array(65536);
  extraCount = 0;
  private on = false;
  private waited = 0;
  private maxCol = 0;
  private maxRow = 0;
  private planeBFromMap = false;
  private readonly machine: Genesis;
  readonly delta: number;

  constructor(machine: Genesis, delta: number) {
    this.machine = machine;
    this.delta = delta;
  }

  cover(cellX: number, cellY: number): number {
    return cellX < 0 || cellY < 0 || cellX >= this.maxCol || cellY >= this.maxRow ? 1 : 0;
  }

  ready(_renderer: WideRenderer): boolean {
    return this.on && !isDark(this.machine) && mapShown(this.machine, this.delta);
  }

  tile(layer: number, cellX: number, cellY: number): number {
    if (layer === 1 && !this.planeBFromMap) {
      const vdp = this.machine.vdp;
      const base = (vdp.reg[4] & 0x07) << 13;
      const at = base + ((cellY & 31) * 64 + (cellX & 63)) * 2;
      return (vdp.vram[at] << 8) | vdp.vram[at + 1];
    }
    return cellEntry(this.machine.ram, this.machine.rom, this.delta, layer, cellX, cellY);
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const want = !this.forceConsole && (this.viewWidth > SCREEN_WIDTH || this.viewHeight > SCREEN_HEIGHT);
    const good = want && mapShown(this.machine, this.delta);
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
    // Signed X positions left of the picture are real pieces, not parked.
    this.spriteSet.fill(0);
    // The fixed display precedes the player and level sprites. Keep the
    // score together at top centre and the two item groups below.
    const dw = Math.max(0, this.viewWidth - SCREEN_WIDTH);
    const dh = Math.max(0, this.viewHeight - SCREEN_HEIGHT);
    if (this.panelsAtEdges) {
      for (let n = 0; n < 17; n++) {
        const at = table + n * 8;
        const attr = u16(vdp.vram, at + 4);
        if (attr < 0x8780 || attr > 0x87ff) break;
        const x = (u16(vdp.vram, at + 6) & 511) - 128;
        const y = (u16(vdp.vram, at) & 511) - 128;
        const dx = x < 96 ? -(dw >> 1) : x >= 224 ? dw - (dw >> 1) : 0;
        const dy = y < 112 ? -(dh >> 1) : dh - (dh >> 1);
        this.spriteSet[n] = 2;
        this.spriteEntry.set([x + dx, y + dy, vdp.vram[at + 2], attr], n * 4);
      }
    }
    const [wCells] = areaCells(ram, this.delta);
    this.maxCol = wCells;
    this.maxRow = playableRows(ram, this.delta);
    this.planeBFromMap = planeBSane(ram, this.machine.rom.length, this.delta);

    const hA = hScroll(this.machine, 0);
    const vA = vScroll(this.machine, 0);
    this.originX[0] = nearest(u16(ram, 0xab96 + this.delta), -hA, 512);
    this.originY[0] = nearest(u16(ram, 0xab9c + this.delta), vA, 256);
    this.extraCount = pieces(
      this.machine.rom,
      ram,
      this.delta,
      u16(ram, 0xab96 + this.delta),
      u16(ram, 0xab9c + this.delta),
      Math.ceil(dw / 2),
      this.extraEntry,
      this.extraTiles,
    );
    this.scrollX[0] = hA;
    this.scrollY[0] = vA;

    const hB = hScroll(this.machine, 1);
    const vB = vScroll(this.machine, 1);
    this.originX[1] = nearest(u16(ram, 0xaba2 + this.delta), -hB, 512);
    this.originY[1] = nearest(u16(ram, 0xaba6 + this.delta), vB, 256);
    this.scrollX[1] = hB;
    this.scrollY[1] = vB;
  }
}

function consolePicture(): WideViewRules {
  return {
    viewWidth: SCREEN_WIDTH,
    viewHeight: SCREEN_HEIGHT,
    panelsAtEdges: true,
    forceConsole: false,
    scene: "other layout",
    beforeFrame: () => false,
  };
}

export function wideView(machine: Genesis): WideViewRules {
  const id = asterixAndTheGreatRescue.identify(machine.rom);
  if (id.support !== "supported") return consolePicture();
  const delta = id.version === "Europe (dump)" ? EU_DELTA : US_DELTA;
  return new AsterixWideView(machine, delta);
}
