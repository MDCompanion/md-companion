// Dune's wide view: in play, the battlefield drawn past the console's picture from the grid in
// work RAM, through the renderer's "map" source. Off everywhere else (title, menus, briefings,
// between missions). Pure. Never writes the game's memory.
//
// Measured on the US cartridge (Atreides mission 1):
//   In play the chip is in H40 with planes of 64 by 32 cells, one scroll value for the whole
//   screen, no window plane. The side panel, the radar box, the cursor and every unit are sprites.
//   Plane B is the ground (and what is built) and plane A the shroud, both drawn square by square
//   from the grid (panels.ts: 64 by 64 squares of 4 bytes at $FF7D9C, 32 pixels a square).
//   Each square is 4 by 4 cells. One table in the ROM, at $4ADF0, holds 16 name-table words (4 rows
//   of 4) for each picture number: plane B shows the picture in the square's low 9 bits, plane A
//   the one in its high 7 bits (0: nothing; $7B: the black of ground never uncovered; others: the
//   shroud's soft edge, and a few overlays). The routine that fills plane B from the grid loads
//   that table with `lea $4ADF0,a3` then `lea $FF7D9C,a4` (ROM $5B5C); those bytes are checked
//   before anything is drawn.
//   A plane cell shows world pixel (plane pixel + 512 k, + 256 k down): the screen's top-left is
//   minus the horizontal scroll, mod 512, and the vertical scroll, mod 256, nearest the camera
//   ($FFE3BE, $FFE3C0).
// So the margins are the game's own pictures for the same squares, with the shroud as the game
// draws it: what the player has not uncovered stays black. Units are sprites, and the game places
// only those near the screen. The same records the map uses (sprites.ts) are drawn in the margins
// through the renderer's extra list, from the tiles already in video memory. A picture the game
// copies into one shared place ($9598: 27 of the table's entries, 6 frames; the saboteur's, the
// Death Hand's and the frigate's unit records name one at +$46) holds there only for the last unit
// that chose it, so the margins take those tiles
// from the ROM into their own bank, as the unit last chose them: the instruction at $95C2 runs only
// for such a copy, with the object in a2 and the tiles' ROM address in d1. A unit whose copy has not
// been seen since the game was loaded is left out until it chooses again. A square's seen bit ($08 in
// its third byte) and its shroud picture
// agree at mission 1's start: uncovered squares have an edge or none, the others picture $7B. There
// is no "show unexplored" choice: the console's own picture would still be black there. The
// console's own picture stays the middle.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { movePiece } from "../shared/statussprites.ts";
import { isDark } from "../shared/fog.ts";
import { copiedSources, copiedTileCount, placeUnits } from "./sprites.ts";
import { CAMERA_X, CAMERA_Y, GRID, GRID_SIDE, SQUARE_PIXELS } from "./panels.ts";
import { u16 as word } from "../shared/bytes.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The picture grows at a dark frame, or after this many frames of play in a row. */
const GROW_AFTER = 60;
/**
 * Cells of the console's picture that may differ from the grid: a strip being drawn while the view
 * scrolls (8), and one square (4 by 4 cells) of shroud the game redraws a frame or so after the
 * grid uncovers it, as round a building just put down (16 measured). A building's menu is not the
 * layout of play at all (playLayout), so this limit does not let it through.
 */
export const GRACE = 24;

/** ROM: 32 bytes a picture number, 16 name-table words, 4 rows of 4. */
export const PICTURES = 0x4adf0;
/** ROM: `lea $4ADF0,a3; lea $FF7D9C,a4` in the routine that draws the grid into plane B. */
export const PICTURES_USE = 0x5b5c;
const PICTURES_USE_BYTES = [0x47, 0xf9, 0x00, 0x04, 0xad, 0xf0, 0x49, 0xf9, 0x00, 0xff, 0x7d, 0x9c];
/** The shroud's picture for ground never uncovered (solid black, in front). */
export const SHROUD_BLACK = 0x7b;
const COVER_OUTSIDE = 1;
/** ROM: in $9598, `move.l (a3),d1; bge.s; movea.l d1,a0; movea.l d0,a1`: $95C2 runs only for a copied picture. */
export const COPY_CHOSEN = 0x95c2;
const COPY_BYTES = [0x22, 0x13, 0x6c, 0x1e, 0x20, 0x41, 0x22, 0x40];

