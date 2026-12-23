// Thunder Force II's wide view: both planes drawn past the console's picture from the unpacked
// stage maps in work RAM, through the renderer's "map" source. Top-view stages wrap seamlessly on
// all four sides (4,096 x 4,096 Plane A, 2,048 x 2,048 Plane B); side-view stages widen left and
// right from their column-major RAM layouts. The 24-pixel top window status bar stays readable at
// the top-centre of the picture. Never writes the game's memory.
//
// Work RAM layout (identical on US and Japan MD builds):
//   $FF981A word: stage number (1..5 in play, 0 on title/config)
//   $FF9A38 word: view mode (0 = top-view, 1 = side-view)
//   $FF999E / $FF99A0 signed words: Plane A camera x / y
//   $FF99A2 / $FF99A4 signed words: Plane B camera x / y
//   $FF4000: Plane A map grid (top-view: 128 x 128 bytes, stride $80; side-view: up to 504 cols x 8 bytes)
//   $FF0000: Plane A 32 x 32 block table (16 bytes per block, 4 x 4 tile bytes; high byte $80 in
//            stages 1..4, $00 in stage 5)
//   $FF3000: Plane B map grid (top-view: 64 x 64 bytes, stride $40; side-view: up to 256 cols x 8 bytes)
//   $FF1000: Plane B 32 x 32 block table (32 bytes per block, 4 x 4 16-bit VDP name entries)

import type { WideViewRules } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { type MapSource, wideRenderer } from "../../wideview/render.ts";
import { thunderForce2 } from "../catalogue/games.ts";
import { s16, u16 } from "../shared/bytes.ts";
import { isDark } from "../shared/fog.ts";
import { RemovedCells } from "./removed.ts";
import { sideColumns, sideMap } from "./sidemap.ts";
import { FieldSprites, LIST_SPRITES, MASK, OUT_OF_SIGHT, SPRITE_TABLE, codeShift } from "./sprites.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** Height of the top window status bar (VDP register 18 = 3 -> 3 tile rows = 24 lines). */
export const STATUS_LINES = 24;
/** Visible Plane A cells below the status bar that may differ from the RAM map (streaming edge). */
export const MISMATCH_LIMIT = 8;
/** The name table of the game's Plane A, whichever plane of the chip shows it. */
const FIELD_TABLE = 0xc000;
/** Room for the whole sprite list once more and for every ground enemy of a stage in up to four pieces. */
const EXTRA_ROOM = LIST_SPRITES + 256 * 4;

export const ADDR_STAGE = 0x981a;
export const ADDR_MODE = 0x9a38;
/** 0 in play; from 1 on the side view's boss is there. */
export const ADDR_BOSS = 0x9a3c;
/** 0 in play; stage 5: 1 once the last core on the ground is gone and only the bases are left, over stars. */
export const ADDR_SPACE = 0x9a86;
export const ADDR_CAM_AX = 0x999e;
export const ADDR_CAM_AY = 0x99a0;
export const ADDR_CAM_BX = 0x99a2;
export const ADDR_CAM_BY = 0x99a4;

/** Nearest world pixel matching a 9-bit VDP plane scroll value (0..511). */
export function align9(cam: number, scr: number): number {
  return cam + (((scr - cam + 256) & 511) - 256);
}

/** One 8x8 cell from the top-view RAM maps (layer 0 = Plane A, layer 1 = Plane B). */
export function topCell(ram: Uint8Array, layer: number, cellX: number, cellY: number, stage: number): number {
  if (layer === 0) {
    const wx = cellX & 511;
    const wy = cellY & 511;
    const blk = ram[0x4000 + ((wy >> 2) << 7) + (wx >> 2)];
    const tile = ram[0x0000 + (blk << 4) + ((wy & 3) << 2) + (wx & 3)];
    return (stage === 5 ? 0 : 0x8000) | tile;
  }
  const wx = cellX & 255;
  const wy = cellY & 255;
  const blk = ram[0x3000 + ((wy >> 2) << 6) + (wx >> 2)];
  // The game sends them to the chip without the "in front" bit ($00190C, $0019C8); stage 5's map has it.
  return u16(ram, 0x1000 + (blk << 5) + (((wy & 3) << 2) + (wx & 3)) * 2) & 0x7fff;
}

