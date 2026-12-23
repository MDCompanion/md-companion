// Thunder Force III's wide view: both planes drawn past the console's picture from the unpacked
// stage maps in work RAM, through the renderer's "map" source. Plane A is always read from the
// 512-px-tall column-major layout at $FF4000 ($FF0000 block table), less the blocks the player has
// shot away, which the game clears on the plane only. Plane B follows the game's own switch at
// $FFF150: at 0 the game sends columns from the layout at $FF6000 ($FF2000 block table) as the
// camera moves, so the margins are that layout; otherwise it never redraws the plane and only slides
// it round, line by line, so the margins are the 64x32 plane repeating.
// The 32-pixel top window status bar stays readable at the top-centre of the picture. Pure. Never
// writes the game's memory.
//
// Work RAM layout (Japan/US verified dump):
//   $FFF2A0 word: stage number (0..7)
//   $FFF150 word: backdrop scrolling: 0 = columns from the Plane B map, else a repeating plane
//   $FFF152 byte: Plane A priority flag (non-zero sets VDP priority bit $8000)
//   $FFF153 byte: Plane B priority flag (non-zero sets VDP priority bit $8000)
//   $FFF176 / $FFF178 words: Plane A camera x / y (in quarter-pixels; >> 2 for pixels)
//   $FFF17A / $FFF17C words: Plane B camera x / y (in quarter-pixels; >> 2 for pixels)
//   $FF4000: Plane A map grid (column-major, 16 bytes per column = 512 px tall)
//   $FF0000: Plane A 32x32 block table (32 bytes per block, 4x4 16-bit VDP entries, masked $39FF)
//   $FF6000: Plane B map grid (column-major, 8 bytes per column = 256 px tall)
//   $FF2000: Plane B 32x32 block table (32 bytes per block, 4x4 16-bit VDP entries, masked $39FF)

import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { type MapSource, wideRenderer } from "../../wideview/render.ts";
import { thunderForce3 } from "../catalogue/games.ts";
import { u16 } from "../shared/bytes.ts";
import { isDark } from "../shared/fog.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** Height of the top window status bar (VDP register 18 = 4 -> 4 tile rows = 32 lines). */
export const STATUS_LINES = 32;
/** Visible Plane A or Plane B cells below the status bar that may differ from the RAM map. */
export const MISMATCH_LIMIT = 8;
/** Maximum column count in the Plane A ($FF4000-$FF5FFF) and Plane B ($FF6000-$FF6FFF) RAM grids. */
export const MAX_COLS = 512;

/**
 * Plane A columns, counted from the picture's left edge, that the plane holds as the map has them,
 * but for what was shot away: 44 ahead and 4 behind always, 19 behind while the ship flies on. Rows
 * sent whole, and a camera that turns back, overwrite it from 5 behind.
 */
export const HELD_FROM = -19;
export const SURE_FROM = -4;
export const HELD_TO = 44;
/** The camera's fastest is 8 pixels a frame; more is another place in the stage. */
const MOST_CELLS_A_FRAME = 2;
/** The most frames one step of Rewind goes back; a longer way back leads into another flight. */
const REWIND_FRAMES = 64;

export const ADDR_STAGE = 0xf2a0;
export const ADDR_BACKDROP = 0xf150;
export const ADDR_PRI_A = 0xf152;
export const ADDR_PRI_B = 0xf153;
export const ADDR_CAM_AX = 0xf176;
export const ADDR_CAM_AY = 0xf178;
export const ADDR_CAM_BX = 0xf17a;
export const ADDR_CAM_BY = 0xf17c;

export const ADDR_WEAPONS = 0xf2bc;

const CELL_MASK = 0x39ff;
/** The two bits the game asks for in a block's own entry before a shot may clear it. */
const BREAKABLE = 0xc000;

