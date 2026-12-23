// Castle of Illusion Starring Mickey Mouse's wide view: in scrolling stages, both planes drawn
// past the console's picture from the level's unpacked map in work RAM, through the renderer's
// "map" source. The console's size everywhere else (title, menus, cutscenes, the castle hall,
// locked one-screen boss rooms, and the flip transition). Pure. Never writes the game's memory.
//
// Each plane has a 64-byte record in work RAM (identical on US/Europe and Japan builds), plane A's
// at $FFFA80 and plane B's at $FFFAC0 (read by the column and row streamer at $F872-$FA98 in the
// US/Europe ROM):
//   +$00 camera y (signed word), +$04 camera x (signed word);
//   +$08 map pointer in work RAM (one byte per 16x16 metatile);
//   +$0E map row stride in 16x16 metatiles (word);
//   +$10 metatile table pointer in work RAM (8 bytes per metatile: TL, TR, BL, BR name entries);
//   +$20 min y, +$22 min x, +$24 max y, +$26 max x (signed words, camera limits).
// When byte $FF9801 is non-zero, Toyland streams plane A upside-down.
// When maxX <= minX (locked one-screen rooms such as bosses), the console's size
// is kept. The bottom status bar is the window plane from line 192 down (VDP reg 18 = $98).
//
// On a 50 Hz console the game asks the chip for its taller picture (reg 1 bit 3, $81xx at $0384 on
// US/Europe): 240 lines, with 16 empty lines of the same window under the bar.
//
// Ten rooms scroll the backdrop line by line, and there the game sets the scroll of the 192 lines
// above the status bar only ($F80A, $F818). Nothing under them has a true place, so the extra
// height all goes above the picture and the lines beside and under the status bar are black.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { pieces } from "./objects.ts";
import { Waiting } from "./waiting.ts";
import { isDark } from "../shared/fog.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The picture grows at a dark frame, or after this many frames in play in a row. */
const GROW_AFTER = 45;
/** Cells of plane A on the picture (above the status bar) that may differ from the map. */
export const MISMATCH_LIMIT = 24;
/** Lines above the status bar (the window plane from line 192). */
export const FIELD_LINES = 192;
/** The planes' records: A ($FFFA80), then B ($FFFAC0). */
export const LAYER = [0xfa80, 0xfac0] as const;
/** Rooms whose map ends, under the lowest line the console shows, in rows that are not scenery: Toyland's march, Storm's canal and the last clock room. */
const FILLER_ROOMS = [7, 11, 26];
/** Far enough from every map for the renderer to see nothing but the cover. */
const NOWHERE = -0x10000;
/** Room for pieces cut at the milk, in tiles of the bank they are drawn from. */
const CUT_TILES = 1024;
/** Non-zero while plane A is streamed vertically flipped. */
export const UPSIDE_DOWN = 0x9801;
/** Sprites placed left of this x (the chip's 9-bit position) are off-screen masks, never drawn in margins. */
export const HIDDEN_LEFT_OF = 0x60;

function word(mem: Uint8Array, at: number): number {
  return (mem[at & 0xffff] << 8) | mem[(at + 1) & 0xffff];
}

function sword(mem: Uint8Array, at: number): number {
  const v = word(mem, at);
  return v >= 0x8000 ? v - 0x10000 : v;
}

function long(mem: Uint8Array, at: number): number {
  return ((word(mem, at) << 16) | word(mem, at + 2)) >>> 0;
}

/** A plane's camera bounds from its record: [minX, maxX, minY, maxY]. */
export function bounds(ram: Uint8Array, layer: number): [number, number, number, number] {
  const rec = LAYER[layer];
  return [sword(ram, rec + 0x22), sword(ram, rec + 0x26), sword(ram, rec + 0x20), sword(ram, rec + 0x24)];
}

/** True when a layer's record holds valid work-RAM pointers and stride. */
export function recordSane(ram: Uint8Array, layer: number): boolean {
  const rec = LAYER[layer];
  const mapPtr = long(ram, rec + 0x08);
  const metaPtr = long(ram, rec + 0x10);
  if ((mapPtr & 0xff0000) !== 0xff0000 || (metaPtr & 0xff0000) !== 0xff0000) return false;
  const stride = word(ram, rec + 0x0e);
  if (stride === 0 || stride > 512) return false;
  const [minX, maxX, minY, maxY] = bounds(ram, layer);
  if (minX < 0 || minY < 0 || maxX < minX || maxY < minY || maxY >= 0x4000) return false;
  if (layer === 0 && (maxX <= minX || maxX + SCREEN_WIDTH > stride * 16 + 16)) return false;
  return true;
}

