// Monster World IV wide view: in play, the room drawn past the console's picture from the
// foreground and background layers in work RAM, through the renderer's "map" source. Off on
// the title, demo, door fades and full-screen menus. Pure. Never writes the game's memory.
//
// Each layer's record starts at $FFC716 (plane A, foreground) and $FFC71A (plane B, background;
// +4 bytes per field): status byte (+0: $C0 active in play, $80 during door fades; bits 0-1 on
// plane B mark horizontal parallax wrap), row shift byte (+1: stride = 8 << shift blocks),
// block-map pointer long (+$0C: $FFFF0000 for plane A, $FFFF3D00 for plane B), inclusive right
// and bottom pixel bounds (+$18, +$1A, biased by $1000), and camera X/Y words (+$24, +$30,
// biased by $1000). Screen shake offsets sit at $FFC782 and $FFC784.
// Each 16x16 block word holds a 10-bit index into the 4-tile metatile table at $FF4000 and
// bit 15 as the VDP priority bit. The top 32 lines (4 window rows) hold the status bar:
// hearts on the left (columns 0-16, 136 px) and Life Drops + gold on the right (columns 17-31).

import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { PLANE_CELLS, SCREEN_HEIGHT } from "../../machine/src/render.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource } from "../../wideview/render.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { isDark } from "../shared/fog.ts";

/** Grow on a fade or after half a second of matching play. */
const GROW_AFTER = 30;
/** Camera and room bounds are biased by this origin in pixel space. */
const CAMERA_ORIGIN = 0x1000;
/** Metatile table in work RAM: 4 name-table words (8 bytes) per 16x16 block. */
const METATILES = 0x4000;
/** Top status bar height in pixels (4 rows of 8-pixel cells). */
export const HUD_LINES = 32;
/** Column boundary in pixels between Hearts (left, 17 cells) and Life Drops + Gold (right, 15 cells). */
export const HUD_SPLIT = 136;

function signed(n: number): number {
  return n & 0x8000 ? n - 0x10000 : n;
}

function vramWord(vram: Uint8Array, at: number): number {
  return (vram[at] << 8) | vram[at + 1];
}

interface LayerInfo {
  base: number;
  stride: number;
  right: number;
  bottom: number;
  widthCells: number;
  heightCells: number;
  wraps: boolean;
  camX: number;
  camY: number;
}

/** Decode one layer's active record (0 = plane A foreground, 1 = plane B background). */
export function layerInfo(ram: Uint8Array, layer: number): LayerInfo | null {
  const off = layer * 4;
  const status = ram[0xc716 + off];
  if ((status & 0xc0) !== 0xc0) return null;
  const shift = ram[0xc717 + off];
  if (shift > 7) return null;
  const ptr = u32(ram, 0xc722 + off);
  if ((ptr & 0xff0000) !== 0xff0000) return null;
  const right = u16(ram, 0xc72e + off) - CAMERA_ORIGIN;
  const bottom = u16(ram, 0xc730 + off) - CAMERA_ORIGIN;
  if (right < 0 || bottom < 0) return null;
  const stride = 8 << shift;
  const widthBlocks = (right >> 4) + 1;
  const heightBlocks = (bottom >> 4) + 1;
  if (widthBlocks > stride || stride * heightBlocks > 8192) return null;
  const shakeX = layer === 0 ? signed(u16(ram, 0xc782)) : 0;
  const shakeY = layer === 0 ? signed(u16(ram, 0xc784)) : 0;
  return {
    base: ptr & 0xffff,
    stride,
    right,
    bottom,
    widthCells: widthBlocks * 2,
    heightCells: heightBlocks * 2,
    wraps: layer === 1 && (status & 3) !== 0,
    camX: u16(ram, 0xc73a + off) - CAMERA_ORIGIN + shakeX,
    camY: u16(ram, 0xc746 + off) - CAMERA_ORIGIN + shakeY,
  };
}

