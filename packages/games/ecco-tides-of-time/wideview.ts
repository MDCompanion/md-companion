// Ecco: The Tides of Time. The wider view draws the level past the console's picture from the
// two plane contexts in work RAM, through the renderer's "map" source. Off everywhere else,
// including the title. Pure. Never writes the game's memory.
//
// The public disassembly Cokie1/Ecco-The-Dolphin-Tides-Of-Time-Dissasembly-.IDB reads the same plane
// data in its ROM routine at $E8EBA and in the overlay routines at $E9094 and $E94BE.
//   Plane contexts at $FFDCC6 and $FFDCF0, 0x2A bytes each. +8 and +0xA are the world pixel at
//   the console picture's top-left (signed). +0x14 the block-map pointer, +0x1A the width in
//   128-pixel blocks, +0x1C the height, +0x22 the overlay-map pointer, +0x26 the overlay list.
//   A block-map word: low byte indexes the long table at $FFDD1A. Bit 10 set: that block, 16 by
//   16 name-table words. Bits 9 and 8 flip it (horizontal, vertical). Bit 10 clear: a filler of
//   $0000, or $8000 when bit 11 is set. Bit 15: overlays. Bit 14 set: the overlay-map word is a
//   byte offset into the list; clear: the overlay-map word is the one entry. An entry's high
//   byte is (y << 4 | x) inside the block and its low byte is the picture number. Pictures are
//   the longs at the pointer in $FFA568: a width byte, a height byte, then the words, copied
//   over the block and cut at its edge.
// The camera words at $FFAD84 and $FFAD88 track plane A's position; plane B keeps its own. In the
// margins, the far objects (objects.ts): the fish, enemies, crystals, shells and dolphins the game has
// in its lists but leaves out of its sprite list because they are off the console's picture, at the
// places its own draw loop had them, with their pictures from the ROM.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { eccoMeters } from "../shared/statussprites.ts";
import { isDark } from "../shared/fog.ts";
import type { Seen } from "./objects.ts";
import { ObjectWatch, TILE_BANK, placeSeen } from "./objects.ts";
import { s16 as ramWord, u16 as word, u32 as long } from "../shared/bytes.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The picture grows at a dark frame, or after this many frames of play in a row. */
const GROW_AFTER = 60;

const CTX_A = 0xdcc6;
const CTX_B = 0xdcf0;
const BLOCK_TABLE = 0xdd1a;
const OVERLAY_PICS = 0xa568;
/** The level byte. 0 on the title, before a level is in memory. */
export const LEVEL = 0xa7d0;

const MAP = 0x14;
const WIDTH = 0x1a;
const HEIGHT = 0x1c;
const OVERLAY = 0x22;
const LIST = 0x26;
const POS_X = 0x08;
const POS_Y = 0x0a;

/** Bytes at a 68000 address, in work RAM when the bank is $FF and in the ROM otherwise. */
function view(rom: Uint8Array, ram: Uint8Array, addr: number, n: number): Uint8Array | null {
  const a = addr >>> 0;
  if ((a & 0x00ff0000) === 0x00ff0000) {
    const o = a & 0xffff;
    if (o + n > ram.length) return null;
    return ram.subarray(o, o + n);
  }
  if (a >>> 24 === 0 && a + n <= rom.length) return rom.subarray(a, a + n);
  return null;
}

function wordAt(rom: Uint8Array, ram: Uint8Array, addr: number): number {
  const s = view(rom, ram, addr, 2);
  return s ? word(s, 0) : 0xffff;
}

function longAt(rom: Uint8Array, ram: Uint8Array, addr: number): number {
  const s = view(rom, ram, addr, 4);
  return s ? long(s, 0) : 0;
}

function mod(n: number, m: number): number {
  return ((n % m) + m) % m;
}

/**
 * Which cell of a row or column `size` cells long to read for world cell `n`, and whether to read it
 * flipped, given the console's picture covers cells `first` to `last`. Positions
 * here often run a whole level past the map (the map is read modulo its size), but the camera
 * stops at the level's edges: past them the copy of the level that holds the picture is mirrored,
 * which continues the edge without a seam (wrapping showed the far side of the level, sky beside
 * rock). Where the picture itself crosses from one copy to the next, the level wraps in the game
 * and so here.
 */
