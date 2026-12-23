// Gunstar Heroes' wide view: in a scrolling stage, the stage drawn past the console's picture from
// the tables the game keeps unpacked in work RAM, through the renderer's "map" source. Off
// everywhere else (title, menus, the stage select, cut scenes). Pure. Never writes the game's memory.
//
// While a stage runs, the game's own column streamer (ROM $9C02, $9CA6,
//   $9E30) reads three tables:
//   layout $FF7000, 32 by 32 bytes, one chunk number per 256 x 256 pixels, row by row;
//   chunks $FF6000, 64 bytes each, 8 by 8 block numbers (32 x 32 pixels each);
//   blocks $FF4000, 32 bytes each, 4 by 4 name-table words (the chip's own format).
// Camera: the high words of the 16.16 longs at $FFA900 (plane A x) and $FFA904 (plane A y).
// In the opening stage every tile the blocks name stays in video memory while the stage runs. Plane B is a fixed
// 512 x 256 picture that only scrolls: it is repeated sideways, never wrapped up or down.
// The top panel is the window plane (lines 0-23), part of the console's picture: the player can take
// its halves to the top corners.
// Above and below: the map above the stage is empty, so the far plane's rows above the picture
// give way to the backdrop colour (the sky). Below the picture, each column's lowest cell that
// draws something is repeated down (the floor), and so is the far plane's lowest row on it.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { isDark } from "../shared/fog.ts";
import { u16 as word, u32 } from "../shared/bytes.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The picture grows at a dark frame, or after this many frames of a stage in a row. */
const GROW_AFTER = 60;
/** Cells of plane A on the picture that may differ from the map (the column being streamed in). */
export const MISMATCH_LIMIT = 28;

export const LAYOUT = 0x7000;
export const CHUNKS = 0x6000;
export const BLOCKS = 0x4000;
export const CAMERA_X = 0xa900;
export const CAMERA_Y = 0xa904;
/**
 * High byte of player one's screen Y (biased by 128). Nonzero on the ground (play and the
 * title's demo), 0 on the title, the intro, the weapon choice and the stage select. The weapon
 * choice is a room drawn from the same tables, so the tables alone do not tell it from a stage.
 */
export const PLAYER_IN_STAGE = 0xa414;
/** The layout is 32 by 32 chunks of 256 pixels: 1,024 cells each way. */
const CELLS = 1024;

/** The name-table entry of world cell (cellX, cellY) of the stage, or 0 outside the layout. */
export function stageEntry(ram: Uint8Array, cellX: number, cellY: number): number {
  if (cellX < 0 || cellY < 0 || cellX >= CELLS || cellY >= CELLS) return 0;
  const chunk = ram[LAYOUT + (cellY >> 5) * 32 + (cellX >> 5)];
  const block = ram[CHUNKS + chunk * 64 + ((cellY >> 2) & 7) * 8 + ((cellX >> 2) & 7)];
  return word(ram, BLOCKS + block * 32 + (cellY & 3) * 8 + (cellX & 3) * 2);
}

/** True when the tile an entry names has no pixels (every byte of its pattern in video memory zero). */
function blank(vram: Uint8Array, entry: number): boolean {
  const at = (entry & 0x7ff) << 5;
  for (let i = 0; i < 32; i++) if (vram[at + i] !== 0) return false;
  return true;
}

/**
 * The lowest cell row of column `cellX` of the stage that draws something, or -1 when none does.
 * Entry 0 is not the test: under stage 1's floor some columns hold entries whose tiles are empty.
 */
export function floorRow(ram: Uint8Array, vram: Uint8Array, cellX: number): number {
  if (cellX < 0 || cellX >= CELLS) return -1;
  for (let chunkRow = 31; chunkRow >= 0; chunkRow--) {
    if (ram[LAYOUT + chunkRow * 32 + (cellX >> 5)] === 0) continue;
    for (let cy = chunkRow * 32 + 31; cy >= chunkRow * 32; cy--) if (!blank(vram, stageEntry(ram, cellX, cy))) return cy;
  }
  return -1;
}

/** Plane A's or B's horizontal scroll (full-screen scroll), 0 to 1023. */
function hScroll(machine: Genesis, layer: number): number {
  const v = machine.vdp;
  const at = ((v.reg[13] & 0x3f) << 10) + layer * 2;
  return ((v.vram[at] << 8) | v.vram[at + 1]) & 0x3ff;
}

/** The world pixel congruent to `plane` (mod `page`) nearest to `want`. */
function nearest(want: number, plane: number, page: number): number {
  let x = (want & ~(page - 1)) + (plane & (page - 1));
  if (x - want > page >> 1) x -= page;
  if (want - x > page >> 1) x += page;
  return x;
}