/**
 * The name-table entry of world cell (cellX, cellY) of a plane's area, or 0 outside it. Plane B
 * (layer 1) repeats sideways across its stride as a looping backdrop.
 */
export function cellEntry(ram: Uint8Array, layer: number, cellX: number, cellY: number): number {
  const rec = LAYER[layer];
  // With the streamer off (US/Europe $F7B4), the backdrop fills one 64 by 64 cell plane.
  const repeats = layer === 1 && ram[0x9800] & 1;
  const stride = repeats ? 32 : word(ram, rec + 0x0e);
  if (stride === 0) return 0;
  let mx = cellX >> 1;
  // Toyland flips the playfield above the window and toggles vertical flip on each tile.
  const inverted = layer === 0 && ram[UPSIDE_DOWN] !== 0;
  if (inverted) cellY = (FIELD_LINES >> 3) - 1 - cellY;
  const my = repeats ? (cellY >> 1) & 31 : cellY >> 1;
  if (layer === 1) {
    mx = ((mx % stride) + stride) % stride;
    if (my < 0) return 0;
  } else {
    const [minX, maxX, minY, maxY] = bounds(ram, 0);
    if (
      cellX < minX >> 3 ||
      cellX >= (maxX + SCREEN_WIDTH) >> 3 ||
      cellY < minY >> 3 ||
      cellY >= (maxY + SCREEN_HEIGHT) >> 3 ||
      mx < 0 ||
      mx >= stride ||
      my < 0
    ) {
      return 0;
    }
  }
  const mapPtr = long(ram, rec + 0x08);
  const metaPtr = long(ram, rec + 0x10);
  const mt = ram[(mapPtr + my * stride + mx) & 0xffff];
  return word(ram, metaPtr + mt * 8 + ((cellY & 1) * 2 + (cellX & 1)) * 2) ^ (inverted ? 0x1000 : 0);
}

/** In a scrolling stage with the gameplay HUD and a valid foreground map record. */
export function inPlay(machine: Genesis): boolean {
  const ram = machine.ram;
  if (word(ram, 0xf300) === 0x10) return false; // screen folding
  if (ram[UPSIDE_DOWN] !== 0 && (word(ram, 0xff42) !== 7 || word(ram, 0xf300) !== 14)) return false;
  const reg = machine.vdp.reg;
  if ((reg[12] & 0x81) !== 0x81 || (reg[16] & 0x33) !== 0x11 || (reg[11] & 4) !== 0) return false;
  if (reg[18] !== 0x98) return false;
  return recordSane(ram, 0);
}

/** Lines of the picture the chip is about to draw: it takes the choice of 224 or 240 at a frame's start. */
function nextLines({ vdp }: Genesis): number {
  return vdp.pal && (vdp.reg[1] & 8) !== 0 ? 240 : SCREEN_HEIGHT;
}

/** A plane's horizontal scroll for picture line `line`, as the chip will use it. */
function hScroll(machine: Genesis, layer: number, line: number): number {
  const v = machine.vdp;
  const mode = v.reg[11] & 3;
  const at = ((v.reg[13] & 0x3f) << 10) + (mode === 0 ? 0 : mode === 3 ? line : line & ~7) * 4 + layer * 2;
  return ((v.vram[at] << 8) | v.vram[at + 1]) & 0x3ff;
}

/** A plane's vertical scroll word from VSRAM. */
function vScroll(machine: Genesis, layer: number): number {
  return machine.vdp.vsram[layer] & 0x3ff;
}

/** The world pixel congruent to `plane` (mod `page`) nearest to `want`. */
function nearest(want: number, plane: number, page: number): number {
  let x = (want & ~(page - 1)) + (plane & (page - 1));
  if (x - want > page >> 1) x -= page;
  if (want - x > page >> 1) x += page;
  return x;
}

/**
 * Cells of plane A wholly on the console's picture above the status bar that differ from the map,
 * with the scroll now in video memory. Stops counting past `limit`; returns max int when blank.
 */
