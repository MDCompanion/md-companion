// Landstalker's wide view: in play, the current room drawn past the console's picture from the
// two block grids in work RAM, through the renderer's "map" source. Off on the title, in the
// demo and in the menus, and while the picture is not this room. Pure. Never writes the game's
// memory.
//
// Addresses are the public disassembly's (LandstalkerCentral/LSUSDISASM, lsconst.asm and
// mapengine.asm) and the placement is the public editor's (lordmir/landstalker_editor, the isometric
// block position), confirmed here against the console's own planes.
//
//   room number, one word, at $FF1204 (the first room reached is 139, the next 140);
//   the block camera, one byte each, at $FF1124 and $FF1125, and the nametable cursor at $FF1184;
//   the foreground grid at $FF7C02 and the background grid at $FFA6CA, each 74 by 74 words,
//   row by row, low address first; a word's low 10 bits pick a block;
//   the blocks at $FF5C02, 8 bytes each, four name-table words in order top-left, top-right,
//   bottom-left, bottom-right.
// The background sits two tiles to the right of the foreground. Of two blocks that cover one
// tile, the one further down the diagonal is in front. The camera words at $FF0100 and $FF0500
// are the game's own copy of the scroll; the planes were read with the chip's scroll.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { isDark } from "../shared/fog.ts";
import { u16 as word } from "../shared/bytes.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The picture grows at a dark frame, or after this many frames of the room in a row. */
const GROW_AFTER = 60;
const GRID = 74;
/** The game refreshes the picture in strips, so a room can disagree by a strip and still be that
 * room. A room change disagrees by far more (seen in two rooms). */
const REDRAW_LIMIT = 3 * 40;

export const ROOM = 0x1204;
const CAMERA_X = 0x1124;
const CAMERA_Y = 0x1125;
const CURSOR = 0x1184;
const FOREGROUND = 0x7c02;
const BACKGROUND = 0xa6ca;
const BLOCKS = 0x5c02;
/** The cursor word indexes this table; the result indexes the one below. Both are constant. */
const CURSOR_TABLE = 0xb77e;
const CELL_TABLE = 0xa77e;

interface Placement {
  hs: number;
  vs: number;
  addX: number;
  addY: number;
}

/** The scroll the chip is using, and where the room's grid sits in that scroll's tiles. */
function placement(machine: Genesis): Placement {
  const v = machine.vdp;
  const table = (v.reg[13] & 0x3f) << 10;
  const hs = word(v.vram, table) & 0x3ff;
  const vs10 = v.vsram[0] & 0x3ff;
  const vs = vs10 >= 512 ? vs10 - 1024 : vs10;
  const gx = machine.ram[CAMERA_X] - 11;
  const gy = machine.ram[CAMERA_Y];
  const index = word(machine.ram, CURSOR);
  const cursor = word(machine.rom, CURSOR_TABLE + index * 2);
  const off = (word(machine.rom, CELL_TABLE + cursor * 8) & 0x3fff) >> 1;
  const col = off & 63;
  const row = (off >> 6) & 31;
  let sx = 0;
  for (let s = -8; s < 48; s++)
    if (((s * 8 - hs) & 511) >> 3 === col) {
      sx = s;
      break;
    }
  let sy = 0;
  for (let s = -8; s < 40; s++)
    if (((s * 8 + vs) & 255) >> 3 === row) {
      sy = s;
      break;
    }
  return {
    hs,
    vs,
    addX: ((hs + sx * 8) >> 3) - (gx - gy) * 2,
    addY: ((vs + sy * 8) >> 3) - (gx + gy),
  };
}

/**
 * The block index drawn at world tile (wx, wy) of a layer, or 0 where the grid has none. The
 * background layer is the one two tiles to the right.
 */