export function edgeCell(n: number, size: number, first: number, last: number): [number, boolean] {
  const copy = Math.floor(first / size);
  if (Math.floor(last / size) !== copy) return [mod(n, size), false];
  const m = mod(n - copy * size, size * 2);
  return m < size ? [m, false] : [size * 2 - 1 - m, true];
}

/**
 * The name-table word of world cell (cellX, cellY) on one plane, or 0 where the context has
 * no map. Mirrored past the level's edges (`edgeCell`), flip bits and all.
 */
export function layoutEntry(
  rom: Uint8Array,
  ram: Uint8Array,
  layer: number,
  cellX: number,
  cellY: number,
  seen?: readonly [number, number],
): number {
  const base = layer === 0 ? CTX_A : CTX_B;
  const width = word(ram, base + WIDTH);
  const height = word(ram, base + HEIGHT);
  if (width === 0 || height === 0) return 0;
  if ((long(ram, base + MAP) & 1) !== 0) return 0;
  // The picture as the context places it, joined with the one the chip shows (`seen`, a frame's
  // step away while moving), so that a plane crossing a copy's edge wraps for both.
  const x = ramWord(ram, base + POS_X);
  const y = ramWord(ram, base + POS_Y);
  const x0 = Math.min(x, seen ? seen[0] : x);
  const x1 = Math.max(x, seen ? seen[0] : x);
  const y0 = Math.min(y, seen ? seen[1] : y);
  const y1 = Math.max(y, seen ? seen[1] : y);
  const [cx, fx] = edgeCell(cellX, width * 16, x0 >> 3, (x1 + SCREEN_WIDTH - 1) >> 3);
  const [cy, fy] = edgeCell(cellY, height * 16, y0 >> 3, (y1 + SCREEN_HEIGHT - 1) >> 3);
  const value = inside(rom, ram, base, width, cx, cy);
  return fx || fy ? (value ^ (fx ? 0x0800 : 0) ^ (fy ? 0x1000 : 0)) & 0xffff : value;
}