export function planeMismatches(machine: Genesis, layer: number, limit = 0x7fffffff): number {
  const ram = machine.ram;
  const vdp = machine.vdp;
  const vram = vdp.vram;
  const base = layer ? (vdp.reg[4] & 0x07) << 13 : (vdp.reg[2] & 0x38) << 10;
  const rec = LAYER[layer];
  const camY = nearest(sword(ram, rec + 0x00), vScroll(machine, layer), 512);
  let bad = 0;
  let drawn = 0;
  for (let cy = (camY + 7) >> 3; cy < (camY + FIELD_LINES) >> 3; cy++) {
    const line = cy * 8 - camY;
    const h = hScroll(machine, layer, line);
    if (hScroll(machine, layer, line + 7) !== h) continue;
    const camX = nearest(sword(ram, rec + 0x04), -h, 512);
    for (let cx = (camX + 7) >> 3; cx < (camX + SCREEN_WIDTH) >> 3; cx++) {
      const at = base + ((cy & 63) * 64 + (cx & 63)) * 2;
      const entry = (vram[at] << 8) | vram[at + 1];
      if (entry !== 0) drawn++;
      if (entry !== cellEntry(ram, layer, cx, cy) && ++bad > limit) return bad;
    }
  }
  return drawn === 0 ? 0x7fffffff : bad;
}

/** True when this frame may be wide: in a scrolling stage, and plane A matches the map. */
export function mapShown(machine: Genesis): boolean {
  return inPlay(machine) && planeMismatches(machine, 0, MISMATCH_LIMIT) <= MISMATCH_LIMIT;
}

