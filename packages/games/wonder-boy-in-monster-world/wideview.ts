// Wonder Boy in Monster World's wide view: in play, the room drawn past the console's picture
// from the layer in work RAM, through the renderer's "map" source. Off on the title and in
// menus. Pure. Never writes the game's memory.
//
// Measured (buttons only; the public decompilation matthewkris/wbmw-decomp port/map.c and
// port/world.h, and RAMPKORV/wonderboy-in-monster-world-disassembly's docs/formats.md, addresses
// only, confirmed here):
//   plane A's layer record at $FF9754. Camera words at +4 and +6, in a pixel space whose
//   origin is $1000. Flags byte at +0 (bit 1: one band of chunks). Four block-table longs at
//   +$10. Chunk-map pointer, a signed word, at +$22. Largest block column at +$44; the largest
//   block row times 64 at +$46.
//   A chunk is 16 by 12 block words. Band is the row divided by 12 (or 0 when the flag is set).
//   Chunk index is (column >> 4) + band * 8. The map byte's bit 7 means an empty chunk; otherwise
//   it picks a signed word at ROM $25CA, and the block word is in RAM at $FF5000 plus that base
//   plus (row % 12) * 32 + (column & 15) * 2. The block word's bits 8 and 9 pick the table and
//   its low byte the block. The four name-table words (top-left, top-right, bottom-left,
//   bottom-right) are the 8 bytes at that table. A block word of 0 is empty.
// Plane B's (the far layer's) record at $FF97D4 has the same format (wbmw-decomp port/rooms.c);
// byte +1 is the layer's kind, and kinds 3, 4, 5 and 7 repeat sideways (the decomp's notes, the
// table at $94CC). Both layers matched their planes cell for cell (0 differences) in the first
// outdoor area, in the first village's street and around its shop, the opening house.
// The camera words lead the chip by a frame while the camera moves, so the position drawn is
// taken from the chip's own scroll; the camera word only picks which 512-pixel window it is in.
// Cells outside plane A's room are black (a room one screen wide keeps its walls). Houses and
// shops are drawn inside the room the game shows round them, so they need nothing more. A text
// box drawn on plane A, the status screen and the title fail the guard and keep the console's
// picture. The addresses are the US/Europe build's; the Japanese build has the same code and tables
// elsewhere and both records $2E higher (builds.ts). Sprites stay the ones the game builds. The console's own picture stays the middle.

import { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { isDark } from "../shared/fog.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource } from "../../wideview/render.ts";
import { WESTERN, buildOf, movedBy } from "./builds.ts";
import type { Build } from "./builds.ts";

const SCREEN_HEIGHT = 224;
/** Grow on a fade or after half a second of matching play, even on short rope climbs. */
const GROW_AFTER = 30;
/** Plane A's layer record. */
export const LAYER = 0x9754;
/** Plane B's (the far layer's) record, the same format. */
export const FAR_LAYER = 0x97d4;
/** The camera's pixel space starts here. */
const CAMERA_ORIGIN = 0x1000;
/** Unpacked chunk words. */
const CHUNK_BASE = 0x5000;
/** The routine that builds a frame's sprite list in work RAM ($FF2800), in the US/Europe build. */
export const BUILD_AT = WESTERN.sprites;
/** The list the game builds and the number of sprites in it so far (wbmw-decomp port/sprites.c). */
export const SPRITE_LIST = 0x2800;
export const SPRITE_COUNT = 0x8b30;
/** The top of the list's window, raised to the status bar's bottom once the masking pair is added. */
const WINDOW_TOP = 0x8b28;
/** A pair of masking sprites the game adds after the second bucket (0: none). */
const MASK_PAIR = 0x8ae4;
/**
 * The window the builder keeps pieces inside, as immediates in the ROM: right, top, bottom
 * (`move.w #imm` at $5418, $541E, $5424), the left (`cmpi.w #$80,d0` at $5530) and how many
 * pieces (`move.b #$40` at $5430), as far from the routine in the other build. The second machine's
 * copy gets limits no piece can pass.
 */
const WINDOW_EDITS: readonly (readonly [at: number, was: number[], put: number[]])[] = [
  [0x541a, [0x01, 0x80], [0xff, 0xff]],
  [0x5420, [0x00, 0x80], [0x00, 0x00]],
  [0x5426, [0x01, 0x60], [0xff, 0xff]],
  [0x5532, [0x00, 0x80], [0x00, 0x00]],
  [0x5433, [0x40], [0x7f]],
];
/** Pieces drawn in the margins at most. */
export const MAX_FAR = 96;

/** The status bar: the window over the top 64 lines, the full width (registers 17 = 0, 18 = 8 in play). */
export const HUD_LINES = 64;
/** Its two columns of boxes meet here: hearts and messages on the left, items and gold on the right (the frame cells at 152 and 160). */
export const HUD_SPLIT = 160;
/** A message strip under the bar (gold found, a chest opened): the window jumps from 8 rows of cells to this and back. */
export const MESSAGE_ROWS = 11;

function word(mem: Uint8Array, at: number): number {
  if (at < 0 || at + 1 >= mem.length) return 0;
  return (mem[at] << 8) | mem[at + 1];
}

function signed(n: number): number {
  return n & 0x8000 ? n - 0x10000 : n;
}

function ramWord(ram: Uint8Array, at: number): number {
  return signed(word(ram, at));
}

function long(ram: Uint8Array, at: number): number {
  return ((word(ram, at) << 16) | word(ram, at + 2)) >>> 0;
}

function readWord(rom: Uint8Array, ram: Uint8Array, addr: number): number {
  const a = addr >>> 0;
  if (a >= 0xff0000) return word(ram, a & 0xffff);
  return word(rom, a);
}

/**
 * A plane's horizontal scroll over the playfield (the lines from `fromLine` down): one value when
 * every line agrees; -1 when they do not.
 */
function planeScroll(machine: Genesis, plane: number, fromLine = 0): number {
  const v = machine.vdp;
  const mode = v.reg[11] & 3;
  const table = (v.reg[13] & 0x3f) << 10;
  const vram = v.vram;
  let scroll = -1;
  for (let line = mode === 0 ? 0 : fromLine; line < (mode === 0 ? 1 : SCREEN_HEIGHT); line++) {
    const at = table + (mode === 3 ? line : line & ~7) * 4 + plane * 2;
    const value = ((vram[at] << 8) | vram[at + 1]) & 0x3ff;
    if (scroll < 0) scroll = value;
    else if (value !== scroll) return -1;
  }
  return scroll;
}

/** Pixels of picture the window covers from the top. A bottom window leaves the top free. */
function hudTop(reg: Uint8Array): number {
  if (reg[18] & 0x80) return 0;
  return (reg[18] & 0x1f) << 3;
}

function planeCells(reg: Uint8Array): { w: number; h: number } {
  const size = [32, 64, 32, 128];
  return { w: size[reg[16] & 3], h: size[(reg[16] >> 4) & 3] };
}

function pictureCells(reg: Uint8Array): { w: number; h: number } {
  return { w: reg[12] & 1 ? 40 : 32, h: reg[1] & 8 ? 30 : 28 };
}

/** True when the window replaces this cell of the console's picture. */
function windowCovers(reg: Uint8Array, sx: number, sy: number): boolean {
  const y = sy * 8;
  const vPos = (reg[18] & 0x1f) << 3;
  if (reg[18] & 0x80 ? y >= vPos : y < vPos) return true;
  const x = sx * 8;
  const hPos = (reg[17] & 0x1f) << 4;
  return reg[17] & 0x80 ? x >= hPos : x < hPos;
}

/** `d` wrapped into [-size/2, size/2). */
function near(d: number, size: number): number {
  return ((((d + (size >> 1)) % size) + size) % size) - (size >> 1);
}

/** The layer kind (byte +1 of the record): 3, 4, 5 and 7 repeat sideways (wbmw-decomp WIDESCREEN.md, table $94CC). */
function repeats(ram: Uint8Array, record: number): boolean {
  const kind = ram[record + 1] & 7;
  return kind === 3 || kind === 4 || kind === 5 || kind === 7;
}

/** True when layer cell (cellX, cellY) of plane A lies outside the room. */
export function outsideRoom(ram: Uint8Array, cellX: number, cellY: number, moved = 0): boolean {
  if (cellX < 0 || cellY < 0) return true;
  return cellX >> 1 > word(ram, LAYER + moved + 0x44) || cellY >> 1 > word(ram, LAYER + moved + 0x46) >> 6;
}

/** The live block in a layer, including changes such as a door opening in the cave. `record`: LAYER or FAR_LAYER, as high as the RAM given has them. */
export function layerBlock(rom: Uint8Array, ram: Uint8Array, record: number, col: number, row: number): number {
  const maxCol = word(ram, record + 0x44);
  const maxRow = word(ram, record + 0x46) >> 6;
  const far = record >= FAR_LAYER;
  // At Purapril's west gate the camera starts 16 pixels into a one-screen wall.
  // The chip shows columns 30 and 31 again at 32 and 33, with no further repeat.
  if (far && maxCol === 15 && col === 16 && (ram[record + 1] & 7) === 1) {
    const area = 0x9668 + record - FAR_LAYER;
    if (ram[area] === 5 && ram[area + 1] === 1) col = 15;
  }
  if (far && repeats(ram, record)) {
    // Kind 3 is one screen (16 block columns) repeated; the others repeat whole chunks. The
    // largest-column word of a repeating far layer was 32 (one past two chunks), so it is
    // rounded down to whole chunks (measured in Alsedo: the 33-column reading differed).
    // Alsedo Cave's kind 5 repeats vertically at the chip's 32 cell rows.
    // The record says 16, one past the last block row, like the width above.
    // Using a 12-block chunk here shifts the details in the lower passage.
    if ((ram[record + 1] & 7) === 5 && maxRow === 16) row &= 15;
    const period = (ram[record + 1] & 7) === 3 ? 16 : Math.max(16, ((maxCol + 1) >> 4) << 4);
    col = ((col % period) + period) % period;
  }
  if (col < 0 || row < 0 || col > maxCol || row > maxRow) return 0;
  const band = ram[record] & 2 ? 0 : Math.floor(row / 12);
  const mapAt = ramWord(ram, record + 0x22);
  const place = mapAt < 0 ? ram[(mapAt + (col >> 4) + band * 8) & 0xffff] : (rom[mapAt + (col >> 4) + band * 8] ?? 0x80);
  if (place & 0x80) return 0;
  const base = signed(word(rom, (buildOf(rom) ?? WESTERN).chunkOffsets + (place & 0x7f) * 2));
  return word(ram, (CHUNK_BASE + base + (row % 12) * 32 + (col & 15) * 2) & 0xffff);
}

/** A cell's name-table word from its block, or zero for an empty or out-of-room cell. */
export function layerEntry(rom: Uint8Array, ram: Uint8Array, record: number, cellX: number, cellY: number): number {
  const block = layerBlock(rom, ram, record, cellX >> 1, cellY >> 1);
  if (block === 0) return 0;
  const table = long(ram, record + 0x10 + ((block >> 8) & 3) * 4) & 0xffffff;
  const sub = ((cellY & 1) << 1) | (cellX & 1);
  return readWord(rom, ram, table + (block & 0xff) * 8 + sub * 2);
}

/** Plane A's cell (cellX, cellY): see layerEntry. */
export function levelEntry(rom: Uint8Array, ram: Uint8Array, cellX: number, cellY: number): number {
  return layerEntry(rom, ram, LAYER + movedBy(rom), cellX, cellY);
}

/**
 * The layer pixel the chip shows at the console picture's top-left, for plane 0 (A) or 1 (B),
 * or null when the plane's playfield lines do not share one scroll. The camera words lead the
 * chip's scroll by a frame while the camera moves (the scroll written is the previous frame's),
 * so the scroll decides the pixel and the camera only which plane-sized window it lies in.
 */
export function viewOrigin(machine: Genesis, plane: number): { x: number; y: number; scroll: number; vs: number } | null {
  const reg = machine.vdp.reg;
  const top = hudTop(reg);
  const scroll = planeScroll(machine, plane, top);
  if (scroll < 0) return null;
  const vs = machine.vdp.vsram[plane] & 0x3ff;
  const size = planeCells(reg);
  const record = (plane ? FAR_LAYER : LAYER) + movedBy(machine.rom);
  const camX = ramWord(machine.ram, record + 4) - CAMERA_ORIGIN;
  const camY = ramWord(machine.ram, record + 6) - CAMERA_ORIGIN - top;
  return {
    x: camX + near(-scroll - camX, size.w * 8),
    y: camY + near(vs - camY, size.h * 8),
    scroll,
    vs,
  };
}

function planeEntry(machine: Genesis, plane: number, sx: number, sy: number, scroll: number, vs: number): number {
  const v = machine.vdp;
  const size = planeCells(v.reg);
  const col = ((sx * 8 - scroll) & (size.w * 8 - 1)) >> 3;
  const row = ((sy * 8 + vs) & (size.h * 8 - 1)) >> 3;
  const base = plane ? (v.reg[4] & 7) << 13 : (v.reg[2] & 0x38) << 10;
  return word(v.vram, base + (row * size.w + col) * 2);
}

/**
 * How many cells of a plane's playfield differ from its layer. Rows and columns the window
 * covers are skipped: the status bar is drawn there, not from the layer. When the plane's lines
 * do not share one scroll, every playfield cell is counted as a difference.
 */
export function planeMismatches(machine: Genesis, plane: number): number {
  const picture = pictureCells(machine.vdp.reg);
  const at = viewOrigin(machine, plane);
  if (!at) return picture.w * picture.h;
  const record = (plane ? FAR_LAYER : LAYER) + movedBy(machine.rom);
  let bad = 0;
  let seen = 0;
  for (let sy = 0; sy < picture.h; sy++) {
    for (let sx = 0; sx < picture.w; sx++) {
      if (windowCovers(machine.vdp.reg, sx, sy)) continue;
      seen++;
      const built = layerEntry(machine.rom, machine.ram, record, (at.x + sx * 8) >> 3, (at.y + sy * 8) >> 3);
      if (built !== planeEntry(machine, plane, sx, sy, at.scroll, at.vs)) bad++;
    }
  }
  return seen === 0 ? picture.w * picture.h : bad;
}

/** Plane A's mismatches: see planeMismatches. */
export function playfieldMismatches(machine: Genesis): number {
  return planeMismatches(machine, 0);
}

/** The ROM with the sprite builder's window opened wide, or null when it is neither build. */
export function buildAllRom(rom: Uint8Array): Uint8Array | null {
  const build = buildOf(rom);
  if (!build) return null;
  // The main loop's call: bsr.w to the routine.
  if (word(rom, build.spritesDone - 4) !== 0x6100 || build.spritesDone - 2 + word(rom, build.spritesDone - 2) !== build.sprites)
    return null;
  const by = build.sprites - BUILD_AT;
  if (!WINDOW_EDITS.every(([at, was]) => was.every((v, i) => rom[at + by + i] === v))) return null;
  const copy = rom.slice();
  for (const [at, , put] of WINDOW_EDITS) copy.set(put, at + by);
  return copy;
}

/** True for one of the masking pair's two sprites (wbmw-decomp port/sprites.c, $545C): attribute 0, one cell by four, at x 16 then x 0. */
export function maskPiece(list: Uint8Array, at: number): boolean {
  const x = word(list, at + 6);
  return word(list, at + 4) === 0 && (list[at + 2] & 15) === 3 && (x === 16 || x === 0);
}

/**
 * The pieces the game left out: the second machine's list (`all`, built with the window opened
 * and no masking pair) walked beside the game's own (`own`); whatever `all` holds between the
 * game's entries is a piece the game dropped (outside the picture, or behind the status bar).
 * Four numbers each into `out` (x and y from the picture's top-left, size, attribute). Returns
 * how many, or -1 when the two lists do not agree (then none is drawn).
 */
export function farPieces(all: Uint8Array, own: Uint8Array, out: Int16Array, moved = 0): number {
  const total = all[SPRITE_COUNT + moved];
  const mine = own[SPRITE_COUNT + moved];
  const top = word(own, WINDOW_TOP + moved);
  let next = 0;
  let count = 0;
  const skipMasks = () => {
    while (next < mine && maskPiece(own, SPRITE_LIST + next * 8)) next++;
  };
  for (let n = 0; n < total; n++) {
    skipMasks();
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
    const y = word(all, at);
    const x = word(all, at + 6);
    const w = (((all[at + 2] >> 2) & 3) + 1) * 8;
    const h = ((all[at + 2] & 3) + 1) * 8;
    // A piece the game would have kept is a disagreement.
    if (x < 0x180 && x + w > 0x80 && y < 0x160 && y + h > top) return -1;
    if (count * 4 >= out.length) continue;
    out[count * 4] = signed(x) - 128;
    out[count * 4 + 1] = signed(y) - 128;
    out[count * 4 + 2] = all[at + 2] & 0x0f;
    out[count * 4 + 3] = signed(word(all, at + 4));
    count++;
  }
  skipMasks();
  return next === mine || total >= 0x7f ? count : -1;
}

/** The layer is loaded and it is what the playfield shows. False on the title and in a menu. */
export function inPlay(machine: Genesis): boolean {
  const reg = machine.vdp.reg;
  if ((reg[12] & 6) !== 0) return false;
  if ((reg[11] & 4) !== 0) return false;
  if (word(machine.ram, LAYER + movedBy(machine.rom) + 0x22) === 0) return false;
  return playfieldMismatches(machine) === 0;
}

export class MonsterWorldWideView implements WideViewRules, MapSource {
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
  topPanelInMiddle = false;
  topPanelBelow = 0;
  /** The window's height in rows of cells before this frame, and whether it grew as the pause screen does. */
  private windowRows = 0;
  private paused = false;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  extraCount = 0;
  readonly extraEntry = new Int16Array(MAX_FAR * 4);
  /** The second machine the sprite builder is run on (null: neither build). */
  scratch: Genesis | null = null;
  /** Whether the game finished a list in the frame just run, and the second machine built its own from the same start (read by the tests). */
  built = false;
  private scratchBuilt = false;
  private on = false;
  private waited = 0;
  /** The far layer agrees with plane B this frame, so it is drawn in the margins. */
  private far = false;
  private readonly machine: Genesis;
  private readonly build: Build;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.build = buildOf(machine.rom) ?? WESTERN;
    const all = buildAllRom(machine.rom);
    if (!all) return;
    this.scratch = new Genesis(all);
    machine.onExec(this.build.sprites, (m) => this.buildAll(m));
    machine.onExec(this.build.spritesDone, () => {
      this.built = this.scratchBuilt;
      this.scratchBuilt = false;
    });
  }

  /**
   * The game's sprite builder once more, on the second machine, from the work RAM as it is now
   * (the game's own build is about to begin), with no masking pair. Never touches the live game.
   */
  private buildAll(live: Genesis): void {
    const scratch = this.scratch;
    if (!scratch || !this.on) return;
    scratch.ram.set(live.ram);
    scratch.ram[MASK_PAIR + this.build.moved] = 0;
    scratch.ram[MASK_PAIR + this.build.moved + 1] = 0;
    const cpu = scratch.cpu;
    // A return address of 0 on a stack of the copy's own, below the game's.
    const sp = (((live.cpu.r[15] & 0xffff) - 0x104) & 0xfffe) | 0xff0000;
    scratch.ram.fill(0, sp & 0xffff, (sp & 0xffff) + 4);
    cpu.r[15] = sp | 0xff000000;
    cpu.setSR(0x2700);
    cpu.pc = this.build.sprites;
    for (let steps = 0; cpu.pc !== 0 && steps < 200000 && !cpu.halted; steps++) cpu.step();
    this.scratchBuilt = cpu.pc === 0;
  }

  /** Black past the room's walls: a room one screen wide keeps its walls. */
  cover(cellX: number, cellY: number): number {
    return outsideRoom(this.machine.ram, cellX, cellY, this.build.moved) ? 1 : 0;
  }

  ready(): boolean {
    this.hideMasks();
    return this.on;
  }

  /**
   * With the status bar in the corners, the masking pair that hides sprites behind it would cut
   * them out of the picture's top instead: found in the chip's sprite table as the frame's first
   * line is drawn (the list reaches it between frames), and given a place far off for the map's
   * spans (MapSource.spriteSet 1). The console's own lines keep it, so the bar taken to the
   * corners stays clean.
   */
  private hideMasks(): void {
    this.spriteSet.fill(0);
    if (!this.on || this.topPanel === 0 || this.topPanelInMiddle) return;
    const vdp = this.machine.vdp;
    const table = (vdp.reg[5] & 0x7f) << 9;
    let index = 0;
    for (let n = 0; n < 64; n++) {
      const at = table + index * 8;
      if (maskPiece(vdp.vram, at)) {
        this.spriteSet[index] = 1;
        this.spriteEntry.set([0, -4096, 3, 0], index * 4);
      }
      index = vdp.vram[at + 3] & 0x7f;
      if (index === 0 || index >= 64) break;
    }
  }

  /** Layer 0 is the room. Layer 1 is the far layer, while it agrees with plane B. */
  tile(layer: number, cellX: number, cellY: number): number {
    if (layer !== 0 && !this.far) return 0;
    return layerEntry(this.machine.rom, this.machine.ram, (layer === 0 ? LAYER : FAR_LAYER) + this.build.moved, cellX, cellY);
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const reg = this.machine.vdp.reg;
    const pictureW = reg[12] & 1 ? 320 : 256;
    const pictureH = reg[1] & 8 ? 240 : SCREEN_HEIGHT;
    const want = !this.forceConsole && (this.viewWidth > pictureW || this.viewHeight > pictureH);
    // During a room change the game disables display and rebuilds the planes
    // separately. Even a matching plane A here can be cleared on the next frame.
    const display = (reg[1] & 0x40) !== 0;
    const good = want && display && inPlay(this.machine);
    if (!good) {
      this.on = false;
      // Remember a blank fade so the new room can widen on its first visible frame.
      this.waited = want && !display && isDark(this.machine) ? GROW_AFTER : 0;
    } else if (!this.on && (isDark(this.machine) || ++this.waited > GROW_AFTER)) {
      this.on = true;
      this.waited = 0;
    }
    this.scene = this.on ? "level" : "console";
    // A list built in the frame just run reaches the chip at the next vertical blank: drawn with this frame.
    if (this.built) this.extraCount = Math.max(0, farPieces(this.scratch!.ram, this.machine.ram, this.extraEntry, this.build.moved));
    this.built = false;
    if (!this.on) this.extraCount = 0;
    renderer.map = this;
    renderer.around = this.on ? "map" : "none";
    if (!this.on) {
      // Forget a pause seen before the wide view went off, so a strip is not taken for one when it comes back.
      this.paused = false;
      this.windowRows = 0;
      return renderer.setView(0, 0, 0, 0);
    }
    this.place();
    // The status bar to the top corners. Paused, the window grows under it and the menu joins the
    // bar's boxes: Start slides it one row of cells a frame (8 to 16), or at a boss jumps to 10 for a
    // PAUSE strip. Then the whole window stays in the middle, as the console lays it out (so does the
    // bar with "Status bars: In the middle"), moved down only by what a big zoom cuts off the top. A
    // message strip jumps from 8 to 11 rows and back: the bar stays in the corners and the strip's
    // lines in the middle.
    const rows = reg[17] === 0 && reg[18] >= 8 && reg[18] < 0x80 ? reg[18] & 0x1f : 0;
    if (rows <= HUD_LINES >> 3) this.paused = false;
    else if (rows !== MESSAGE_ROWS || rows === this.windowRows + 1) this.paused = true;
    this.windowRows = rows;
    this.topPanelInMiddle = !this.panelsAtEdges || this.paused;
    this.topPanel = this.topPanelInMiddle ? rows << 3 : rows >= HUD_LINES >> 3 ? HUD_LINES : 0;
    this.topPanelBelow = this.topPanelInMiddle || rows < HUD_LINES >> 3 ? 0 : (rows << 3) - HUD_LINES;
    const w = Math.max(0, this.viewWidth - pictureW);
    const h = Math.max(0, this.viewHeight - pictureH);
    return renderer.setView(w >> 1, w - (w >> 1), h >> 1, h - (h >> 1));
  }

  /** Each layer's pixel at the console picture's top-left, and the scroll the chip has with it. */
  private place(): void {
    for (let layer = 0; layer < 2; layer++) {
      const at = viewOrigin(this.machine, layer) ?? viewOrigin(this.machine, 0);
      if (!at) continue;
      this.originX[layer] = at.x;
      this.originY[layer] = at.y;
      this.scrollX[layer] = at.scroll;
      this.scrollY[layer] = at.vs;
    }
    this.far = viewOrigin(this.machine, 1) !== null && planeMismatches(this.machine, 1) === 0;
  }
}

export function wideView(machine: Genesis): MonsterWorldWideView {
  return new MonsterWorldWideView(machine);
}