/** One 8x8 cell from the side-view RAM maps (layer 0 = Plane A, layer 1 = Plane B), or 0 outside bounds. */
export function sideCell(ram: Uint8Array, layer: number, cellX: number, cellY: number, stage: number): number {
  if (cellX < 0 || cellY < 0 || cellY >= 32) return 0;
  const bx = cellX >> 2;
  if (bx >= sideColumns(layer, stage)) return 0;
  const by = cellY >> 2;
  if (layer === 0) {
    const blk = ram[0x4000 + (bx << 3) + by];
    const tile = ram[0x0000 + (blk << 4) + ((cellY & 3) << 2) + (cellX & 3)];
    return (stage === 5 ? 0 : 0x8000) | tile;
  }
  const blk = ram[0x3000 + (bx << 3) + by];
  return u16(ram, 0x1000 + (blk << 5) + (((cellY & 3) << 2) + (cellX & 3)) * 2);
}

/** One 8x8 cell for the active view mode (0 = top-view, 1 = side-view). */
export function cellEntry(ram: Uint8Array, mode: number, layer: number, cellX: number, cellY: number, stage: number): number {
  return mode === 0 ? topCell(ram, layer, cellX, cellY, stage) : sideCell(ram, layer, cellX, cellY, stage);
}

/** True when VDP and work-RAM state match active top-view or side-view gameplay. */
export function inPlay(machine: Genesis): boolean {
  const { vdp, ram } = machine;
  if ((vdp.reg[1] & 0x40) === 0) return false;
  if (vdp.reg[16] !== 0x11 || (vdp.reg[11] & 7) !== 0) return false;
  if (vdp.reg[17] !== 0 || vdp.reg[18] !== 3) return false;
  const stage = u16(ram, ADDR_STAGE);
  const mode = u16(ram, ADDR_MODE);
  return stage >= 1 && stage <= 5 && (mode === 0 || mode === 1);
}

/**
 * The chip's plane (0 = A, 1 = B) that shows the game's Plane A map. In stage 5 the game swaps the two
 * name tables ($005606), so that the ground is in front.
 */
export function fieldPlane(machine: Genesis): number {
  return (machine.vdp.reg[2] & 0x38) << 10 === 0xe000 ? 1 : 0;
}

/**
 * Count mismatches between visible Plane A cells (below the 24-px status bar) and the map, in work RAM or as
 * `sideMap` lays it out; cleared cells do not count.
 */
export function planeMismatches(machine: Genesis, mode: number, originX: number, originY: number, map: Uint8Array = machine.ram): number {
  const { vdp, ram } = machine;
  const base = fieldPlane(machine) === 0 ? (vdp.reg[2] & 0x38) << 10 : (vdp.reg[4] & 0x07) << 13;
  const stage = u16(ram, ADDR_STAGE);
  const cellX0 = originX >> 3;
  const cellY0 = originY >> 3;
  let misses = 0;
  for (let sy = 3; sy < 28; sy++) {
    for (let sx = 0; sx < 40; sx++) {
      const wx = cellX0 + sx;
      const wy = mode === 0 ? cellY0 + sy : (cellY0 + sy) & 31;
      const px = wx & 63;
      const py = (cellY0 + sy) & 63;
      const got = u16(vdp.vram, base + ((py << 6) + px) * 2);
      const want = cellEntry(map, mode, 0, wx, wy, stage);
      // A cleared cell is a block the player shot away; the game clears it on the plane only.
      if (got !== 0 && got !== want) {
        misses++;
        if (misses > MISMATCH_LIMIT) return misses;
      }
    }
  }
  return misses;
}

/** The game's field of stars ($001FB4): its whole plane, every cell empty or one of three stars. */
function allStars(vram: Uint8Array): boolean {
  for (let at = FIELD_TABLE; at < FIELD_TABLE + 0x2000; at += 2) if (u16(vram, at) > 3) return false;
  return true;
}

