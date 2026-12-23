// Ecco the Dolphin. The wider view draws the level past the console's picture from the two plane
// contexts in work RAM, through the renderer's "map" source. Off everywhere else, including the
// title. Pure. Never writes the game's memory.
//
// Measured by following the routine that fills a plane column (ROM $216E to $2284, the word copy at
// $21D0) and logging the context it is handed in a6:
//   Plane A's context at $FFDB64, plane B's at $FFDC88, $124 bytes each. +8 and +$A are the world
//   pixel at the console picture's top-left. +$18 the block-map pointer (bytes), +$1C the map's
//   size in bytes, +$1E its width in blocks (the stride), +$24 a table of 64 block pointers.
//   A map byte: $FF is the fixed block at ROM $69C68 (all $8000). Otherwise the low 6 bits pick
//   the block pointer, bit 7 flips it horizontally and bit 6 vertically. A block is 16 by 16
//   name-table words, row by row; a flipped word has the matching flip bit of the word xored.
// The sequel (ecco-tides-of-time/wideview.ts) has the same idea with other offsets and word maps.
// The position read before a frame plus the chip's scroll after it is 0 (mod the plane), so the
// scroll that goes with a position is its negative (horizontal) or itself (vertical).
// In the margins, the far objects (objects.ts): the fish, enemies, crystals, shells and dolphins
// the game has in its lists but leaves out of its sprite list because they are off the console's
// picture, at the places its own draw loop had them, with their pictures from the ROM.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { eccoMeters } from "../shared/statussprites.ts";
import { isDark } from "../shared/fog.ts";
import type { Seen } from "./objects.ts";
import { ObjectWatch, TILE_BANK, placeSeen } from "./objects.ts";
import { u16 as word, u32 as long } from "../shared/bytes.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The picture grows at a dark frame, or after this many frames of play in a row. */
const GROW_AFTER = 60;

/**
 * 1 through the opening scene and the title, 0 in play and in the attract demo (measured: idle
 * from power-on it is 1 from frame 362 to 2760, and again from 11670 when the opening comes round).
 * The opening is drawn from the same contexts, so this byte is what keeps the view off there.
 */
export const OPENING = 0xa576;
export const CTX_A = 0xdb64;
export const CTX_B = 0xdc88;
/** The block a map byte of $FF names (the `lea` at ROM $21B0). */
export const EMPTY_BLOCK = 0x69c68;

const POS_X = 0x08;
const POS_Y = 0x0a;
const MAP = 0x18;
const SIZE = 0x1c;
const STRIDE = 0x1e;
const BLOCKS = 0x24;

function signed(n: number): number {
  return n & 0x8000 ? n - 0x10000 : n;
}

/** Bytes at a 68000 address (24 bits), in work RAM when the bank is $FF and in the ROM otherwise. */
function view(rom: Uint8Array, ram: Uint8Array, addr: number, n: number): Uint8Array | null {
  const a = addr & 0xffffff;
  if (a >= 0xff0000) {
    const o = a & 0xffff;
    return o + n <= ram.length ? ram.subarray(o, o + n) : null;
  }
  return a + n <= rom.length ? rom.subarray(a, a + n) : null;
}

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

function base(layer: number): number {
  return layer === 0 ? CTX_A : CTX_B;
}

/** The map's width and height in blocks, or null when the context holds no usable map. */
function mapSize(ram: Uint8Array, ctx: number): [number, number] | null {
  const stride = word(ram, ctx + STRIDE);
  const size = word(ram, ctx + SIZE);
  if (stride === 0 || size === 0 || size % stride !== 0) return null;
  return [stride, size / stride];
}

/**
 * Which cell of a row or column `size` cells long to read for world cell `n`, and whether to read it
 * flipped, given the console's picture covers cells `first` to `last`. The game's
 * camera stops at a level's edges, so past them nothing is the console's: the copy of the level
 * that holds the picture is mirrored there, which continues the edge without a seam (wrapping
 * showed the far side of the level, a cut in the rock or sky beside the sea floor). Where the
 * picture itself crosses from one copy to the next, the level wraps in the game and so here.
 */
export function edgeCell(n: number, size: number, first: number, last: number): [number, boolean] {
  const copy = Math.floor(first / size);
  if (Math.floor(last / size) !== copy) return [mod(n, size), false];
  const m = mod(n - copy * size, size * 2);
  return m < size ? [m, false] : [size * 2 - 1 - m, true];
}