/** True when the ROM uses the picture table where this module reads it. */
export function picturesKnown(rom: Uint8Array): boolean {
  return PICTURES_USE_BYTES.every((b, i) => rom[PICTURES_USE + i] === b);
}

/** The grid's first word of square (sx, sy), or 0 outside the grid. */
export function squareWord(ram: Uint8Array, sx: number, sy: number): number {
  if (sx < 0 || sy < 0 || sx >= GRID_SIDE || sy >= GRID_SIDE) return 0;
  return word(ram, GRID + (sy * GRID_SIDE + sx) * 4);
}

/**
 * The name-table word of world cell (cellX, cellY), as the game draws it: layer 0 is plane A (the
 * shroud), layer 1 is plane B (the ground and what is built). 0 where the picture number is 0.
 */
export function cellEntry(rom: Uint8Array, ram: Uint8Array, layer: number, cellX: number, cellY: number): number {
  const w = squareWord(ram, cellX >> 2, cellY >> 2);
  const picture = layer === 0 ? w >> 9 : w & 0x1ff;
  if (picture === 0) return 0;
  return word(rom, PICTURES + picture * 32 + (((cellY & 3) << 2) | (cellX & 3)) * 2);
}

/** The scroll both planes share: horizontal (the chip's word) and vertical, or null when they differ or vary by line. */
export function sharedScroll(machine: Genesis): { h: number; v: number } | null {
  const vdp = machine.vdp;
  if ((vdp.reg[11] & 7) !== 0) return null;
  const table = (vdp.reg[13] & 0x3f) << 10;
  const a = word(vdp.vram, table) & 0x3ff;
  const b = word(vdp.vram, table + 2) & 0x3ff;
  const va = vdp.vsram[0] & 0x3ff;
  const vb = vdp.vsram[1] & 0x3ff;
  if (a !== b || va !== vb) return null;
  return { h: a, v: va };
}

/** World pixel at the console picture's top-left: the scroll's place in the plane, nearest the camera. */
export function screenOrigin(h: number, v: number, camX: number, camY: number): { x: number; y: number } {
  let x = -h & 511;
  x += Math.round((camX - x) / 512) * 512;
  let y = v & 255;
  y += Math.round((camY - y) / 256) * 256;
  return { x, y };
}

/**
 * How many cells wholly inside the console's picture (world pixel (x, y) at its top-left) hold
 * something other than the grid's pictures, counting both planes together (it stops past
 * `limit`). A cell the game has left empty in both planes counts as right where the grid has
 * the black shroud: the game does not always draw a square that is wholly black, and the
 * backdrop shows black there too. Reads the chip's memory and work RAM only.
 */
export function contradictions(machine: Genesis, x: number, y: number, limit = 0x7fffffff): number {
  const vdp = machine.vdp;
  const baseA = (vdp.reg[2] & 0x38) << 10;
  const baseB = (vdp.reg[4] & 7) << 13;
  const black = word(machine.rom, PICTURES + SHROUD_BLACK * 32);
  let bad = 0;
  for (let cy = (y + 7) >> 3; cy < (y + SCREEN_HEIGHT) >> 3; cy++) {
    const row = (cy & 31) * 64;
    for (let cx = (x + 7) >> 3; cx < (x + SCREEN_WIDTH) >> 3; cx++) {
      const at = (row + (cx & 63)) << 1;
      const a = word(vdp.vram, baseA + at);
      const b = word(vdp.vram, baseB + at);
      const ea = cellEntry(machine.rom, machine.ram, 0, cx, cy);
      if (a === ea && b === cellEntry(machine.rom, machine.ram, 1, cx, cy)) continue;
      if (a === 0 && b === 0 && ea === black) continue;
      if (++bad > limit) return bad;
    }
  }
  return bad;
}

/**
 * The screen is laid out as in play: H40, no interlace, planes 64 by 32, one scroll, no window,
 * the ground under the camera there. The display may be off: back from a menu the game fills
 * the planes with the display off and turns it on with its colours set, so the picture can grow
 * while it is still black.
 */