function blockAt(machine: Genesis, layer: number, wx: number, wy: number, place: Placement): number {
  const addX = place.addX + (layer === 0 ? 0 : 2);
  let best = 0;
  let bestSum = -9999;
  for (let sy = 0; sy < 2; sy++) {
    for (let sx = 0; sx < 2; sx++) {
      const dx = wx - addX - sx;
      const sum = wy - place.addY - sy;
      if ((dx & 1) !== 0) continue;
      const half = dx >> 1;
      const gx2 = half + sum;
      const gy2 = sum - half;
      if ((gx2 & 1) !== 0 || (gy2 & 1) !== 0) continue;
      const gx = gx2 >> 1;
      const gy = gy2 >> 1;
      if (gx < 0 || gy < 0 || gx >= GRID || gy >= GRID) continue;
      const g = gx + gy;
      if (g < bestSum) continue;
      best = word(machine.ram, (layer === 0 ? FOREGROUND : BACKGROUND) + (gy * GRID + gx) * 2) & 0x3ff;
      bestSum = g;
    }
  }
  return best;
}

function entry(machine: Genesis, index: number, sub: number): number {
  return word(machine.ram, BLOCKS + index * 8 + sub * 2);
}

/**
 * The name-table word at screen cell (sx, sy) of a layer. Where the room has nothing it is
 * block 0's word, which is 0 in most rooms but $8800 (pattern 0 with the priority bit) in some:
 * the dark cave of room 141 is drawn that way, and with 0 here every empty cell disagreed.
 */
function roomEntry(machine: Genesis, layer: number, sx: number, sy: number, place: Placement): number {
  const hs = layer === 0 ? place.hs : word(machine.vdp.vram, ((machine.vdp.reg[13] & 0x3f) << 10) + 2) & 0x3ff;
  const vs10 = machine.vdp.vsram[layer] & 0x3ff;
  const vs = layer === 0 ? place.vs : vs10 >= 512 ? vs10 - 1024 : vs10;
  const wx = (hs + sx * 8) >> 3;
  const wy = (vs + sy * 8) >> 3;
  const index = blockAt(machine, layer, wx, wy, place);
  if (index === 0) return entry(machine, 0, 0);
  let sub = 0;
  const addX = place.addX + (layer === 0 ? 0 : 2);
  let bestSum = -9999;
  for (let ty = 0; ty < 2; ty++) {
    for (let tx = 0; tx < 2; tx++) {
      const dx = wx - addX - tx;
      const sum = wy - place.addY - ty;
      if ((dx & 1) !== 0) continue;
      const half = dx >> 1;
      const gx2 = half + sum;
      const gy2 = sum - half;
      if ((gx2 & 1) !== 0 || (gy2 & 1) !== 0) continue;
      const gx = gx2 >> 1;
      const gy = gy2 >> 1;
      if (gx < 0 || gy < 0 || gx >= GRID || gy >= GRID) continue;
      const g = gx + gy;
      if (g < bestSum) continue;
      if ((word(machine.ram, (layer === 0 ? FOREGROUND : BACKGROUND) + (gy * GRID + gx) * 2) & 0x3ff) !== index) continue;
      sub = tx + ty * 2;
      bestSum = g;
    }
  }
  return entry(machine, index, sub);
}

function planeWord(machine: Genesis, layer: number, sx: number, sy: number, place: Placement): number {
  const v = machine.vdp;
  const base = layer === 0 ? (v.reg[2] & 0x38) << 10 : (v.reg[4] & 0x07) << 13;
  const hs = layer === 0 ? place.hs : word(v.vram, ((v.reg[13] & 0x3f) << 10) + 2) & 0x3ff;
  const vs = v.vsram[layer] & 0x3ff;
  const col = ((sx * 8 - hs) & 511) >> 3;
  const row = ((sy * 8 + vs) & 255) >> 3;
  return word(v.vram, base + (row * 64 + col) * 2);
}

/**
 * How many of plane A's cells on the console's picture differ from the room. The picture is 40
 * by 28 cells. A screen the room is not on (the title, a menu, a room change) disagrees in the
 * hundreds; the strip the game is redrawing disagrees in under three rows.
 */