/** The Sever beam: a tail, two middles and a head, each a 32x8 sprite, side by side. */
const BEAM_TAIL = 0x50a;
const BEAM_MIDDLE = 0x50b;
const BEAM_HEAD = 0x50c;
const BEAM_PIECES = 4;
const BEAM_STEP = 32;
/** The size number of a 32x8 sprite. */
const SIZE_32X8 = 0x0c;
const MAX_EXTRA = 24;

/** Nearest world pixel matching a 9-bit VDP horizontal scroll value (0..511). */
export function align9(cam: number, scr: number): number {
  return cam + (((scr - cam + 256) & 511) - 256);
}

/** Nearest world pixel matching an 8-bit VDP vertical scroll value (0..255). */
export function align8(cam: number, scr: number): number {
  return cam + (((scr - cam + 128) & 255) - 128);
}

/** One Plane A cell as the block table has it, with the game's own bits, or 0 outside the stage. */
function entryA(ram: Uint8Array, cellX: number, cellY: number): number {
  if (cellX < 0) return 0;
  const bx = cellX >> 2;
  if (bx >= MAX_COLS) return 0;
  // The grid repeats every 512 pixels down: Ellis keeps scrolling down through it.
  const wy = cellY & 63;
  const blk = ram[0x4000 + (bx << 4) + (wy >> 2)];
  return u16(ram, 0x0000 + (blk << 5) + (((wy & 3) << 2) + (cellX & 3)) * 2);
}

/** One 8x8 Plane A cell from the work-RAM column-major map, or 0 left of the stage or past its last column. */
export function cellA(ram: Uint8Array, cellX: number, cellY: number): number {
  if (cellX < 0 || cellX >= MAX_COLS * 4) return 0;
  return (entryA(ram, cellX, cellY) & CELL_MASK) | (ram[ADDR_PRI_A] ? 0x8000 : 0);
}

/** One 8x8 Plane B cell from the work-RAM column-major map, or 0 outside stage bounds. */
export function cellB(ram: Uint8Array, cellX: number, cellY: number): number {
  if (cellX < 0) return 0;
  const bx = cellX >> 2;
  if (bx >= MAX_COLS) return 0;
  const wy = cellY & 31;
  const by = wy >> 2;
  const blk = ram[0x6000 + (bx << 3) + by];
  const raw = u16(ram, 0x2000 + (blk << 5) + (((wy & 3) << 2) + (cellX & 3)) * 2);
  return (raw & CELL_MASK) | (ram[ADDR_PRI_B] ? 0x8000 : 0);
}

function hScrollAt(vdp: Genesis["vdp"], y: number, layer: number): number {
  const hbase = (vdp.reg[13] & 0x3f) << 10;
  const hMode = vdp.reg[11] & 3;
  const line = hMode === 0 ? 0 : hMode === 2 ? y & ~7 : y;
  return u16(vdp.vram, hbase + line * 4 + layer * 2) & 0x3ff;
}

/** True when VDP and work-RAM state match active stage gameplay. */
export function inPlay(machine: Genesis): boolean {
  const { vdp, ram } = machine;
  if ((vdp.reg[1] & 0x40) === 0) return false;
  if (vdp.reg[16] !== 0x01 || (vdp.reg[11] & 4) !== 0) return false;
  if (vdp.reg[17] !== 0 || vdp.reg[18] !== 4) return false;
  const stage = u16(ram, ADDR_STAGE);
  return stage <= 7;
}