/**
 * The name-table word of world cell (cellX, cellY) on one plane, or 0 where the context has no map.
 * Mirrored past the level's edges (`edgeCell`), flip bits and all.
 */
export function layoutEntry(
  rom: Uint8Array,
  ram: Uint8Array,
  layer: number,
  cellX: number,
  cellY: number,
  seen?: readonly [number, number],
): number {
  const ctx = base(layer);
  const dims = mapSize(ram, ctx);
  if (!dims) return 0;
  const [width, height] = dims;
  // The picture as the context places it, joined with the one the chip shows (`seen`, a frame's
  // step away while moving), so that a plane crossing a copy's edge wraps for both.
  const x = signed(word(ram, ctx + POS_X));
  const y = signed(word(ram, ctx + POS_Y));
  const x0 = Math.min(x, seen ? seen[0] : x);
  const x1 = Math.max(x, seen ? seen[0] : x);
  const y0 = Math.min(y, seen ? seen[1] : y);
  const y1 = Math.max(y, seen ? seen[1] : y);
  const [cx, fx] = edgeCell(cellX, width * 16, x0 >> 3, (x1 + SCREEN_WIDTH - 1) >> 3);
  const [cy, fy] = edgeCell(cellY, height * 16, y0 >> 3, (y1 + SCREEN_HEIGHT - 1) >> 3);
  return (inside(rom, ram, ctx, width, cx, cy) ^ (fx ? 0x0800 : 0) ^ (fy ? 0x1000 : 0)) & 0xffff;
}

/** The name-table word of a cell inside the map. */
function inside(rom: Uint8Array, ram: Uint8Array, ctx: number, width: number, cellX: number, cellY: number): number {
  const bx = cellX >> 4;
  const by = cellY >> 4;
  const at = view(rom, ram, long(ram, ctx + MAP) + by * width + bx, 1);
  if (!at) return 0;
  const b = at[0];
  let ptr = EMPTY_BLOCK;
  let h = false;
  let v = false;
  if (b !== 0xff) {
    ptr = long(ram, ctx + BLOCKS + (b & 0x3f) * 4);
    h = (b & 0x80) !== 0;
    v = (b & 0x40) !== 0;
  }
  const block = view(rom, ram, ptr, 0x200);
  if (!block) return 0;
  const ix = h ? 15 - (cellX & 15) : cellX & 15;
  const iy = v ? 15 - (cellY & 15) : cellY & 15;
  return (word(block, (iy * 16 + ix) * 2) ^ (h ? 0x0800 : 0) ^ (v ? 0x1000 : 0)) & 0xffff;
}

/** The value nearest `near` that is congruent to `target` modulo `size`. */
function nearest(near: number, target: number, size: number): number {
  return near + mod(target - near + (size >> 1), size) - (size >> 1);
}

/** The world pixel at the picture's top-left that the chip's scroll shows now, taken near the context's position. */
function shown(machine: Genesis, layer: number): [number, number] {
  const vdp = machine.vdp;
  const table = (vdp.reg[13] & 0x3f) << 10;
  const h = ((vdp.vram[table + layer * 2] << 8) | vdp.vram[table + layer * 2 + 1]) & 0x3ff;
  const v = vdp.vsram[layer] & 0x3ff;
  const ctx = base(layer);
  return [nearest(signed(word(machine.ram, ctx + POS_X)), -h, 512), nearest(signed(word(machine.ram, ctx + POS_Y)), v, 256)];
}

function planeWord(machine: Genesis, layer: number, sx: number, sy: number): number {
  const vdp = machine.vdp;
  const table = (vdp.reg[13] & 0x3f) << 10;
  const h = ((vdp.vram[table + layer * 2] << 8) | vdp.vram[table + layer * 2 + 1]) & 0x3ff;
  const v = vdp.vsram[layer] & 0x3ff;
  const col = ((sx * 8 - h) & 511) >> 3;
  const row = ((sy * 8 + v) & 255) >> 3;
  const name = layer ? (vdp.reg[4] & 0x07) << 13 : (vdp.reg[2] & 0x38) << 10;
  const at = name + (row * 64 + col) * 2;
  return (vdp.vram[at] << 8) | vdp.vram[at + 1];
}