class ThunderForce2WideView implements MapSource, WideViewRules {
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
  /** The sprite numbers whose place `placeSprites` gives in this frame. */
  private readonly moved = new Uint8Array(LIST_SPRITES);
  extraCount = 0;
  readonly extraEntry = new Int16Array(EXTRA_ROOM * 4);
  private readonly sprites: FieldSprites | null;
  /** Ground the player has shot away. */
  private readonly removed: RemovedCells | null;
  /** Tile 0 is empty and the backdrop black, as in every side view: a cell of tile 0 is then plain black. */
  private emptyTile = false;
  /** The map in use: work RAM, or a boss fight's own. */
  private map: Uint8Array;
  private bossMap: Uint8Array = new Uint8Array(0);
  private bossStage = 0;
  private mode = 0;
  private stage = 1;
  /** The chip's plane with the game's Plane A map (see fieldPlane): `originX[field]` is that map's place. */
  private field = 0;
  /** Stage 5's end: the game's Plane A is no longer its map but one screenful of stars that goes round (64 by 64 cells). */
  private stars = false;
  private readonly machine: Genesis;
  private readonly supported: boolean;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.map = machine.ram;
    this.supported = thunderForce2.identify(machine.rom).support === "supported";
    const shift = this.supported ? codeShift(machine.rom) : null;
    this.sprites = shift === null ? null : new FieldSprites(machine, shift);
    this.removed = shift === null ? null : new RemovedCells(machine, shift);
  }

  stateLoad(): void {
    this.sprites?.clear();
    this.removed?.clear();
  }

  cover(x: number, y: number): number {
    // Past a side view's ends the source gives tile 0, which is empty there: sprites show over black.
    if (this.mode === 0 || this.emptyTile) return 0;
    return x < 0 || x >= sideColumns(0, this.stage) * 4 || y < 0 || y >= 32 ? 1 : 0;
  }

  /** What the chip's plane with the game's Plane A holds for a cell of the world (64 by 64 cells, going round). */
  private planeCell(x: number, y: number): number {
    return u16(this.machine.vdp.vram, FIELD_TABLE + (((y & 63) << 6) + (x & 63)) * 2);
  }

  tile(layer: number, x: number, y: number): number {
    if (layer === this.field) {
      if (this.stars) return this.planeCell(x, y);
      if (this.removed?.has(x, y)) return 0;
    }
    return cellEntry(this.map, this.mode, layer ^ this.field, x, y, this.stage);
  }

  /** What the game shows now, and where. */
  private place(): void {
    const { ram, rom, vdp } = this.machine;
    this.mode = u16(ram, ADDR_MODE);
    this.stage = u16(ram, ADDR_STAGE);
    // The boss's graphics are unpacked over the side view's block tables: its map comes from the ROM then.
    if (this.mode === 0 || u16(ram, ADDR_BOSS) === 0) this.map = ram;
    else {
      if (this.bossStage !== this.stage) this.bossMap = sideMap(rom, this.stage);
      this.bossStage = this.stage;
      this.map = this.bossMap;
    }
    const hbase = (vdp.reg[13] & 0x3f) << 10;
    const hA = u16(vdp.vram, hbase) & 0x3ff;
    const hB = u16(vdp.vram, hbase + 2) & 0x3ff;
    const vA = vdp.vsram[0] & 0x3ff;
    const vB = vdp.vsram[1] & 0x3ff;
    this.scrollX[0] = hA;
    this.scrollX[1] = hB;
    this.scrollY[0] = vA;
    this.scrollY[1] = vB;
    this.field = fieldPlane(this.machine);
    const a = this.field === 0 ? 0 : ADDR_CAM_BX - ADDR_CAM_AX;
    const b = -a;
    this.originX[0] = align9(s16(ram, ADDR_CAM_AX + a), -hA & 511);
    this.originX[1] = align9(s16(ram, ADDR_CAM_BX + b), -hB & 511);
    if (this.mode === 0) {
      this.originY[0] = align9(s16(ram, ADDR_CAM_AY + a), vA & 511);
      this.originY[1] = align9(s16(ram, ADDR_CAM_BY + b), vB & 511);
    } else {
      // The camera also rises a few pixels above the map's first row: the scroll is then just under 512.
      this.originY[0] = align9(0, vA & 511);
      this.originY[1] = align9(0, vB & 511);
    }
    this.stars = this.stage === 5 && this.mode === 0 && u16(ram, ADDR_SPACE) !== 0;
    if (!this.stars) return;
    // The stars drift by themselves: only the scroll says where they are.
    this.removed?.clear();
    this.originX[this.field] = -this.scrollX[this.field] & 511;
    this.originY[this.field] = this.scrollY[this.field] & 511;
  }

  /** Keeps what the player has shot away true to what the chip shows. */
  private lookAtGround(): void {
    if (!this.removed || this.stars) return;
    const x0 = this.originX[this.field] >> 3;
    const plane = (x: number, y: number) => this.planeCell(x, y);
    this.removed.look(x0, this.originY[this.field] >> 3, plane);
    if (this.mode === 1) this.removed.beside(x0, plane, (x, y) => sideCell(this.map, 0, x, y, this.stage));
  }

  /** What the chip shows is what the margins would go on with. */
  private matches(): boolean {
    // While the game still draws the stars over the ground, the plane is neither.
    if (this.stars) return allStars(this.machine.vdp.vram);
    return planeMismatches(this.machine, this.mode, this.originX[this.field], this.originY[this.field], this.map) <= MISMATCH_LIMIT;
  }

  /** The sprites the game put away because they lie past the console's screen, back at their places. */
  private placeSprites(): void {
    const { sprites } = this;
    if (!sprites) return;
    const shown = sprites.shown();
    this.extraCount = 0;
    // In the top view of stages 2 and 4 the game cuts its list short beside the status bar (its own
    // way to keep the sprites off it): the whole list again, behind itself, fills those lines.
    const again = shown && this.mode === 0 && (this.stage & 1) === 0;
    for (let n = 0; n < LIST_SPRITES; n++) {
      const entry = sprites.place.subarray(n * 4, n * 4 + 4);
      // Until the game sends its next list after a loaded state, only the mask is known not to belong in the margins.
      const mask = !shown && n === MASK && u16(this.machine.vdp.vram, SPRITE_TABLE + MASK * 8 + 6) === 0;
      const lost = mask || (shown && sprites.state[n] === 2);
      if (mask) this.spriteEntry[n * 4 + 1] = OUT_OF_SIGHT;
      else if (lost) this.spriteEntry.set(entry, n * 4);
      if (lost) this.spriteSet[n] = 1;
      else if (this.moved[n]) this.spriteSet[n] = 0;
      this.moved[n] = lost ? 1 : 0;
      if (again && sprites.state[n]) this.extraEntry.set(entry, this.extraCount++ * 4);
    }
    if (!shown || this.mode !== 0) return;
    // Ground enemies come last in the game's list too, so they stay behind the flying ones and the shots.
    const ground = this.field ^ 1;
    const past = (this.viewWidth - SCREEN_WIDTH + 1) >> 1;
    const over = (this.viewHeight - SCREEN_HEIGHT + 1) >> 1;
    this.extraCount = sprites.ground.waiting(this.extraEntry, this.extraCount, this.originX[ground], this.originY[ground], past, over);
  }

  ready(): boolean {
    if (!inPlay(this.machine) || isDark(this.machine)) return false;
    this.place();
    if (!this.matches()) return false;
    const { vram, reg, cram } = this.machine.vdp;
    this.emptyTile = cram[reg[7] & 0x3f] === 0 && vram.subarray(0, 32).every((v) => v === 0);
    this.placeSprites();
    this.lookAtGround();
    return true;
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const w = Math.max(0, this.viewWidth - SCREEN_WIDTH);
    const h = Math.max(0, this.viewHeight - SCREEN_HEIGHT);
    this.removed?.now();
    this.scene = "console";
    renderer.map = this;
    renderer.around = "none";
    if (!this.supported || this.forceConsole || (!w && !h) || !inPlay(this.machine) || isDark(this.machine)) {
      this.removed?.clear();
      return renderer.setView(0, 0, 0, 0);
    }
    this.place();
    if (!this.matches()) {
      this.removed?.clear();
      return renderer.setView(0, 0, 0, 0);
    }
    // The side-view map is 256 px tall, little more than the 224 px picture, so widen horizontally
    // only.
    const top = this.mode === 0 ? h >> 1 : 0;
    const bottom = this.mode === 0 ? h - top : 0;
    const left = w >> 1;
    const right = w - left;
    if (!left && !right && !top && !bottom) return renderer.setView(0, 0, 0, 0);
    this.scene = this.mode === 0 ? "top-view" : "side-view";
    renderer.around = "map";
    return renderer.setView(left, right, top, bottom);
  }
}

export function wideView(machine: Genesis): WideViewRules {
  return new ThunderForce2WideView(machine);
}
