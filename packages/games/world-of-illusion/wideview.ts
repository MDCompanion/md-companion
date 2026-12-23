// World of Illusion Starring Mickey Mouse & Donald Duck's wide view: in single-player scrolling
// stages, both planes drawn past the console's picture from the level's unpacked 256x256 chunk
// layout in work RAM, through the shared chunked-level map source. The console's size everywhere
// else (title, menus, cutscenes, locked one-screen boss rooms, and two-player mode). Pure. Never
// writes the game's memory.
//
// Each plane has a 96-byte record in work RAM (identical on US, Europe and Japan builds), plane A's
// at $FF8500 and plane B's at $FF8560 (read by the row/column streamer at $AB20 in US, $AB1C in
// Europe, $A898 in Japan):
//   +$00 layout pointer in work RAM (32-byte rows, 1 byte per 256x256 chunk);
//   +$04 chunk table pointer in work RAM (512 bytes per chunk: 16x16 words of 16x16 metatiles);
//   +$08 metatile table pointer in work RAM (8 bytes per metatile: TL, TR, BL, BR name entries);
//   +$20 camera x (16.16 fixed point, integer word at +$20);
//   +$28 min x, +$2C max x (16.16 fixed point, integer words);
//   +$38 camera y (16.16 fixed point, integer word at +$38);
//   +$50 min y, +$54 max y (16.16 fixed point, integer words).
// Each chunk word holds a 9-bit metatile index (`& $01FF`); upper bits are collision flags.
// Mode flags live at $FFFFD8 (bit 1 set in two-player mode, which keeps the console picture).

import { pieces } from "./objects.ts";
import { Waiting } from "./waiting.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { hScrollRow } from "../../machine/src/render.ts";
import { ChunkedLevelMap, ChunkedWideView, HOLD_ROW_FOR, actLayout, blank, word } from "../shared/chunkedlevel.ts";
import type { ChunkedLevel } from "../shared/chunkedlevel.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The planes' records: A ($FF8500), then B ($FF8560). */
export const LAYER = [0x8500, 0x8560] as const;
/** Mode flags byte ($FFFFD8): bit 1 is set in two-player mode. */
export const MODE = 0xffd8;
/** 1 once the game has finished a picture and waits for the vertical blank ($7C76 in the US cartridge). */
const FINISHED = 0xfc60;
/** `ChunkedLevelMap.rowShift` for a row drawn from the plane itself. */
const FROM_PLANE = 0x7fffffff;
/** Rows under water sway this far from the camera at most. */
const WAVE = 32;
/** A message window's width in cells. */
const WINDOW_LEAST = 16;
const WINDOW_MOST = 38;
/** Layout row stride in 256x256 chunks. */
const LAYOUT_STRIDE = 32;
/** Maximum layout rows in the 256-byte layout buffer ($FFFA00 / $FFFB00). */
const LAYOUT_ROWS = 8;

function sword(ram: Uint8Array, at: number): number {
  const v = word(ram, at);
  return v >= 0x8000 ? v - 0x10000 : v;
}

/** `a` taken into [-n/2, n/2) modulo n. */
const near = (a: number, n: number) => (((a % n) + n + n / 2) % n) - n / 2;

function long(ram: Uint8Array, at: number): number {
  return ((word(ram, at) << 16) | word(ram, at + 2)) >>> 0;
}

/** A plane's camera bounds from its record: [minX, maxX, minY, maxY]. */
export function bounds(ram: Uint8Array, layer: number): [number, number, number, number] {
  const rec = LAYER[layer];
  return [sword(ram, rec + 0x28), sword(ram, rec + 0x2c), sword(ram, rec + 0x50), sword(ram, rec + 0x54)];
}