export function playLayout(machine: Genesis): boolean {
  const reg = machine.vdp.reg;
  if ((reg[12] & 1) === 0 || (reg[12] & 6) !== 0) return false;
  if ((reg[16] & 0x33) !== 0x01) return false;
  if ((reg[17] & 0x1f) !== 0 || (reg[18] & 0x1f) !== 0) return false;
  const camX = word(machine.ram, CAMERA_X);
  const camY = word(machine.ram, CAMERA_Y);
  if (camX > GRID_SIDE * SQUARE_PIXELS - SCREEN_WIDTH || camY > GRID_SIDE * SQUARE_PIXELS - SCREEN_HEIGHT) return false;
  // An empty plane would match an empty grid: the ground in the middle of the screen must be there.
  return (squareWord(machine.ram, (camX + 160) >> 5, (camY + 112) >> 5) & 0x1ff) !== 0;
}

/** Shifts from the console picture, used by both the display and tap handling. */
export interface SideOffsets {
  dx: number;
  credits: number;
  selection: number | null;
  radar: number;
}

export class DuneWideView implements WideViewRules, MapSource {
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
  primary = 1;
  readonly coverRgb = new Uint8Array(6);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  /** Cells of the console's picture that differed from the grid on the last check (for tests). */
  mismatches = 0;
  extraCount = 0;
  readonly extraEntry = new Int16Array(1024 * 4);
  /** The copied pictures' tiles, from the ROM, for the margins (entries with bit 8 of the size). */
  readonly mapTiles = new Uint8Array(0x10000);
  private on = false;
  private waited = 0;
  private wasDark = false;
  private readonly machine: Genesis;
  private readonly known: boolean;
  private readonly copied: Set<number>;
  /** By copied frame: its tiles' first place in `mapTiles` by their ROM address. */
  private readonly banks = new Map<number, Map<number, number>>();
  /** By sprite object: the ROM address of the copy it last chose. */
  private readonly chosen = new Map<number, number>();

  constructor(machine: Genesis) {
    this.machine = machine;
    const rom = machine.rom;
    this.known = picturesKnown(rom);
    const sources = copiedSources(rom);
    this.copied = new Set(sources.keys());
    if (!COPY_BYTES.every((b, i) => rom[COPY_CHOSEN - 4 + i] === b)) return;
    let used = 0;
    for (const [frame, tiles] of sources) {
      const count = copiedTileCount(rom, frame);
      const at = new Map<number, number>();
      for (const src of tiles) {
        if (src + count * 32 > rom.length || (used + count) * 32 > this.mapTiles.length) continue;
        this.mapTiles.set(rom.subarray(src, src + count * 32), used * 32);
        at.set(src, used);
        used += count;
      }
      this.banks.set(frame, at);
    }
    machine.onExec(COPY_CHOSEN, (m) => this.chosen.set(m.cpu.r[10] & 0xffff, m.cpu.r[1] & 0xffffff));
  }

  /** Where the copy this object last chose starts in `mapTiles`, or -1 when not known. */
  private banked = (object: number): number => {
    const frame = word(this.machine.ram, object + 10) | (this.machine.ram[object + 9] << 16);
    return this.banks.get(frame)?.get(this.chosen.get(object) ?? -1) ?? -1;
  };

  /** Outside the grid, or a square the mission does not use: black. */
  cover(cellX: number, cellY: number): number {
    return (squareWord(this.machine.ram, cellX >> 2, cellY >> 2) & 0x1ff) === 0 ? COVER_OUTSIDE : 0;
  }

  // The last frame drawn, including the step in at high zoom.
  private readonly offsets: SideOffsets = { dx: 0, credits: 0, selection: null, radar: 0 };
  side: SideOffsets | null = null;

  ready(r: WideRenderer): boolean {
    this.spriteSet.fill(0);
    this.side = null;
    if (!this.on || isDark(this.machine)) return false;
    if (this.panelsAtEdges) this.moveSide(r);
    return true;
  }