export class CastleOfIllusionWideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = false;
  readonly movesPanels = true;
  readonly topPanelSplit = 20 * 8;
  get bottomPanel(): number | undefined {
    const { reg, pictureLines } = this.machine.vdp;
    return this.panelsAtEdges && reg[18] === 0x98 ? pictureLines - FIELD_LINES : undefined;
  }
  forceConsole = false;
  scene = "console";
  private readonly worldX = new Int32Array(2);
  private readonly nowhereX = new Int32Array(2).fill(NOWHERE);
  /** The renderer asks again for every line of a room that scrolls line by line. */
  get originX(): Int32Array {
    const { reg, line, pictureLines } = this.machine.vdp;
    return (reg[11] & 3) !== 0 && line >= FIELD_LINES && line < pictureLines ? this.nowhereX : this.worldX;
  }
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 0;
  /** Colour 1: black, past the level's ends. */
  readonly coverRgb = new Uint8Array([0, 0, 0, 0, 0, 0]);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  readonly extraEntry = new Int16Array(240 * 4);
  extraCount = 0;
  /** Tiles of the pieces cut at the milk, while there are any. */
  mapTiles: Uint8Array | undefined;
  private readonly cutTiles = new Uint8Array(0x10000);
  private cutUsed = 0;
  private readonly waiting: Waiting;
  private readonly reach = { left: 0, right: 0, top: 0, bottom: 0 };
  private on = false;
  private waited = 0;
  private minCol = 0;
  private maxCol = 0;
  private minRow = 0;
  private maxRow = 0;
  private planeBFromMap = false;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.waiting = new Waiting(machine);
  }

  cover(cellX: number, cellY: number): number {
    return cellX < this.minCol || cellY < this.minRow || cellX >= this.maxCol || cellY >= this.maxRow ? 1 : 0;
  }

  ready(_renderer: WideRenderer): boolean {
    return this.on && !isDark(this.machine) && mapShown(this.machine);
  }

  tile(layer: number, cellX: number, cellY: number): number {
    if (layer === 1 && !this.planeBFromMap) {
      const vdp = this.machine.vdp;
      const base = (vdp.reg[4] & 0x07) << 13;
      const at = base + ((cellY & 63) * 64 + (cellX & 63)) * 2;
      return (vdp.vram[at] << 8) | vdp.vram[at + 1];
    }
    return cellEntry(this.machine.ram, layer, cellX, cellY);
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const lines = nextLines(this.machine);
    const want = !this.forceConsole && (this.viewWidth > SCREEN_WIDTH || this.viewHeight > lines);
    const good = want && mapShown(this.machine);
    if (!good) {
      this.on = false;
      // Resume on the first verified picture after Toyland folds the screen.
      this.waited = want && word(this.machine.ram, 0xf300) === 0x10 ? GROW_AFTER : 0;
    } else if (!this.on && (isDark(this.machine) || ++this.waited > GROW_AFTER)) {
      this.on = true;
      this.waited = 0;
    }
    this.scene = this.on ? "level" : "console";
    renderer.map = this;
    renderer.around = this.on ? "map" : "none";
    const w = Math.max(0, this.viewWidth - SCREEN_WIDTH);
    const h = Math.max(0, this.viewHeight - lines);
    const top = (this.machine.vdp.reg[11] & 3) !== 0 ? h : h >> 1;
    const see = this.reach;
    see.left = -(w >> 1);
    see.right = SCREEN_WIDTH + w - (w >> 1);
    see.top = -top;
    see.bottom = lines + h - top;
    // The list of things to come is followed while the picture is the console's too.
    const ram = this.machine.ram;
    const fresh = ram[0xf400] !== 0;
    if (!this.on) {
      this.waiting.add(null, this.extraEntry, 0);
      return renderer.setView(0, 0, 0, 0);
    }
    this.place();
    // While the game is still busy with a picture the chip keeps the last one, sprites and all.
    if (fresh) {
      this.cutUsed = 0;
      this.mapTiles = undefined;
      const loaded = pieces(this.machine.rom, ram, this.extraEntry, true, see, this.cut);
      this.extraCount = this.waiting.add(see, this.extraEntry, loaded);
    } else this.waiting.wait();
    return renderer.setView(w >> 1, w - (w >> 1), top, h - top);
  }

  /** The first `lines` lines of a piece, copied to the view's own tiles with nothing under them. */
  private readonly cut = (attribute: number, size: number, lines: number): readonly [number, number] => {
    const cells = ((size >> 2) + 1) * ((size & 3) + 1);
    const high = (size & 3) + 1;
    if (this.cutUsed + cells > CUT_TILES) return [attribute, size];
    const { vram } = this.machine.vdp;
    const first = this.cutUsed;
    this.cutUsed += cells;
    this.mapTiles = this.cutTiles;
    for (let t = 0; t < cells; t++)
      for (let row = 0; row < 8; row++) {
        const down = (t % high) * 8 + row;
        const line = attribute & 0x1000 ? high * 8 - 1 - down : down;
        const to = (first + t) * 32 + row * 4;
        const from = (((attribute & 0x7ff) + t) & 0x7ff) * 32 + row * 4;
        for (let b = 0; b < 4; b++) this.cutTiles[to + b] = line < lines ? vram[from + b] : 0;
      }
    return [(attribute & 0xf800) | first, size | 0x100];
  };

  private place(): void {
    const ram = this.machine.ram;
    const vdp = this.machine.vdp;
    const table = (vdp.reg[5] & 0x7e) << 9;
    for (let n = 0; n < 80; n++) {
      const x = ((vdp.vram[(table + n * 8 + 6) & 0xffff] << 8) | vdp.vram[(table + n * 8 + 7) & 0xffff]) & 0x1ff;
      this.spriteSet[n] = x < HIDDEN_LEFT_OF ? 1 : 0;
      this.spriteEntry[n * 4 + 1] = 0x4000;
    }
    const [minX, maxX, minY, maxY] = bounds(ram, 0);
    this.minCol = minX >> 3;
    this.maxCol = (maxX + SCREEN_WIDTH) >> 3;
    this.minRow = minY >> 3;
    this.maxRow = (maxY + (FILLER_ROOMS.includes(word(ram, 0xff42)) ? FIELD_LINES : SCREEN_HEIGHT)) >> 3;
    this.planeBFromMap = recordSane(ram, 1);
    for (let layer = 0; layer < 2; layer++) {
      const rec = LAYER[layer];
      const h = hScroll(this.machine, layer, 0);
      const v = vScroll(this.machine, layer);
      const sx = nearest(sword(ram, rec + 0x04), -h, 512);
      const sy = nearest(sword(ram, rec + 0x00), v, 512);
      this.worldX[layer] = sx;
      this.originY[layer] = sy;
      this.scrollX[layer] = h;
      this.scrollY[layer] = v;
    }
    // In a room that scrolls line by line all the extra height is above, where the slower backdrop can end first: the picture ends with it.
    if (this.planeBFromMap && (vdp.reg[11] & 3) !== 0)
      this.minRow = Math.max(this.minRow, Math.ceil((this.originY[0] - this.originY[1]) / 8));
  }
}

export function wideView(machine: Genesis): CastleOfIllusionWideView {
  return new CastleOfIllusionWideView(machine);
}