/** True in the dice maze, which `stageTables` leaves at the console's size. */
export function diceRoom(r: Uint8Array) {
  // The script advances during the maze. The first corridor is on Y zero.
  const scene = u32(r, 0xa20e);
  return word(r, STAGE) === 12 && (scene === 0x1b0a6 || scene === 0x1b0aa) && word(r, CAMERA_Y) === 256;
}

/** The player is in a stage and the tables read as one: a layout this view can extend. */
export function stageTables(machine: Genesis): boolean {
  if (diceRoom(machine.ram) || word(machine.ram, STAGE) >= 20) return false;
  const reg = machine.vdp.reg;
  if ((reg[11] & 7) !== 0 && !banded(machine)) return false;
  if ((reg[12] & 0x87) !== 0x81) return false;
  if ((reg[16] & 0x33) !== 0x01) return false;
  const ram = machine.ram;
  if (ram[PLAYER_IN_STAGE] === 0 && !playing(ram)) return false;
  const camX = word(ram, CAMERA_X);
  const camY = word(ram, CAMERA_Y);
  if (camX > CELLS * 8 - SCREEN_WIDTH || camY > CELLS * 8 - SCREEN_HEIGHT) return false;
  for (let i = 0; i < 1024; i++) if (ram[LAYOUT + i] !== 0) return true;
  return false;
}

export const STAGE = 0xa204;
// $EC48 and $EC5E set the players' bits individually on entry or rejoin.
// Both vitality words are initialised even when just one player joins.
export const ACTIVE = 0xa200;
// What the main loop is running. ROM $EC90 and $ED1A test for $38 themselves, on every difficulty and rank.
export const SCENE = 0xa284;
const STAGE_PLAY = 0x38;
export function playing(ram: Uint8Array) {
  return word(ram, SCENE) === STAGE_PLAY && !!((ram[ACTIVE] & 1 && word(ram, 0xa414)) || (ram[ACTIVE] & 2 && word(ram, 0xa614)));
}

// At the fortress the foreground above the ground can slide separately.
// Check the scroll of each eight-line strip against its own world cells.
function banded(m: Genesis) {
  return (m.vdp.reg[11] & 7) === 2 && word(m.ram, STAGE) === 12;
}
// The first fight locks the camera at 896. The upper picture occupies
// two 256-pixel chunks (columns 96..159). The next chunk would add
// ground where the game leaves the moving picture empty.
// Strip 19 is blank and can straddle the split during vertical shake.
function fortress(m: Genesis) {
  return word(m.ram, CAMERA_X) === 896 && word(m.ram, CAMERA_Y) === 0;
}
const WALL_LEFT = 96,
  WALL_END = 160,
  WALL_ROWS = 20;
export function bandsMatch(m: Genesis) {
  if (!banded(m)) return false;
  const { vram, reg } = m.vdp;
  const scroll = (reg[13] & 63) << 10;
  const wall = fortress(m);
  const ground = word(vram, scroll + 27 * 32);
  for (let j = 0; j < 28; j++) {
    const expected = wall && j < 19 ? word(vram, scroll) : ground;
    if (word(vram, scroll + j * 32) !== expected) return false;
  }
  const x = nearest(word(m.ram, CAMERA_X), -ground, 512);
  const y = nearest(word(m.ram, CAMERA_Y), m.vdp.vsram[0], 256);
  const a = (reg[2] & 56) << 10;
  let bad = 0;
  // Verify the entire moving picture, including the parts out of sight.
  for (let j = wall ? 0 : (y + 7) >> 3; j < (y + 224) >> 3; j++) {
    const upper = wall && j < WALL_ROWS;
    const end = upper ? WALL_END : (x + 320) >> 3;
    for (let i = upper ? WALL_LEFT : (x + 7) >> 3; i < end; i++) {
      if (stageEntry(m.ram, i, j) !== word(vram, a + (j & 31) * 128 + (i & 63) * 2) && ++bad > MISMATCH_LIMIT) return false;
    }
  }
  return true;
}

// The cart can circle the same run of track. In those stretches the two
// 256-pixel halves agree on every visible row, even when the camera wraps
// onto coordinates where the ordinary stage table holds different scenery.
export function trackRepeats(m: Genesis) {
  if (word(m.ram, STAGE) !== 4 || !playing(m.ram) || (m.vdp.vsram[0] & 255) !== 0) return false;
  const v = m.vdp.vram,
    a = (m.vdp.reg[2] & 56) << 10;
  let varied = false;
  for (let j = a; j < a + 28 * 128; j += 128)
    for (let i = j; i < j + 64; i += 2) {
      if (word(v, i) !== word(v, i + 64)) return false;
      if (word(v, i) !== word(v, a)) varied = true;
    }
  return varied;
}