/** One 8x8 name-table entry from the layer's block map in work RAM. */
export function layerEntry(ram: Uint8Array, layer: number, cellX: number, cellY: number): number {
  const info = layerInfo(ram, layer);
  if (!info) return 0;
  let cx = cellX;
  if (info.wraps) cx = ((cx % info.widthCells) + info.widthCells) % info.widthCells;
  const px = Math.max(0, Math.min(info.right, cx * 8));
  const py = Math.max(0, Math.min(info.bottom, cellY * 8));
  const bx = px >> 4;
  const by = py >> 4;
  const blk = u16(ram, (info.base + (by * info.stride + bx) * 2) & 0xffff);
  const pri = blk & 0x8000;
  const idx = blk & 0x03ff;
  const subX = (px >> 3) & 1;
  const subY = (py >> 3) & 1;
  return u16(ram, METATILES + (idx << 3) + subY * 4 + subX * 2) | pri;
}

/**
 * The far layer's most common entry in its top cell row (its plain sky): drawn above the layer's
 * top, where the console's status bar hides the picture, instead of the top row repeated.
 */
export function skyEntry(ram: Uint8Array): number {
  const info = layerInfo(ram, 1);
  if (!info) return 0;
  const count = new Map<number, number>();
  let best = 0;
  let most = 0;
  for (let x = 0; x < info.widthCells; x++) {
    const entry = layerEntry(ram, 1, x, 0);
    const n = (count.get(entry) ?? 0) + 1;
    count.set(entry, n);
    if (n > most) {
      most = n;
      best = entry;
    }
  }
  return best;
}

/** True when an entry's tile has no transparent pixel. */
export function solidTile(vram: Uint8Array, entry: number): boolean {
  const at = (entry & 0x7ff) << 5;
  for (let i = 0; i < 32; i++) {
    const b = vram[at + i];
    if ((b & 0xf0) === 0 || (b & 0x0f) === 0) return false;
  }
  return true;
}

/** True when a foreground cell lies past the room's side walls or below its floor. */
export function outsideRoom(ram: Uint8Array, cellX: number, cellY: number): boolean {
  const info = layerInfo(ram, 0);
  if (!info) return true;
  return cellX < 0 || cellX >= info.widthCells || cellY >= info.heightCells;
}

/** Origin and matching VDP scroll for one layer. */
function viewOrigin(machine: Genesis, layer: number): { x: number; y: number; scroll: number; vs: number } | null {
  const info = layerInfo(machine.ram, layer);
  if (!info) return null;
  const reg = machine.vdp.reg;
  const sizeX = PLANE_CELLS[reg[16] & 3] * 8;
  const sizeY = PLANE_CELLS[(reg[16] >> 4) & 3] * 8;
  if (info.wraps) {
    return { x: 0, y: info.camY, scroll: 0, vs: info.camY & (sizeY - 1) };
  }
  return {
    x: info.camX,
    y: info.camY,
    scroll: -info.camX & (sizeX - 1),
    vs: info.camY & (sizeY - 1),
  };
}

/**
 * Count cells in the console's visible playfield (below the window) that disagree with
 * our RAM block-map reader. Works with per-line horizontal scroll (reg 11 = 3).
 */