/** True when a layer's record holds valid work-RAM pointers and (for plane A) scrolling bounds. */
export function recordSane(ram: Uint8Array, layer: number): boolean {
  const rec = LAYER[layer];
  const layoutPtr = long(ram, rec + 0x00);
  const chunkPtr = long(ram, rec + 0x04);
  const metaPtr = long(ram, rec + 0x08);
  if ((layoutPtr & 0xff0000) !== 0xff0000 || (chunkPtr & 0xff0000) !== 0xff0000 || (metaPtr & 0xff0000) !== 0xff0000) {
    return false;
  }
  const [minX, maxX, minY, maxY] = bounds(ram, layer);
  if (minX < 0 || minY < 0 || maxX < minX || maxY < minY || maxX >= 0x4000 || maxY >= 0x4000) return false;
  if (layer === 0 && maxX <= minX) return false;
  return true;
}

/**
 * The name-table entry of world cell (cellX, cellY) of a plane's chunked layout, or 0 outside it.
 */
export function cellEntry(ram: Uint8Array, layer: number, cellX: number, cellY: number): number {
  if (cellY < 0) return 0;
  if (layer === 0) {
    if (cellX < 0) return 0;
    const [minX, maxX, minY, maxY] = bounds(ram, 0);
    if (cellX < minX >> 3 || cellX >= (maxX + SCREEN_WIDTH) >> 3 || cellY < minY >> 3 || cellY >= (maxY + SCREEN_HEIGHT) >> 3) {
      return 0;
    }
  }
  const rec = LAYER[layer];
  // As the streamer ($807A, $80DC) does: the place is a 16-bit word, and one past a layout row's
  // end runs on into the next row (the sky of the cloud ride is longer than a row).
  const mx = (cellX & 0x1fff) >> 1;
  const my = cellY >> 1;
  const at = (my >> 4) * LAYOUT_STRIDE + (mx >> 4);
  if (at >= LAYOUT_ROWS * LAYOUT_STRIDE || (layer === 0 && mx >> 4 >= LAYOUT_STRIDE)) return 0;
  const layoutPtr = long(ram, rec + 0x00);
  const chunkPtr = long(ram, rec + 0x04);
  const metaPtr = long(ram, rec + 0x08);
  const chunkId = ram[(layoutPtr + at) & 0xffff];
  const mtWord = word(ram, chunkPtr + chunkId * 512 + ((my & 15) * 16 + (mx & 15)) * 2);
  const mt = mtWord & 0x01ff;
  return blank(word(ram, metaPtr + mt * 8 + ((cellY & 1) * 2 + (cellX & 1)) * 2));
}

/** Width and height of plane B's populated chunk layout in 8x8 cells. */
function backgroundSize(ram: Uint8Array): { columns: number; rows: number } {
  if (!recordSane(ram, 1)) return { columns: 0, rows: 0 };
  const layoutPtr = long(ram, LAYER[1] + 0x00);
  let maxChunkX = 0;
  let maxChunkY = 0;
  for (let y = 0; y < LAYOUT_ROWS; y++) {
    for (let x = 0; x < LAYOUT_STRIDE; x++) {
      if (ram[(layoutPtr + y * LAYOUT_STRIDE + x) & 0xffff] !== 0) {
        if (x + 1 > maxChunkX) maxChunkX = x + 1;
        if (y + 1 > maxChunkY) maxChunkY = y + 1;
      }
    }
  }
  return { columns: maxChunkX * 32, rows: maxChunkY * 32 };
}

/**
 * True in a room no wider than the console's picture whose record says otherwise: the small sea
 * beds of Stage 3 have a camera that never moves and a foreground of one screen, with the same
 * clear cell everywhere to its right.
 */
export function oneScreen(ram: Uint8Array): boolean {
  const [minX, maxX, minY, maxY] = bounds(ram, 0);
  if (minX !== 0 || maxX > SCREEN_WIDTH) return false;
  const first = SCREEN_WIDTH >> 3;
  const clear = cellEntry(ram, 0, first, minY >> 3);
  for (let y = minY >> 3; y < (maxY + SCREEN_HEIGHT) >> 3; y++)
    for (let x = first; x < (maxX + SCREEN_WIDTH) >> 3; x++) if (cellEntry(ram, 0, x, y) !== clear) return false;
  return true;
}