  private moveSide(r: WideRenderer): void {
    const { reg, vram } = this.machine.vdp;
    const table = (reg[5] & 0x7e) << 9;
    // The selection and the radar need 64 rows each. On a short
    // screen close the space above the selection first, keeping four
    // rows clear between blocks. The renderer adds the crop to sprites.
    const cut = Math.max(0, Math.ceil((r.outHeight - r.seenHeight) / 2));
    const shown = r.outHeight - 2 * cut;
    const gap = Math.round((16 * r.outHeight) / 224);
    const dx = r.right + 16 - Math.round((16 * r.outWidth) / 320);
    const credits = gap - 16 - r.top;
    const selection = Math.min(Math.round((48 * r.outHeight) / 224), shown - 128 - gap - 4) - 48 - r.top;
    const radar = r.bottom + 16 - gap;
    const side = this.offsets;
    side.dx = dx - Math.max(0, Math.ceil((r.outWidth - r.seenWidth) / 2));
    side.credits = credits + cut;
    side.selection = null;
    side.radar = radar - cut;
    for (let i = 0, n = 0; n < 80; n++) {
      const at = table + i * 8;
      const x = (word(vram, at + 6) & 511) - 128,
        y = (word(vram, at) & 511) - 128;
      const size = vram[at + 2],
        attr = word(vram, at + 4),
        tile = attr & 0x7ff;
      // Leave the cursor and the selection corners over their world positions.
      const money = y === 16 && ((x === 256 && tile === 0x7b6) || (x === 272 && tile === 0x7b8));
      const info = x === 272 && y >= 48 && y < 112 && tile >= 0x794 && tile < 0x7b6;
      const box =
        ((tile === 0x7a1 && size === 0) || (tile >= 0x680 && tile <= 0x6b0 && size === 15)) && x >= 240 && x < 304 && y >= 144 && y < 208;
      if (attr & 0x8000 && (money || info || box)) {
        movePiece(this, i, x + dx, y + (money ? credits : info ? selection : radar), size, attr);
        this.side = side;
        if (info) this.side.selection = selection + cut;
      }
      i = vram[at + 3] & 127;
      if (i === 0) break;
    }
  }

  tile(layer: number, cellX: number, cellY: number): number {
    return cellEntry(this.machine.rom, this.machine.ram, layer, cellX, cellY);
  }

  /** Sets the layers' places from the chip's scroll and the camera. False when the planes do not scroll together. */
  private place(): boolean {
    const scroll = sharedScroll(this.machine);
    if (!scroll) return false;
    const o = screenOrigin(scroll.h, scroll.v, word(this.machine.ram, CAMERA_X), word(this.machine.ram, CAMERA_Y));
    for (let layer = 0; layer < 2; layer++) {
      this.originX[layer] = o.x;
      this.originY[layer] = o.y;
      this.scrollX[layer] = scroll.h;
      this.scrollY[layer] = scroll.v;
    }
    return true;
  }

  /** In play: the layout of play, and both planes on the console's picture are the grid's pictures (but for a strip being drawn). */
  inPlay(): boolean {
    const m = this.machine;
    const renderer = wideRenderer(m);
    if (!renderer || !this.known || !playLayout(m) || !this.place()) return false;
    this.mismatches = contradictions(m, this.originX[1], this.originY[1], GRACE);
    return this.mismatches <= GRACE;
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const want = !this.forceConsole && (this.viewWidth > SCREEN_WIDTH || this.viewHeight > SCREEN_HEIGHT);
    const good = want && this.inPlay();
    const dark = isDark(this.machine);
    // Back from a menu the game turns the display on with its colours already set (no fade in):
    // the first frame of play after a black one counts as black.
    if (!good) {
      this.on = false;
      this.waited = 0;
    } else if (!this.on && (dark || this.wasDark || ++this.waited > GROW_AFTER)) {
      this.on = true;
      this.waited = 0;
    }
    this.wasDark = dark;
    this.scene = this.on ? "battlefield" : "console";
    renderer.map = this;
    renderer.around = this.on ? "map" : "none";
    this.extraCount = 0;
    if (!this.on) return renderer.setView(0, 0, 0, 0);
    const w = Math.max(0, this.viewWidth - SCREEN_WIDTH);
    const h = Math.max(0, this.viewHeight - SCREEN_HEIGHT);
    const left = w >> 1;
    const top = h >> 1;
    const right = w - left;
    const bottom = h - top;
    this.extraCount = placeUnits(
      this.machine.rom,
      this.machine.ram,
      this.originX[1],
      this.originY[1],
      [-left, -top, SCREEN_WIDTH + right, SCREEN_HEIGHT + bottom],
      this.extraEntry,
      this.copied,
      this.banked,
    );
    return renderer.setView(left, right, top, bottom);
  }
}

export function wideView(machine: Genesis): DuneWideView {
  return new DuneWideView(machine);
}