export function planeMismatches(machine: Genesis, layer: number, limit = 1): number {
  const at = viewOrigin(machine, layer);
  if (!at) return limit;
  const vdp = machine.vdp;
  const reg = vdp.reg;
  const cols = reg[12] & 1 ? 40 : 32;
  const rows = reg[1] & 8 ? 30 : 28;
  const winRows = reg[17] === 0 && reg[18] < 0x80 ? reg[18] & 0x1f : 0;
  if (winRows >= rows - 4) return limit;
  const planeW = PLANE_CELLS[reg[16] & 3];
  const planeH = PLANE_CELLS[(reg[16] >> 4) & 3];
  const sizeX = planeW * 8;
  const sizeY = planeH * 8;
  const maskX = sizeX - 1;
  const maskY = sizeY - 1;
  const nameTable = layer ? (reg[4] & 0x07) << 13 : (reg[2] & 0x38) << 10;
  const hMode = reg[11] & 3;
  const hBase = (reg[13] & 0x3f) << 10;
  const vScroll = vdp.vsram[layer] & 0x3ff;
  const oy = at.y + (((vScroll - at.vs + (sizeY >> 1)) & maskY) - (sizeY >> 1));
  let bad = 0;
  const yStart = vScroll & 7 ? winRows + 1 : winRows;
  const yEnd = vScroll & 7 ? rows - 1 : rows;
  for (let ty = yStart; ty < yEnd; ty++) {
    const line = ty * 8;
    const hRow = hMode === 0 ? 0 : hMode === 3 ? line : line & ~7;
    const hScroll = vramWord(vdp.vram, hBase + hRow * 4 + layer * 2) & 0x3ff;
    const ox = at.x + (((at.scroll - hScroll + (sizeX >> 1)) & maskX) - (sizeX >> 1));
    const xStart = -hScroll & 7 ? 1 : 0;
    const xEnd = -hScroll & 7 ? cols - 1 : cols;
    const cellY = (oy + line) >> 3;
    const py = ((line + vScroll) & maskY) >> 3;
    const rowBase = nameTable + py * planeW * 2;
    for (let tx = xStart; tx < xEnd; tx++) {
      const px = ((tx * 8 - hScroll) & maskX) >> 3;
      const actual = vramWord(vdp.vram, rowBase + px * 2);
      const expected = layerEntry(machine.ram, layer, (ox + tx * 8) >> 3, cellY);
      if (actual !== expected && ++bad >= limit) return bad;
    }
  }
  return bad;
}

/** True while the game is in active play and our foreground reader matches plane A. */
export function inPlay(machine: Genesis): boolean {
  const reg = machine.vdp.reg;
  if ((reg[12] & 6) !== 0) return false;
  if ((reg[11] & 4) !== 0) return false;
  if (machine.ram[0x96c1] !== 0) return false;
  if (machine.ram[0xc716] !== 0xc0) return false;
  if (reg[17] === 0 && reg[18] < 0x80 && (reg[18] & 0x1f) >= 24) return false;
  return planeMismatches(machine, 0, 1) === 0;
}

/** True for the game's top-bar masking sprites or HUD icon sprites that move with the corner bar. */
function isTopBarSprite(vram: Uint8Array, at: number): boolean {
  const y = (vramWord(vram, at) & 0x3ff) - 128;
  const x = (vramWord(vram, at + 6) & 0x3ff) - 128;
  const sz = vram[at + 2] & 0x0f;
  const attr = vramWord(vram, at + 4);
  // Masking pair behind the status bar: attribute 0, 1x4 cells, at screen x = -128 or -118, y = 0.
  if (attr === 0 && sz === 3 && y === 0 && (x === -128 || x === -118)) return true;
  // Dummy spacer sprite at (128, 0) with attribute 0.
  if (attr === 0 && sz === 0 && y === 0 && x === 128) return true;
  // High-priority Life Drop and Gold icon sprites sitting inside the right side of the top bar.
  if ((attr & 0x8000) !== 0 && y >= 0 && y < HUD_LINES && x >= HUD_SPLIT) return true;
  return false;
}