/** How many cells of one plane, on the console's picture, differ from the level. 1,120 when the lines do not share one scroll. */
export function contradictions(machine: Genesis, layer = 0): number {
  const vdp = machine.vdp;
  if ((vdp.reg[11] & 7) !== 0) return 40 * 28;
  if (!mapSize(machine.ram, base(layer))) return 40 * 28;
  const seen = shown(machine, layer);
  const [ox, oy] = seen;
  let bad = 0;
  for (let sy = 0; sy < 28; sy++) {
    for (let sx = 0; sx < 40; sx++) {
      const built = layoutEntry(machine.rom, machine.ram, layer, (ox + sx * 8) >> 3, (oy + sy * 8) >> 3, seen);
      if (built !== planeWord(machine, layer, sx, sy)) bad++;
    }
  }
  return bad;
}

/** A level is on screen in play (or the demo), and both planes are that level. */
export function inPlay(machine: Genesis): boolean {
  if (machine.ram[OPENING] !== 0) return false;
  const reg = machine.vdp.reg;
  if ((reg[11] & 7) !== 0) return false;
  if ((reg[12] & 6) !== 0) return false;
  if ((reg[12] & 1) === 0) return false;
  if ((reg[16] & 0x33) !== 1) return false;
  if (!mapSize(machine.ram, CTX_A) || !mapSize(machine.ram, CTX_B)) return false;
  return contradictions(machine, 0) === 0 && contradictions(machine, 1) === 0;
}

export class EccoWideView implements WideViewRules, MapSource {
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
  readonly coverRgb = new Uint8Array([0, 0, 0]);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  /** The far objects (objects.ts), drawn in the margins only, with their tiles from the ROM. */
  extraCount = 0;
  readonly extraEntry = new Int16Array(160 * 4);
  readonly extraTiles = new Uint8Array(TILE_BANK);
  /** Follows the game's object loop (it only looks). */
  readonly objects: ObjectWatch;
  /** The objects as the frame about to run shows them: the game's own (`near`) and the margins'. */
  objectsSeen: readonly Seen[] = [];
  private on = false;
  private waited = 0;
  /** Per layer, the picture's top-left the chip showed before this frame (`shown`). */
  private readonly seen: [number, number][] = [
    [0, 0],
    [0, 0],
  ];
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.objects = new ObjectWatch(machine);
  }

  cover(): number {
    return 0;
  }

  ready(renderer: WideRenderer): boolean {
    this.spriteSet.fill(0);
    if (this.on && this.panelsAtEdges) eccoMeters(this.machine, this, renderer);
    return this.on;
  }

  /** Layer 0 is plane A, layer 1 is plane B. Both wrap with the level. */
  tile(layer: number, cellX: number, cellY: number): number {
    if (layer > 1) return 0;
    return layoutEntry(this.machine.rom, this.machine.ram, layer, cellX, cellY, this.seen[layer]);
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
    this.scene = this.on ? "level" : "console";
    renderer.map = this;
    renderer.around = this.on ? "map" : "none";
    this.place();
    this.objectsSeen = this.objects.beforeFrame();
    this.extraCount = this.on
      ? placeSeen(this.machine.rom, this.machine.ram, this.machine.vdp.vram, this.objectsSeen, this.extraEntry, this.extraTiles)
      : 0;
    if (!this.on) return renderer.setView(0, 0, 0, 0);
    const w = Math.max(0, this.viewWidth - SCREEN_WIDTH);
    const h = Math.max(0, this.viewHeight - SCREEN_HEIGHT);
    return renderer.setView(w >> 1, w - (w >> 1), h >> 1, h - (h >> 1));
  }

  /** Each plane's top-left world pixel, and the scroll that goes with it. */
  private place(): void {
    for (let layer = 0; layer < 2; layer++) {
      this.seen[layer] = shown(this.machine, layer);
      const ctx = base(layer);
      const x = signed(word(this.machine.ram, ctx + POS_X));
      const y = signed(word(this.machine.ram, ctx + POS_Y));
      this.originX[layer] = x;
      this.originY[layer] = y;
      this.scrollX[layer] = -x & 0x3ff;
      this.scrollY[layer] = y & 0x3ff;
    }
  }
}

export function wideView(machine: Genesis): EccoWideView {
  return new EccoWideView(machine);
}
