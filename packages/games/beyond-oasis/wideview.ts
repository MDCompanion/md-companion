// Beyond Oasis's wide view: in play, the room drawn past the console's picture from the room's
// whole name table, which the game keeps unpacked in work RAM, through the renderer's "map"
// source; and every sprite piece the game leaves out at the picture's edge drawn in the margins,
// so nothing appears or vanishes there. The console's size everywhere else (title, diaries, the
// pause menu's full screens, the opening). Pure. Never writes the game's memory.
//
// The addresses come from the public disassembly of the US build
// (github.com/tylerphotos/beyondoasis-disasm: its RAM map, map notes and sprite listings), each
// checked on the running game. The other five builds have the same
// routines at other addresses (builds.ts) and the same work RAM; the four European ones draw 240
// lines and drop pieces 16 lines lower down:
//   Map state A at $FF1716: +$00 and +$04 the camera (the world pixel at the picture's top-left),
//   +$0E and +$10 the scroll words that go with it, +$16 plane A's name table for the whole room
//   (the chip's own entries), +$20 and +$22 the room's size in cells, +$24 the row shift, +$27
//   bit 0 "live". Map state B ($FF173E) has the same shape for plane B; in the rooms seen it is
//   not live and plane B shows only its blank tile.
//
// Far sprites. The game builds a fresh sprite list every second frame ($A196) from objects that
// live in the whole room, and each of its 18 piece loops drops a piece whose place is more than
// 32 pixels outside the picture. The tiles of a dropped piece are loaded all the same. So the same
// routine is run once more on a second machine: a copy of the work RAM as it is when the game's own
// build begins, and a copy of the ROM in which those 18 tests never fail. Its list is the game's
// list plus the dropped pieces; those are drawn in the margins while the game's list is on screen
// (it reaches the video chip one frame after it is built and stays two frames). The live game is
// only looked at.
//
// The bars. Ali's health and spirit bars, an enemy's health bar and the weapon in hand's picture
// are sprites (the bar routine at $A342, from the table of pieces at $A438), drawn at the left or
// right of the console's picture by a side word the game slides ($FF185A). In a bigger picture
// they go to its edges ("Status bars", the player's Display row): each piece found in the video
// chip's sprite table by the ROM's own table, given a place the margin's width further out and
// the top margin's height further up, and marked for the renderer as moved, so the console's
// middle no longer draws it. Past a room's edge the cells under them are uncovered and black.

import { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { isDark } from "../shared/fog.ts";
import { MISMATCH_LIMIT, SizeChooser, showSize } from "../shared/widesize.ts";
import { wideRenderer } from "../../wideview/render.ts";
import { BUILDS, buildOf } from "./builds.ts";
import type { Build } from "./builds.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";

export const MODE = 0x10ae;
export const ALI = 0x19e8;
export const MAP_FLAGS = 0x16f0;
/** Set while the pause menu is open (it takes Ali out of the object list and draws itself over the room). */
export const HOLD = 0x185d;
/** The two map states: plane A's, then plane B's. */
export const MAP_STATE = [0x1716, 0x173e] as const;
export const SPRITE_LIST = 0x13cc;
export const SPRITE_COUNT = 0x188a;
/** The routine that builds a frame's whole sprite list (US build). */
export const BUILD_AT = BUILDS[0].sprites;
/** How many screen-range tests the sprite loops hold between $A000 and $B800 (US build; as far from the routine in the others). */
export const CULL_SITES = 18;
/** Pieces drawn in the margins at most (the game's own list holds 80). */
export const MAX_FAR = 80;

function word(mem: Uint8Array, at: number): number {
  return (mem[at & 0xffff] << 8) | mem[(at + 1) & 0xffff];
}

function long(mem: Uint8Array, at: number): number {
  return ((word(mem, at) << 16) | word(mem, at + 2)) >>> 0;
}

/** True when a map state is live and its table and size are ones a room can have. */
export function stateSane(ram: Uint8Array, layer: number): boolean {
  const at = MAP_STATE[layer];
  if ((ram[at + 0x27] & 1) === 0) return false;
  const cols = word(ram, at + 0x20);
  const rows = word(ram, at + 0x22);
  const shift = word(ram, at + 0x24);
  if (cols < 40 || rows < 28 || cols > 256 || rows > 256 || shift > 9 || cols * 2 > 1 << shift) return false;
  const table = long(ram, at + 0x16);
  return table >>> 16 === 0xff && (table & 0xffff) + ((rows - 1) << shift) + cols * 2 <= 0x10000;
}

/** The room's size in cells, from plane A's map state: [columns, rows]. */
export function roomSize(ram: Uint8Array): [number, number] {
  return [word(ram, MAP_STATE[0] + 0x20), word(ram, MAP_STATE[0] + 0x22)];
}

/** The name-table entry of world cell (cellX, cellY) of a layer's map, or -1 outside it. */
export function cellEntry(ram: Uint8Array, layer: number, cellX: number, cellY: number): number {
  const at = MAP_STATE[layer];
  if (cellX < 0 || cellY < 0 || cellX >= word(ram, at + 0x20) || cellY >= word(ram, at + 0x22)) return -1;
  return word(ram, long(ram, at + 0x16) + (cellY << word(ram, at + 0x24)) + cellX * 2);
}

/** In play in a room (or paused over it): the main loop's mode, Ali present, plane A's map live and the screen laid out as the field. */
export function inPlay(machine: Genesis): boolean {
  const ram = machine.ram;
  const mode = word(ram, MODE) & 0x7c;
  if ((mode !== 8 && mode !== 0xc) || (word(ram, ALI) === 0 && ram[HOLD] === 0)) return false;
  // Bit 7 of the map flags swaps the two map states' roles: not seen, so not drawn.
  if ((ram[MAP_FLAGS] & 0x80) !== 0) return false;
  const reg = machine.vdp.reg;
  if ((reg[12] & 0x81) !== 0x81 || (reg[16] & 0x33) !== 0x01 || (reg[11] & 7) !== 0) return false;
  return stateSane(ram, 0);
}

/** How far down a piece may be before the loops drop it, counted from 32 pixels above the picture. */
const lowest = (b: Build) => b.lines + 32;

/** The ROM with every screen-range test of the sprite loops made unable to fail, or null when it is none of the six builds. */
export function buildAllRom(rom: Uint8Array): Uint8Array | null {
  const build = buildOf(rom);
  if (!build) return null;
  const moved = build.sprites - BUILD_AT;
  const copy = rom.slice();
  let sites = 0;
  for (let at = 0xa000 + moved; at < 0xb800 + moved; at += 2) {
    // cmpi.w #$100 (#$110 where 240 lines are drawn) or #$160 to a data register, then bhi: "outside the picture".
    const immediate = (rom[at + 2] << 8) | rom[at + 3];
    if (rom[at] !== 0x0c || (rom[at + 1] & 0xf8) !== 0x40 || rom[at + 4] !== 0x62) continue;
    if (immediate !== lowest(build) && immediate !== 0x160) continue;
    copy[at + 2] = 0xff;
    copy[at + 3] = 0xff;
    sites++;
  }
  return sites === CULL_SITES ? copy : null;
}

/** True when a sprite at these chip coordinates is one the game's loops drop. */
export function dropped(x: number, y: number, build = BUILDS[0]): boolean {
  return ((y - 0x60) & 0xffff) > lowest(build) || ((x - 0x60) & 0xffff) > 0x160;
}

/**
 * The pieces the game left out: the second machine's list (`all`, built with no piece dropped)
 * walked beside the game's own (`own`); whatever `all` holds between the game's entries is a
 * dropped piece. Four numbers each into `out` (x and y from the picture's top-left, size,
 * attribute). Returns how many, or -1 when the two lists do not agree (then none is drawn).
 */
export function farPieces(all: Uint8Array, own: Uint8Array, out: Int16Array, build = BUILDS[0]): number {
  const total = Math.min(80, word(all, SPRITE_COUNT));
  const mine = Math.min(80, word(own, SPRITE_COUNT));
  let next = 0;
  let count = 0;
  for (let n = 0; n < total; n++) {
    const at = SPRITE_LIST + n * 8;
    const to = SPRITE_LIST + next * 8;
    if (
      next < mine &&
      word(all, at) === word(own, to) &&
      ((all[at + 2] ^ own[to + 2]) & 15) === 0 &&
      word(all, at + 4) === word(own, to + 4) &&
      word(all, at + 6) === word(own, to + 6)
    ) {
      next++;
      continue;
    }
    const y = (word(all, at) << 16) >> 16;
    const x = (word(all, at + 6) << 16) >> 16;
    if (!dropped(x, y, build)) return -1;
    if (count * 4 >= out.length) continue;
    out[count * 4] = x - 128;
    out[count * 4 + 1] = y - 128;
    out[count * 4 + 2] = all[at + 2] & 0x0f;
    out[count * 4 + 3] = (word(all, at + 4) << 16) >> 16;
    count++;
  }
  // A list cut short at 80 sprites may lack the game's last ones; anything else is a disagreement.
  return next === mine || total === 80 ? count : -1;
}

/** The bars' nine pieces in the ROM (US build; as far from the sprite routine in the others), eight bytes each as in the sprite table: six for Ali's health and spirit points, three for an enemy's health. */
export const BAR_TABLE = 0xa438;
/** An enemy's bar is drawn at this position word less the side word, so on the other side from Ali's. */
export const BAR_MIRROR = 0x158;
/** The weapon in hand's picture under Ali's bars: position word (down), size and attribute as the bar routine at $A3B4 writes them, and its place across from the side word. */
export const ICON = { y: 0x118, size: 0x0a, attr: 0x85c7, x: 0x68 };
/** The bars end this many pixels from the console picture's edge: a margin at least this wide holds them whole. */
export const BAR_ROOM = 32;
/** A map entry for a cell past the room's edge under a moved bar: tile 1 of the module's own bank, solid colour 14 of palette line 0 (black in the game's own line, ROM $474). */
const BLACK_CELL = 0x10001;
/** The side word's range: 32 with Ali's bars at rest on the left, 312 on the right; between, they leave by one edge and come in by the other. */
export const SIDE_MAX = 344;

/**
 * The bars in the sprite table in video memory: the bar routine at $A342 writes them one after
 * another (first in the list in play, after the menu's own pieces while the pause menu is open):
 * Ali's six, then an enemy's three while one shows, then the weapon in hand's picture while that
 * shows. Each is recognised by the ROM's own table, and written to `out` at its own sprite number
 * (four numbers a sprite, as MapSource.spriteEntry) moved `dx` pixels towards the edge of its half
 * of the picture and `dy` up. Returns the first one's sprite number and how many; a count of 0
 * when the bars are not there (another screen, or the bars hidden), so nothing is moved.
 */
export function barPieces(
  rom: Uint8Array,
  vram: Uint8Array,
  table: number,
  dx: number,
  dy: number,
  out: Int16Array,
  bars = BAR_TABLE,
): { first: number; count: number } {
  const piece = (i: number) => {
    const at = (table + i * 8) & 0xffff;
    return { y: word(vram, at), size: vram[at + 2], attr: word(vram, at + 4), x: word(vram, at + 6) };
  };
  const put = (i: number, p: { y: number; size: number; attr: number; x: number }, shift: number) => {
    out[i * 4] = ((p.x << 16) >> 16) - 128 + shift;
    out[i * 4 + 1] = (p.y & 0x1ff) - 128 - dy;
    out[i * 4 + 2] = p.size;
    out[i * 4 + 3] = p.attr;
  };
  /** Piece `i` of the ROM's table, with its place across worked out from `base`. */
  const same = (p: { y: number; size: number; attr: number; x: number }, i: number, base: number) => {
    const t = bars + i * 8;
    return p.y === word(rom, t) && p.size === rom[t + 2] && p.attr === word(rom, t + 4) && p.x === ((word(rom, t + 6) + base) & 0xffff);
  };
  for (let first = 0; first + 6 <= 80; first++) {
    const side = (piece(first).x - word(rom, bars + 6)) & 0xffff;
    if (side > SIDE_MAX) continue;
    let ali = 0;
    while (ali < 6 && same(piece(first + ali), ali, side)) ali++;
    if (ali < 6) continue;
    // Ali's bars go to the edge of the half they are in; an enemy's to the other.
    const shift = side * 2 < SIDE_MAX ? -dx : dx;
    for (let i = 0; i < 6; i++) put(first + i, piece(first + i), shift);
    let count = 6;
    if (first + 9 <= 80 && [6, 7, 8].every((i) => same(piece(first + i), i, BAR_MIRROR - side))) {
      for (let i = 6; i < 9; i++) put(first + i, piece(first + i), -shift);
      count = 9;
    }
    if (first + count < 80) {
      const icon = piece(first + count);
      if (icon.y === ICON.y && icon.size === ICON.size && icon.attr === ICON.attr && icon.x === ((side + ICON.x) & 0xffff))
        put(first + count++, icon, shift);
    }
    return { first, count };
  }
  return { first: 0, count: 0 };
}

export class BeyondOasisWideView implements WideViewRules, MapSource {
  viewWidth = 320;
  viewHeight = 224;
  /** The Display row "Status bars": the game's bars at the edges of a bigger picture (the player's default), or where the console has them. */
  panelsAtEdges = true;
  readonly movesPanels = true;
  /** The bars moved to the edges in this frame: the first one's sprite number, and how many (0: none). */
  barFirst = 0;
  barCount = 0;
  /** Where the moved bars are, in pixels from the console picture's top-left: Ali's column, then an enemy's (x0, y0, x1, y1 each; empty when x1 <= x0). */
  private readonly barBox = new Int16Array(8);
  /** The module's own tile bank: tile 1 is solid colour 14, for the cells under a moved bar past the room's edge. */
  readonly mapTiles = new Uint8Array(0x10000).fill(0xee, 32, 64);
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 0;
  /** Colour 1: black, past the room's edges. */
  readonly coverRgb = new Uint8Array([0, 0, 0, 0, 0, 0]);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  extraCount = 0;
  readonly extraEntry = new Int16Array(MAX_FAR * 4);
  /** Whether the second machine built a list since the last frame began. */
  private built = false;
  private wanted = false;
  private readonly chooser = new SizeChooser();
  private columns = 0;
  private rows = 0;
  /** Whether plane B shows a room of its own (map state B live), and the entry it is blank with otherwise. */
  private second = false;
  private blank = 0;
  private readonly build: Build;
  /** The second machine the sprite routine is run on (null: none of the six builds). */
  scratch: Genesis | null = null;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.build = buildOf(machine.rom) ?? BUILDS[0];
    // Any other ROM keeps the console's own picture.
    const all = buildAllRom(machine.rom);
    if (!all) return;
    this.scratch = new Genesis(all);
    machine.onExec(this.build.sprites, (m) => this.buildAll(m));
  }

  /** Whether this copy of the game gets a wider picture at all. */
  get supported(): boolean {
    return this.scratch !== null;
  }

  /**
   * The game's sprite routine once more, on the second machine, from the work RAM as it is now
   * (the game's own build is about to begin). Its list is compared with the game's once that is built.
   */
  private buildAll(live: Genesis): void {
    const scratch = this.scratch;
    if (!scratch || !this.wanted) return;
    scratch.ram.set(live.ram);
    const cpu = scratch.cpu;
    // A return address of 0 on a stack of the copy's own, below the game's.
    const sp = (((live.cpu.r[15] & 0xffff) - 0x104) & 0xfffe) | 0xff0000;
    scratch.ram.fill(0, sp & 0xffff, (sp & 0xffff) + 4);
    cpu.r[15] = sp | 0xff000000;
    cpu.setSR(0x2700);
    cpu.pc = this.build.sprites;
    for (let steps = 0; cpu.pc !== 0 && steps < 60000 && !cpu.halted; steps++) cpu.step();
    this.built = cpu.pc === 0;
  }

  /** Whether a cell of the room's world lies under a moved bar (the black past the room's edge must not hide it). */
  private underBars(cellX: number, cellY: number): boolean {
    const x = cellX * 8 - this.originX[0];
    const y = cellY * 8 - this.originY[0];
    const box = this.barBox;
    // Two cells more each way: the chip's scroll may be some pixels behind the camera words while the view moves, and past the room's edge all is black anyway.
    for (let b = 0; b < 8; b += 4) {
      if (box[b + 2] > box[b] && x < box[b + 2] + 16 && x + 24 > box[b] && y < box[b + 3] + 16 && y + 24 > box[b + 1]) return true;
    }
    return false;
  }

  private outside(cellX: number, cellY: number): boolean {
    return cellX < 0 || cellY < 0 || cellX >= this.columns || cellY >= this.rows;
  }

  cover(cellX: number, cellY: number): number {
    return this.outside(cellX, cellY) && !(this.barCount > 0 && this.underBars(cellX, cellY)) ? 1 : 0;
  }

  tile(layer: number, cellX: number, cellY: number): number {
    if (layer === 0 && this.barCount > 0 && this.outside(cellX, cellY) && this.underBars(cellX, cellY)) return BLACK_CELL;
    if (layer === 1 && !this.second) return this.blank;
    const entry = cellEntry(this.machine.ram, layer, cellX, cellY);
    return entry < 0 ? this.blank : entry;
  }

  /** The planes show the room: plane A its map, and plane B its own map when it has one. */
  private mapShown(renderer: WideRenderer): boolean {
    if (!inPlay(this.machine)) return false;
    this.place();
    if (renderer.mapMismatches(this, 0, MISMATCH_LIMIT) > MISMATCH_LIMIT) return false;
    return !this.second || renderer.mapMismatches(this, 1, MISMATCH_LIMIT) <= MISMATCH_LIMIT;
  }

  /**
   * The bars to the edges, from the sprite table as it is when the frame's first line is drawn
   * (the game copies a new list there between frames, after `beforeFrame`).
   */
  private placeBars(shown: boolean): void {
    this.spriteSet.fill(0, this.barFirst, this.barFirst + this.barCount);
    this.barCount = 0;
    const dx = (this.viewWidth - 320) >> 1;
    // A zoom that shows less than the whole picture: the bars are moved even where the margins are
    // too narrow to take them outwards, so that the renderer keeps them inside what is shown.
    const r = wideRenderer(this.machine);
    const cut = !!r && (r.seenWidth < r.outWidth || r.seenHeight < r.outHeight);
    if (shown && this.panelsAtEdges && (dx >= BAR_ROOM || cut)) {
      const vdp = this.machine.vdp;
      const table = (vdp.reg[5] & 0x7e) << 9;
      const bars = barPieces(
        this.machine.rom,
        vdp.vram,
        table,
        dx >= BAR_ROOM ? dx : 0,
        Math.max(0, this.viewHeight - this.build.lines) >> 1,
        this.spriteEntry,
        BAR_TABLE + this.build.sprites - BUILD_AT,
      );
      this.barFirst = bars.first;
      this.barCount = bars.count;
      // Moved: the renderer leaves them out of the console's middle (MapSource.spriteSet, 2).
      this.spriteSet.fill(2, this.barFirst, this.barFirst + this.barCount);
      this.barBox.fill(0);
      for (let i = 0; i < this.barCount; i++) {
        const e = (this.barFirst + i) * 4;
        const b = i >= 6 && i < 9 ? 4 : 0;
        const x = this.spriteEntry[e];
        const y = this.spriteEntry[e + 1];
        const size = this.spriteEntry[e + 2];
        const x1 = x + (((size >> 2) & 3) + 1) * 8;
        const y1 = y + ((size & 3) + 1) * 8;
        const empty = this.barBox[b + 2] <= this.barBox[b];
        if (empty || x < this.barBox[b]) this.barBox[b] = x;
        if (empty || y < this.barBox[b + 1]) this.barBox[b + 1] = y;
        if (empty || x1 > this.barBox[b + 2]) this.barBox[b + 2] = x1;
        if (empty || y1 > this.barBox[b + 3]) this.barBox[b + 3] = y1;
      }
    }
  }

  ready(renderer: WideRenderer): boolean {
    const shown = this.chooser.current === "wide" && !isDark(this.machine) && this.mapShown(renderer);
    this.placeBars(shown);
    return shown;
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const want = this.supported && !this.forceConsole && (this.viewWidth > 320 || this.viewHeight > this.build.lines);
    this.wanted = want;
    const good = want && this.mapShown(renderer);
    const size = this.chooser.step(good ? "wide" : "console", isDark(this.machine));
    // A list built in the frame just run is on screen from this frame until the next is built.
    if (this.built) {
      this.extraCount = Math.max(0, farPieces(this.scratch!.ram, this.machine.ram, this.extraEntry, this.build));
      this.built = false;
    }
    if (size !== "wide" || !good) this.extraCount = 0;
    renderer.map = this;
    return showSize(this, this.machine, renderer, size, this.build.lines);
  }

  /** Each layer's world at the picture's top-left: the camera words, with the scroll words kept beside them. */
  private place(): void {
    const ram = this.machine.ram;
    const vdp = this.machine.vdp;
    [this.columns, this.rows] = roomSize(ram);
    this.second = stateSane(ram, 1);
    // Plane B without a room of its own does not scroll and is blank on screen: its first cell is the blank.
    const tableB = (vdp.reg[4] & 0x07) << 13;
    this.blank = (vdp.vram[tableB] << 8) | vdp.vram[tableB + 1];
    for (let layer = 0; layer < 2; layer++) {
      const at = MAP_STATE[layer === 1 && this.second ? 1 : 0];
      this.originX[layer] = (word(ram, at) << 16) >> 16;
      this.originY[layer] = (word(ram, at + 4) << 16) >> 16;
      this.scrollX[layer] = word(ram, at + 0x0e) & 0x3ff;
      this.scrollY[layer] = word(ram, at + 0x10) & 0x3ff;
    }
  }
}

export function wideView(machine: Genesis): BeyondOasisWideView {
  return new BeyondOasisWideView(machine);
}