export class MonsterWorld4WideView implements WideViewRules, MapSource {
  viewWidth = 256;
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
  readonly coverRgb = new Uint8Array([0, 0, 0, 0, 0, 0]);
  maskLeft = 0;
  parkedY = -1;
  topPanel = 0;
  readonly topPanelSplit = HUD_SPLIT;
  /** The three grey panels float over the room: the black round them shows the map. */
  readonly topPanelFloat = true;
  topPanelInMiddle = false;
  topPanelBelow = 0;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  private on = false;
  private waited = 0;
  private far = false;
  private sky = 0;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
  }

  /** Black past the room's walls and below its floor. */
  cover(cellX: number, cellY: number): number {
    return outsideRoom(this.machine.ram, cellX, cellY) ? 1 : 0;
  }

  ready(): boolean {
    this.hideTopBarSprites();
    return this.on;
  }

  /**
   * With the status bar in the top corners, hide its masking sprites and right-side icon sprites
   * from the map's middle pass so they do not cut or duplicate across the open top gap. The
   * console's own lines keep them so the corner panels copy them whole.
   */
  private hideTopBarSprites(): void {
    this.spriteSet.fill(0);
    if (!this.on || this.topPanel === 0 || this.topPanelInMiddle) return;
    const vdp = this.machine.vdp;
    const table = (vdp.reg[5] & 0x7f) << 9;
    let index = 0;
    for (let n = 0; n < 64; n++) {
      const at = table + index * 8;
      if (isTopBarSprite(vdp.vram, at)) {
        this.spriteSet[index] = 1;
        this.spriteEntry.set([0, -4096, 3, 0], index * 4);
      }
      index = vdp.vram[at + 3] & 0x7f;
      if (index === 0 || index >= 64) break;
    }
  }

  /** Layer 0 is the room. Layer 1 is the far layer while it agrees with plane B. */
  tile(layer: number, cellX: number, cellY: number): number {
    if (layer !== 0 && !this.far) return 0;
    if (layer !== 0 && cellY < 0) return this.sky;
    const entry = layerEntry(this.machine.ram, layer, cellX, cellY);
    // Above the room's top, only solid tiles (a ceiling) repeat; see-through ones (stars) let the sky show.
    if (cellY < 0 && this.far && !solidTile(this.machine.vdp.vram, entry)) return 0;
    return entry;
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const reg = this.machine.vdp.reg;
    const pictureW = reg[12] & 1 ? 320 : 256;
    const pictureH = reg[1] & 8 ? 240 : SCREEN_HEIGHT;
    const want = !this.forceConsole && (this.viewWidth > pictureW || this.viewHeight > pictureH);
    const display = (reg[1] & 0x40) !== 0;
    const good = want && display && inPlay(this.machine);
    if (!good) {
      this.on = false;
      this.waited = want && !display && isDark(this.machine) ? GROW_AFTER : 0;
    } else if (!this.on && (isDark(this.machine) || ++this.waited > GROW_AFTER)) {
      this.on = true;
      this.waited = 0;
    }
    this.scene = this.on ? "level" : "console";
    renderer.map = this;
    renderer.around = this.on ? "map" : "none";
    if (!this.on) {
      return renderer.setView(0, 0, 0, 0);
    }
    this.place();
    const rows = reg[17] === 0 && reg[18] >= 4 && reg[18] < 0x80 ? reg[18] & 0x1f : 0;
    this.topPanelInMiddle = !this.panelsAtEdges;
    this.topPanel = this.topPanelInMiddle ? rows << 3 : rows >= HUD_LINES >> 3 ? HUD_LINES : 0;
    this.topPanelBelow = this.topPanelInMiddle || rows < HUD_LINES >> 3 ? 0 : (rows << 3) - HUD_LINES;
    const w = Math.max(0, this.viewWidth - pictureW);
    const h = Math.max(0, this.viewHeight - pictureH);
    return renderer.setView(w >> 1, w - (w >> 1), h >> 1, h - (h >> 1));
  }

  private place(): void {
    for (let layer = 0; layer < 2; layer++) {
      const at = viewOrigin(this.machine, layer) ?? viewOrigin(this.machine, 0);
      if (!at) continue;
      this.originX[layer] = at.x;
      this.originY[layer] = at.y;
      this.scrollX[layer] = at.scroll;
      this.scrollY[layer] = at.vs;
    }
    this.far = viewOrigin(this.machine, 1) !== null && planeMismatches(this.machine, 1, 1) === 0;
    this.sky = this.far ? skyEntry(this.machine.ram) : 0;
  }
}

export function wideView(machine: Genesis): MonsterWorld4WideView {
  return new MonsterWorld4WideView(machine);
}