export class GunstarWideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = false;
  readonly movesPanels = true;
  topPanel = 0;
  readonly topPanelSplit = 160;
  private repeat = false;
  private wall = false;
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 0;
  readonly coverRgb = new Uint8Array([0, 0, 0]);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  private on = false;
  private waited = 0;
  /** Per column of the stage, for this frame: its floor row, -1 for none, -2 not yet looked for. */
  private readonly floor = new Int16Array(CELLS).fill(-2);
  /** The lowest cell row of plane A's world wholly on the console's picture. */
  private pictureBottom = 0;
  private readonly machine: Genesis;
  /** Plane B: name table, width in cells, and the cell rows of it on the picture. */
  private bBase = 0;
  private bWidth = 64;
  private bTop = 0;
  private bBottom = 27;

  // The single-piece ($1F3C) and composite builders clear Y and mask X outside the chip’s
  // coordinate range. Keep both original coordinates until upload.
  private readonly clipped = new Int16Array(80 * 4);
  private readonly slots: number[] = [];
  constructor(machine: Genesis) {
    this.machine = machine;
    if (word(machine.rom, 0x1e6e) !== 0x743f || word(machine.rom, 0x1ff8) !== 0x426b || word(machine.rom, 0x1ffa) !== 0xfffa) return;
    // $1E6E starts a fresh list, even if the previous one lasted several frames.
    machine.onExec(0x1e6e, () => {
      this.slots.length = 0;
    });
    // $1C6E takes A5 from the live object list. Single pieces use D5
    // for X, composed frames finish each piece with X in D0.
    for (const [pc, reg] of [
      [0x1f3c, 5],
      [0x1ff8, 0],
      [0x20be, 0],
      [0x2184, 0],
    ]) {
      if (word(machine.rom, pc) !== 0x426b || word(machine.rom, pc + 2) !== 0xfffa) continue;
      machine.onExec(pc, () => {
        const d = machine.cpu.r,
          at = (d[11] - 6) & 65535;
        const y = word(machine.ram, at);
        if (at < 0xe000 || at >= 0xe280 || at & 7 || !y) return;
        const index = (at - 0xe000) >> 3;
        this.slots.push(index);
        const i = index * 4;
        this.clipped[i] = d[reg];
        this.clipped[i + 1] = y;
        this.clipped[i + 2] = machine.ram[at + 2];
        this.clipped[i + 3] = word(machine.ram, at + 4);
      });
    }
  }
  stateLoad() {
    this.slots.length = 0;
  }

  private restorePieces() {
    const { reg, vram } = this.machine.vdp;
    const table = (reg[5] & 126) << 9;
    for (const index of this.slots) {
      const i = index * 4,
        p = table + index * 8,
        x = this.clipped[i];
      // Match this entry to the uploaded table. The game changes X zero to one.
      if (
        word(vram, p) !== 0 ||
        vram[p + 2] !== this.clipped[i + 2] ||
        word(vram, p + 4) !== (this.clipped[i + 3] & 65535) ||
        word(vram, p + 6) !== (x & 511 || 1)
      )
        continue;
      this.spriteSet[index] = 1;
      this.spriteEntry[i] = x - 128;
      this.spriteEntry[i + 1] = this.clipped[i + 1] - 128;
      this.spriteEntry[i + 2] = this.clipped[i + 2];
      this.spriteEntry[i + 3] = this.clipped[i + 3];
    }
  }

  cover(): number {
    return 0;
  }

  ready(renderer: WideRenderer): boolean {
    if (!this.on || isDark(this.machine) || !stageTables(this.machine)) return false;
    this.topPanel = this.panelsAtEdges && this.machine.vdp.reg[17] === 0 && this.machine.vdp.reg[18] === 3 ? 24 : 0;
    // The first four slots are window icons. Keep them in the captured
    // strip but hide their copies in the map drawn behind it.
    this.spriteSet.fill(0);
    this.restorePieces();
    if (this.topPanel) {
      const { reg, vram } = this.machine.vdp;
      const sat = (reg[5] & 126) << 9;
      for (let i = 0; i < 4; i++) {
        const p = sat + i * 8;
        if (word(vram, p) !== 136 || vram[p + 2] !== 5 || word(vram, p + 6) !== [240, 256, 400, 416][i]) continue;
        this.spriteSet[i] = 1;
        this.spriteEntry[i * 4 + 1] = -1024;
      }
    }
    return this.match(renderer);
  }
  private match(renderer: WideRenderer) {
    this.wall = banded(this.machine) && fortress(this.machine);
    this.repeat = trackRepeats(this.machine);
    if (banded(this.machine)) return bandsMatch(this.machine);
    return this.repeat || renderer.mapMismatches(this, 0, MISMATCH_LIMIT) <= MISMATCH_LIMIT;
  }

  /** Layer 0: the stage, its lowest row repeated below. Layer 1: plane B, repeated sideways, the backdrop above it. */
  tile(layer: number, cellX: number, cellY: number): number {
    if (layer === 0) {
      const ram = this.machine.ram;
      if (this.wall && cellY >= 0 && cellY < WALL_ROWS) {
        if (cellX < WALL_LEFT || cellX >= WALL_END) return 0;
        const v = this.machine.vdp;
        return word(v.vram, ((v.reg[2] & 56) << 10) + cellY * 128 + (cellX & 63) * 2);
      }
      if (this.repeat) {
        const v = this.machine.vdp;
        const top = this.originY[0] >> 3;
        if (cellY < top) return 0;
        return word(v.vram, ((v.reg[2] & 56) << 10) + (Math.min(this.pictureBottom, cellY) & 31) * 128 + (cellX & 63) * 2);
      }
      if (cellY > this.pictureBottom && cellX >= 0 && cellX < CELLS) {
        let floor = this.floor[cellX];
        if (floor === -2) floor = this.floor[cellX] = floorRow(ram, this.machine.vdp.vram, cellX);
        if (floor >= 0 && cellY > floor) cellY = floor;
      }
      return stageEntry(ram, cellX, cellY);
    }
    if (cellY < this.bTop) return 0;
    if (cellY > this.bBottom) cellY = this.bBottom;
    const vram = this.machine.vdp.vram;
    const at = this.bBase + ((cellY & 31) * this.bWidth + (cellX & (this.bWidth - 1))) * 2;
    return (vram[at] << 8) | vram[at + 1];
  }

  /** In a stage, and plane A shows the map. Asked between frames: compares with the picture last drawn. */
  private inStage(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer || !stageTables(this.machine)) return false;
    this.place();
    return this.match(renderer);
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const want = !this.forceConsole && (this.viewWidth > SCREEN_WIDTH || this.viewHeight > SCREEN_HEIGHT);
    const good = want && this.inStage();
    if (!good) {
      this.on = false;
      this.waited = 0;
    } else if (!this.on && (isDark(this.machine) || ++this.waited > GROW_AFTER)) {
      this.on = true;
      this.waited = 0;
    }
    this.scene = this.on ? "stage" : "console";
    renderer.map = this;
    renderer.around = this.on ? "map" : "none";
    if (!this.on) return renderer.setView(0, 0, 0, 0);
    const w = Math.max(0, this.viewWidth - SCREEN_WIDTH);
    const h = Math.max(0, this.viewHeight - SCREEN_HEIGHT);
    return renderer.setView(w >> 1, w - (w >> 1), h >> 1, h - (h >> 1));
  }

  /** Where each layer's world sits at the picture's top-left, with the scroll the chip has now. */
  private place(): void {
    const m = this.machine;
    const ram = m.ram;
    this.floor.fill(-2); // looked for again each frame: tiles may still be arriving when the view grows
    const reg = m.vdp.reg;
    const hsA = hScroll(m, 0);
    const vsA = m.vdp.vsram[0] & 0x3ff;
    this.originX[0] = nearest(word(ram, CAMERA_X), -hsA, 512);
    this.originY[0] = nearest(word(ram, CAMERA_Y), vsA, 256);
    this.scrollX[0] = hsA;
    this.scrollY[0] = vsA;
    this.pictureBottom = ((this.originY[0] + SCREEN_HEIGHT) >> 3) - 1;
    const hsB = hScroll(m, 1);
    const vsB = m.vdp.vsram[1] & 0x3ff;
    let top = vsB & 255;
    if (top >= 256 - 32) top -= 256; // rows from the bottom of the page wrapped to the top
    this.originX[1] = -hsB & 511;
    this.originY[1] = top;
    this.scrollX[1] = hsB;
    this.scrollY[1] = vsB;
    this.bBase = (reg[4] & 0x07) << 13;
    this.bWidth = 64;
    this.bTop = top >> 3;
    this.bBottom = Math.min(31, (top + SCREEN_HEIGHT - 1) >> 3);
  }
}

export function wideView(machine: Genesis): GunstarWideView {
  return new GunstarWideView(machine);
}