/** Count mismatches between visible Plane A cells (below the 32-px status bar) and the RAM map. The priority bit is left out: columns drawn before the game flips the flag keep the old one. */
export function planeAMismatches(machine: Genesis, originX: number, originY: number): number {
  const { vdp, ram } = machine;
  const base = (vdp.reg[2] & 0x38) << 10;
  const cellX0 = originX >> 3;
  const cellY0 = originY >> 3;
  let misses = 0;
  for (let sy = 4; sy < 28; sy++) {
    for (let sx = 0; sx < 40; sx++) {
      const wx = cellX0 + sx;
      const wy = cellY0 + sy;
      const got = u16(vdp.vram, base + (((wy & 31) << 6) + (wx & 63)) * 2);
      const want = cellA(ram, wx, wy);
      // A cleared cell is a block the player shot away; the game clears it on the plane only.
      if (got !== 0 && (got ^ want) & 0x7fff) {
        misses++;
        if (misses > MISMATCH_LIMIT) return misses;
      }
    }
  }
  return misses;
}

/** Count mismatches between visible Plane B cells (below the 32-px status bar) and the RAM map. */
export function planeBMismatches(machine: Genesis, camBx: number, originY: number): number {
  const { vdp, ram } = machine;
  const base = (vdp.reg[4] & 0x07) << 13;
  const cellY0 = originY >> 3;
  let misses = 0;
  for (let sy = 4; sy < 28; sy++) {
    const hB = hScrollAt(vdp, sy * 8, 1);
    const cellX0 = align9(camBx, -hB & 511) >> 3;
    const wy = cellY0 + sy;
    for (let sx = 0; sx < 40; sx++) {
      const wx = cellX0 + sx;
      const got = u16(vdp.vram, base + (((wy & 31) << 6) + (wx & 63)) * 2);
      const want = cellB(ram, wx, wy);
      if (got !== want) {
        misses++;
        if (misses > MISMATCH_LIMIT) return misses;
      }
    }
  }
  return misses;
}