export function contradictions(machine: Genesis): number {
  const place = placement(machine);
  let bad = 0;
  for (let sy = 0; sy < 28; sy++) {
    for (let sx = 0; sx < 40; sx++) {
      if (roomEntry(machine, 0, sx, sy, place) !== planeWord(machine, 0, sx, sy, place)) bad++;
    }
  }
  return bad;
}

/** Play, in a room, with the picture showing that room. False on the title, in the demo and the menus. */
export function inPlay(machine: Genesis): boolean {
  const reg = machine.vdp.reg;
  if ((reg[11] & 7) !== 0) return false;
  if ((reg[12] & 1) === 0) return false;
  if ((reg[16] & 0x33) !== 1) return false;
  if (word(machine.ram, ROOM) === 0) return false;
  return contradictions(machine) < REDRAW_LIMIT;
}

export class LandstalkerWideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  readonly movesPanels = true;
  panelsAtEdges = false;
  topPanel = 0;
  // The hearts and gold share a continuous frame. Keep the strip intact.
  readonly topPanelSplit = SCREEN_WIDTH;
  // The strip is a 296 x 18 framed bar on black: the black outside the frame shows the room.
  readonly topPanelFloat = true;
  // In play the game turns the display off from line 186 (its line interrupt at 184) to load
  // graphics, which leaves a black band under the room: the room's own map is drawn there.
  readonly blankBandFrom = 186;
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
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  private on = false;
  private waited = 0;
  private place: Placement = { hs: 0, vs: 0, addX: 0, addY: 0 };
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
  }

  cover(cellX: number, cellY: number): number {
    const wx = (this.place.hs + cellX * 8) >> 3;
    const wy = (this.place.vs + cellY * 8) >> 3;
    if (blockAt(this.machine, 0, wx, wy, this.place) !== 0) return 0;
    if (blockAt(this.machine, 1, wx, wy, this.place) !== 0) return 0;
    return 1;
  }

  ready(): boolean {
    return this.on;
  }

  /** Layer 0 is the foreground, layer 1 the background two tiles to its right. */
  tile(layer: number, cellX: number, cellY: number): number {
    if (layer > 1) return 0;
    return roomEntry(this.machine, layer, cellX, cellY, this.place);
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const want = !this.forceConsole && (this.viewWidth > SCREEN_WIDTH || this.viewHeight > SCREEN_HEIGHT);
    const good = want && inPlay(this.machine);
    if (!good) {
      this.on = false;
      this.waited = 0;
    } else if (!this.on && (isDark(this.machine) || ++this.waited > GROW_AFTER)) {
      this.on = true;
      this.waited = 0;
    }
    this.scene = this.on ? "room" : "console";
    const reg = this.machine.vdp.reg;
    this.topPanel = this.on && this.panelsAtEdges && reg[17] === 0 && reg[18] === 3 && word(this.machine.ram, 0x1c00) === 0x66b4 ? 24 : 0;
    renderer.map = this;
    renderer.around = this.on ? "map" : "none";
    this.place = placement(this.machine);
    this.placeLayers();
    if (!this.on) return renderer.setView(0, 0, 0, 0);
    const w = Math.max(0, this.viewWidth - SCREEN_WIDTH);
    const h = Math.max(0, this.viewHeight - SCREEN_HEIGHT);
    return renderer.setView(w >> 1, w - (w >> 1), h >> 1, h - (h >> 1));
  }

  /** The console's top-left is world cell 0, and the scroll stored is the one the chip has now. */
  private placeLayers(): void {
    const v = this.machine.vdp;
    const table = (v.reg[13] & 0x3f) << 10;
    for (let layer = 0; layer < 2; layer++) {
      this.originX[layer] = 0;
      this.originY[layer] = 0;
      this.scrollX[layer] = word(v.vram, table + layer * 2) & 0x3ff;
      this.scrollY[layer] = v.vsram[layer] & 0x3ff;
    }
  }
}

export function wideView(machine: Genesis): LandstalkerWideView {
  return new LandstalkerWideView(machine);
}