/** True in a single-player scrolling stage with the gameplay VDP layout and a valid plane A record. */
export function inAct(machine: Genesis): boolean {
  if (!actLayout(machine, true)) return false;
  if ((machine.ram[MODE] & 0x02) !== 0) return false;
  return recordSane(machine.ram, 0) && !oneScreen(machine.ram);
}

export const LEVEL: ChunkedLevel = {
  cell: cellEntry,
  inAct,
  cameraX: LAYER[0] + 0x20,
  cameraY: LAYER[0] + 0x38,
  backgroundX: [LAYER[1] + 0x20],
  backgroundY: LAYER[1] + 0x38,
  backgroundSize,
  matchForegroundCamera: false,
  // Messages are drawn into the foreground in a framed window: 24 cells wide in the flying lesson
  // (30 in Japan), 22 (34) where a new trick is first of use. Admit only a window's high-priority
  // lettering and frame, between matching sides.
  overlay(machine, wx, wy, entry) {
    if ((entry & 0xe000) !== 0x8000) return false;
    const { vram } = machine.vdp;
    const row = 0xc000 + ((wy >> 3) & 31) * 128;
    const cell = (x: number) => word(vram, row + (x & 63) * 2);
    const x = wx >> 3;
    for (let left = x; left > x - WINDOW_MOST; left--) {
      const side = cell(left);
      if (side !== 0x8030 && side !== 0x8032 && side !== 0x9030) continue;
      for (let right = Math.max(x, left + WINDOW_LEAST - 1); right < left + WINDOW_MOST; right++)
        if (cell(right) === (side ^ 0x800)) return true;
      return false;
    }
    return false;
  },
};

export class WorldOfIllusionMap extends ChunkedLevelMap {
  /** Colour 1: black, past the level's camera bounds. */
  override readonly coverRgb = new Uint8Array([0, 0, 0, 0, 0, 0]);
  private minCol = 0;
  private maxCol = 0;
  private minRow = 0;
  private maxRow = 0;

  constructor(machine: Genesis) {
    super(machine, LEVEL);
  }

  override cover(cellX = 0, cellY = 0): number {
    return cellX < this.minCol || cellY < this.minRow || cellX >= this.maxCol || cellY >= this.maxRow ? 1 : 0;
  }

  /** Room for the pieces of a full picture on both sides. */
  override readonly extraEntry = new Int16Array(240 * 4);

  dx = 0;
  dy = 0;

  override ready(): boolean {
    this.spriteSet.fill(0);
    if (!super.ready()) return false;
    if (!this.dx && !this.dy) return true;
    // Read after vertical blank. Slots 2 and 3 belong to the pause message.
    const { vram, reg } = this.machine.vdp;
    const table = (reg[5] & 126) << 9;
    for (const i of [0, 1, 4, 5, 6]) {
      const a = table + 8 * i;
      const x = (word(vram, a + 6) & 511) - 128;
      const y = (word(vram, a) & 511) - 128;
      if (x !== [120, 156, 0, 0, 16, 36, 68][i] || y !== (i === 0 ? 12 : 8)) continue;
      this.spriteSet[i] = 2;
      const p = i * 4;
      this.spriteEntry[p] = x + (i < 2 ? 132 + this.dx : -this.dx);
      this.spriteEntry[p + 1] = y - this.dy;
      this.spriteEntry[p + 2] = vram[a + 2];
      this.spriteEntry[p + 3] = word(vram, a + 4);
    }
    return true;
  }

  /** Per world row of the far background: pictures since it last was its layout. Emptied outside a stage. */
  private readonly since = new Map<number, number>();
  /** Rows the game scrolls by the foreground's camera, or another's, over a plane it fills by the background's. */
  private readonly band = new Set<number>();