/** The name-table word of a cell inside the map, overlays included. */
function inside(rom: Uint8Array, ram: Uint8Array, base: number, width: number, cellX: number, cellY: number): number {
  const mapPtr = long(ram, base + MAP);
  const bx = cellX >> 4;
  const by = cellY >> 4;
  const ix = cellX & 15;
  const iy = cellY & 15;
  const mapWord = wordAt(rom, ram, mapPtr + (by * width + bx) * 2);
  let value = 0;
  if ((mapWord & 0x0400) === 0) {
    value = (mapWord & 0x0800) !== 0 ? 0x8000 : 0;
  } else {
    const block = view(rom, ram, longAt(rom, ram, long(ram, BLOCK_TABLE) + (mapWord & 0xff) * 4), 0x200);
    if (!block) return 0;
    const h = (mapWord & 0x0200) !== 0;
    const v = (mapWord & 0x0100) !== 0;
    const sx = h ? 15 - ix : ix;
    const sy = v ? 15 - iy : iy;
    value = (word(block, (sy * 16 + sx) * 2) ^ (h ? 0x0800 : 0) ^ (v ? 0x1000 : 0)) & 0xffff;
  }
  if ((mapWord & 0x8000) === 0) return value;
  const ow = wordAt(rom, ram, long(ram, base + OVERLAY) + (by * width + bx) * 2);
  const entries: number[] = [];
  if ((mapWord & 0x4000) === 0) {
    if (ow !== 0xffff) entries.push(ow);
  } else {
    const start = long(ram, base + LIST) + ow;
    for (let i = 0; i < 64; i++) {
      const e = wordAt(rom, ram, start + i * 2);
      if (e === 0xffff) break;
      entries.push(e);
    }
  }
  const pics = long(ram, OVERLAY_PICS);
  for (const e of entries) {
    const x = (e >> 8) & 0xf;
    const y = e >> 12;
    const ptr = longAt(rom, ram, pics + (e & 0xff) * 4);
    const head = view(rom, ram, ptr, 2);
    if (!head || head[0] === 0 || head[1] === 0) continue;
    if (ix < x || iy < y || ix >= x + head[0] || iy >= y + head[1]) continue;
    value = wordAt(rom, ram, ptr + 2 + ((iy - y) * head[0] + (ix - x)) * 2);
  }
  return value;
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

/** The value nearest `near` that is congruent to `target` modulo `size`. */
function nearest(near: number, target: number, size: number): number {
  return near + mod(target - near + (size >> 1), size) - (size >> 1);
}

/**
 * The world pixel at the picture's top-left that the chip's scroll shows now, taken near the
 * context's position. The game moves a context in its loop and the chip's scroll follows at the
 * next blank, so on a moving frame the two differ by that frame's step.
 */
function shown(machine: Genesis, layer: number): [number, number] {
  const vdp = machine.vdp;
  const table = (vdp.reg[13] & 0x3f) << 10;
  const h = ((vdp.vram[table + layer * 2] << 8) | vdp.vram[table + layer * 2 + 1]) & 0x3ff;
  const v = vdp.vsram[layer] & 0x3ff;
  const base = layer === 0 ? CTX_A : CTX_B;
  return [nearest(ramWord(machine.ram, base + POS_X), -h, 512), nearest(ramWord(machine.ram, base + POS_Y), v, 256)];
}

// Tube of Medusa scrolls the background by line. Its first line still anchors
// the same map grid. The wide renderer applies each line's offset in placeMap.
function supportedScroll(machine: Genesis): boolean {
  const mode = machine.vdp.reg[11] & 7;
  return mode === 0 || (mode === 3 && machine.ram[LEVEL] === 25);
}

/** How many cells of the plane's 40 by 28 grid differ from the level. */
export function contradictions(machine: Genesis, layer = 0): number {
  if (!supportedScroll(machine)) return 40 * 28;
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

/**
 * A level is in memory and the chip is set up for one (no interlace, supported scroll mode, a
 * 64 by 32 plane), whatever the planes hold. False on the title, where the level byte is 0.
 */
export function levelLoaded(machine: Genesis): boolean {
  const reg = machine.vdp.reg;
  if (!supportedScroll(machine)) return false;
  if ((reg[12] & 6) !== 0) return false;
  if ((reg[12] & 1) === 0) return false;
  if ((reg[16] & 0x33) !== 1) return false;
  if (machine.ram[LEVEL] === 0) return false;
  const width = word(machine.ram, CTX_A + WIDTH);
  const height = word(machine.ram, CTX_A + HEIGHT);
  if (width === 0 || height === 0) return false;
  const table = long(machine.ram, BLOCK_TABLE);
  const tableInRam = (table & 0x00ff0000) === 0x00ff0000;
  const tableInRom = table >>> 24 === 0 && table >= 0x200 && table < machine.rom.length;
  return tableInRam || tableInRom;
}

/** A level is on screen and both planes are that level. False on the title, where the level byte is 0. */
export function inPlay(machine: Genesis): boolean {
  return levelLoaded(machine) && contradictions(machine, 0) === 0 && contradictions(machine, 1) === 0;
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

  /**
   * Each plane's top-left world pixel, and the scroll that goes with it. The position read before
   * a frame is the one the chip shows in that frame (its scroll is written at the blank that
   * starts it), so the scroll is the position's negative (horizontal) or itself (vertical). Taking
   * the chip's scroll as it stands before the frame puts the margins a frame's step off the picture
   * whenever Ecco moves.
   */
  private place(): void {
    for (let layer = 0; layer < 2; layer++) {
      this.seen[layer] = shown(this.machine, layer);
      const base = layer === 0 ? CTX_A : CTX_B;
      const x = ramWord(this.machine.ram, base + POS_X);
      const y = ramWord(this.machine.ram, base + POS_Y);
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