class ThunderForce3WideView implements MapSource, WideViewRules {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = false;
  forceConsole = false;
  scene = "console";
  topPanel = STATUS_LINES;
  topPanelInMiddle = true;
  primary = 0;
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  readonly coverRgb = new Uint8Array(6);
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  /** The pieces of a Sever beam the game leaves out past the console's picture. */
  extraCount = 0;
  readonly extraEntry = new Int16Array(MAX_EXTRA * 4);
  private planeBFromRam = true;
  /** One byte per Plane A cell (64 down, column by column): 1 where the player shot a block away. */
  private readonly shotAway = new Uint8Array(MAX_COLS * 4 * 64);
  /** 1 for a Plane A column whose marks were kept up to date until it left the sure part of the plane. */
  private readonly watched = new Uint8Array(MAX_COLS * 4);
  private shotStage = -1;
  private shotX = 0;
  private shotFrame = 0;
  private readonly machine: Genesis;
  private readonly supported: boolean;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.supported = thunderForce3.identify(machine.rom).support === "supported";
  }

  cover(x: number, _y: number): number {
    // A repeating backdrop goes on past both ends of the terrain.
    if (u16(this.machine.ram, ADDR_BACKDROP) !== 0) return 0;
    return x < 0 || x >= MAX_COLS * 4 ? 1 : 0;
  }

  tile(layer: number, x: number, y: number): number {
    if (layer === 0) {
      // Columns not drawn yet may still carry marks from an earlier flight through the stage.
      const gone = x >= 0 && x < (this.originX[0] >> 3) + HELD_TO && this.shotAway[(x << 6) | (y & 63)] === 1;
      return gone ? 0 : cellA(this.machine.ram, x, y);
    }
    if (this.planeBFromRam) return cellB(this.machine.ram, x, y);
    const { vdp } = this.machine;
    const baseB = (vdp.reg[4] & 0x07) << 13;
    return u16(vdp.vram, baseB + (((y & 31) << 6) + (x & 63)) * 2);
  }

  /**
   * Marks the blocks shot away in the columns left and right of the picture, and keeps the marks as
   * the columns leave the plane. Columns not watched as they left (a state was loaded) are read from
   * the plane as far as it still holds them; further left the game keeps no trace of a shot. Rewind
   * goes back through the flight the marks were made on, so they stay.
   */
  private markShotAway(): void {
    const { ram, vdp } = this.machine;
    const stage = u16(ram, ADDR_STAGE);
    const cellX0 = this.originX[0] >> 3;
    const cellY0 = this.originY[0] >> 3;
    const back = this.shotFrame - this.machine.frame;
    const rewound = back > 0 && back <= REWIND_FRAMES;
    const most = rewound ? back + 1 : MOST_CELLS_A_FRAME;
    const elsewhere = stage !== this.shotStage || Math.abs(cellX0 - this.shotX) > most;
    if (elsewhere) this.shotAway.fill(0);
    if (elsewhere || rewound) this.watched.fill(0);
    this.shotStage = stage;
    this.shotX = cellX0;
    this.shotFrame = this.machine.frame;
    const base = (vdp.reg[2] & 0x38) << 10;
    for (let sx = HELD_FROM; sx < HELD_TO; sx++) {
      // The picture itself is the console's own, but its first column may start left of its edge.
      if (sx === 1) sx = SCREEN_WIDTH >> 3;
      const wx = cellX0 + sx;
      if (wx < 0 || wx >= MAX_COLS * 4) continue;
      if (sx >= SURE_FROM) this.watched[wx] = 1;
      else if (this.watched[wx] === 1 || !this.columnHeld(base, wx, cellY0)) continue;
      for (let sy = STATUS_LINES >> 3; sy <= SCREEN_HEIGHT >> 3; sy++) {
        const wy = cellY0 + sy;
        const got = u16(vdp.vram, base + (((wy & 31) << 6) + (wx & 63)) * 2);
        this.shotAway[(wx << 6) | (wy & 63)] = got === 0 ? 1 : 0;
      }
    }
  }

  /** A loaded state may come from another flight: its own plane says what was shot away. */
  stateLoad(): void {
    this.shotStage = -1;
  }

  /** True when a column of the plane is the map's, less blocks a shot can clear, and not the one 64 further on. */
  private columnHeld(base: number, wx: number, cellY0: number): boolean {
    const { ram, vdp } = this.machine;
    let another = true;
    for (let sy = STATUS_LINES >> 3; sy <= SCREEN_HEIGHT >> 3; sy++) {
      const wy = cellY0 + sy;
      const got = u16(vdp.vram, base + (((wy & 31) << 6) + (wx & 63)) * 2) & CELL_MASK;
      const own = entryA(ram, wx, wy);
      if (got !== (own & CELL_MASK) && (got !== 0 || (own & BREAKABLE) !== BREAKABLE)) return false;
      if (got !== (entryA(ram, wx + 64, wy) & CELL_MASK)) another = false;
    }
    return !another;
  }

  /** The rest of each Sever beam cut by the console's right edge: the game drops the pieces past it. */
  private finishBeams(): void {
    this.extraCount = 0;
    const { ram, vdp } = this.machine;
    if ((u16(ram, ADDR_WEAPONS) & 1) === 0) return; // no Sever: the tiles may be something else's
    const { vram } = vdp;
    const table = (vdp.reg[5] & 0x7f) << 9;
    const pieces: { x: number; y: number; attr: number; tile: number }[] = [];
    for (let i = 0, n = 0; n < 80; n++) {
      const at = table + i * 8;
      const attr = u16(vram, at + 4);
      const tile = attr & 0x7ff;
      if (vram[at + 2] === SIZE_32X8 && tile >= BEAM_TAIL && tile <= BEAM_HEAD) {
        pieces.push({ x: (u16(vram, at + 6) & 511) - 128, y: (u16(vram, at) & 1023) - 128, attr, tile });
      }
      i = vram[at + 3] & 0x7f;
      if (i === 0) break;
    }
    for (const tail of pieces) {
      const { x, y } = tail;
      if (tail.tile !== BEAM_TAIL || x > SCREEN_WIDTH) continue;
      // A beam leaving the ship still has several tails on one spot.
      const tails = pieces.filter((p) => p.tile === BEAM_TAIL && p.x === x && p.y === y);
      if (tails[0] !== tail) continue;
      const drawn = Math.floor((SCREEN_WIDTH - x) / BEAM_STEP) + 1;
      // A beam that ends before the edge struck something.
      if (!pieces.some((p) => p.y === y && p.x === x + (drawn - 1) * BEAM_STEP)) continue;
      const length = BEAM_PIECES + 1 - tails.length;
      for (let k = drawn; k < length && this.extraCount < MAX_EXTRA; k++) {
        const px = x + k * BEAM_STEP;
        if (this.groundAt(px, y)) break;
        const tile = k === length - 1 ? BEAM_HEAD : BEAM_MIDDLE;
        this.extraEntry.set([px, y, SIZE_32X8, (tail.attr & 0xf800) | tile], this.extraCount++ * 4);
      }
    }
  }

  /** True when ground stands where a beam piece at picture place (x, y) would be. */
  private groundAt(x: number, y: number): boolean {
    const row = (this.originY[0] + y + 4) >> 3;
    for (let k = 0; k < BEAM_STEP; k += 8) if (this.tile(0, (this.originX[0] + x + k) >> 3, row) & 0x7fff) return true;
    return false;
  }

  private place(): void {
    const { ram, vdp } = this.machine;
    const hA = hScrollAt(vdp, STATUS_LINES, 0);
    const hB = hScrollAt(vdp, STATUS_LINES, 1);
    const vA = vdp.vsram[0] & 0x3ff;
    const vB = vdp.vsram[1] & 0x3ff;
    this.scrollX[0] = hA;
    this.scrollX[1] = hB;
    this.scrollY[0] = vA;
    this.scrollY[1] = vB;

    const camAx = u16(ram, ADDR_CAM_AX) >> 2;
    const camAy = u16(ram, ADDR_CAM_AY) >> 2;
    this.originX[0] = align9(camAx, -hA & 511);
    this.originY[0] = align8(camAy, (vA + STATUS_LINES) & 255) - STATUS_LINES;
    this.markShotAway();
    this.finishBeams();

    const camBx = u16(ram, ADDR_CAM_BX) >> 2;
    const oyB = ((vB + STATUS_LINES) & 255) - STATUS_LINES;
    // While a stage loads the plane is still empty and does not match the map: show it as it is.
    this.planeBFromRam = u16(ram, ADDR_BACKDROP) === 0 && planeBMismatches(this.machine, camBx, oyB) <= MISMATCH_LIMIT;
    if (this.planeBFromRam) {
      this.originX[1] = align9(camBx, -hB & 511);
      this.originY[1] = oyB;
    } else {
      // Repeating 64x32 parallax backdrop in VRAM: align directly to VDP scroll.
      this.originX[1] = -hB & 511;
      this.originY[1] = vB & 255;
    }
  }

  ready(): boolean {
    if (!inPlay(this.machine) || isDark(this.machine)) return false;
    this.place();
    return planeAMismatches(this.machine, this.originX[0], this.originY[0]) <= MISMATCH_LIMIT;
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const w = Math.max(0, this.viewWidth - SCREEN_WIDTH);
    this.scene = "console";
    renderer.map = this;
    renderer.around = "none";
    if (!this.supported || this.forceConsole || !w || !inPlay(this.machine) || isDark(this.machine)) {
      return renderer.setView(0, 0, 0, 0);
    }
    this.place();
    if (planeAMismatches(this.machine, this.originX[0], this.originY[0]) > MISMATCH_LIMIT) {
      return renderer.setView(0, 0, 0, 0);
    }
    const left = w >> 1;
    const right = w - left;
    this.scene = "stage";
    renderer.around = "map";
    return renderer.setView(left, right, 0, 0);
  }
}

export function wideView(machine: Genesis): WideViewRules {
  return new ThunderForce3WideView(machine);
}