  override update(): boolean {
    if (!super.update()) {
      if (!LEVEL.inAct(this.machine)) this.since.clear();
      return false;
    }
    const { ram, vdp } = this.machine;
    const [minX, maxX, minY, maxY] = bounds(ram, 0);
    this.minCol = minX >> 3;
    this.maxCol = (maxX + SCREEN_WIDTH) >> 3;
    this.minRow = minY >> 3;
    this.maxRow = (maxY + SCREEN_HEIGHT) >> 3;
    // A row that scrolls with the background's camera is its layout, carried through the frame or
    // two the game takes to draw a new column. Any other row shows the plane itself.
    const camera = this.originX[1];
    const table = (vdp.reg[13] & 0x3f) << 10;
    const shown = this.originY[1] + near((vdp.vsram[1] & 0x3ff) - this.scrollY[1], 256);
    this.band.clear();
    for (let k = 0; k < this.rowsCount; k++) {
      const row = this.rowsFrom + k;
      const line = Math.max(0, Math.min(SCREEN_HEIGHT - 1, row * 8 + 4 - shown));
      const apart = near(-word(vdp.vram, table + hScrollRow(vdp.reg[11] & 3, line) * 4 + 2) - camera, 512);
      if (Math.abs(apart) > WAVE) {
        this.band.add(row);
        this.rowShift[k] = FROM_PLANE;
        continue;
      }
      if (this.rowShift[k] !== FROM_PLANE) this.since.set(row, 0);
      else {
        const n = (this.since.get(row) ?? HOLD_ROW_FOR) + 1;
        this.since.set(row, n);
        if (n < HOLD_ROW_FOR) this.rowShift[k] = 0;
      }
    }
    return true;
  }

  override tile(layer: number, cellX: number, cellY: number): number {
    // The console's picture where its camera is now. The rows were read at the last one's, and the
    // game may already have drawn over a row that has left since.
    const top = this.originY[1] >> 3;
    const bottom = (this.originY[1] + SCREEN_HEIGHT - 1) >> 3;
    const known = Math.max(this.rowsFrom, Math.min(this.rowsFrom + this.rowsCount - 1, cellY));
    if (layer === 1 && (cellY < top || cellY > bottom || cellY !== known) && this.band.has(known)) {
      // Above and below the picture a band goes on: the columns the plane holds, from the layout.
      const from = (Math.max(0, this.originX[1] - 0x60) >> 4) << 1;
      return cellEntry(this.machine.ram, 1, from + ((cellX - from) & 63), cellY);
    }
    return super.tile(layer, cellX, cellY);
  }
}

class WorldWideView extends ChunkedWideView {
  readonly movesPanels = true;
  private readonly waiting: Waiting;
  /** Extra pieces of the last picture. */
  private kept = 0;

  constructor(machine: Genesis, map: WorldOfIllusionMap) {
    super(machine, map);
    this.waiting = new Waiting(machine);
  }

  override beforeFrame(): boolean {
    this.kept = this.map.extraCount;
    const changed = super.beforeFrame();
    // The list of things to come is followed while the picture is the console's too.
    if (this.scene === "console") this.waiting.add(null, this.map.extraEntry, 0);
    return changed;
  }

  protected override sprites(): void {
    const map = this.map as WorldOfIllusionMap;
    const { rom, ram } = this.machine;
    const w = Math.max(0, this.viewWidth - SCREEN_WIDTH);
    const h = Math.max(0, this.viewHeight - SCREEN_HEIGHT);
    map.dx = this.panelsAtEdges ? w >> 1 : 0;
    map.dy = this.panelsAtEdges ? h >> 1 : 0;
    // While the game is still busy with a picture the chip keeps the last one, sprites and all.
    if (ram[FINISHED] !== 1) {
      map.extraCount = this.kept;
      this.waiting.wait();
      return;
    }
    const view = { left: -(w >> 1), right: SCREEN_WIDTH + w - (w >> 1), top: -(h >> 1), bottom: SCREEN_HEIGHT + h - (h >> 1) };
    map.extraCount = this.waiting.add(view, map.extraEntry, pieces(rom, ram, map.extraEntry, true, view));
  }
}

export function wideView(machine: Genesis): ChunkedWideView {
  return new WorldWideView(machine, new WorldOfIllusionMap(machine));
}
