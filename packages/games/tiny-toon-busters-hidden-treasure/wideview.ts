// Tiny Toon Adventures: Buster's Hidden Treasure's wide view: in rounds and on the world map, plane A drawn past the
// console's picture on every side from the round's whole layout (in the ROM) and its chunk and
// block tables (in work RAM), through the renderer's "map" source; plane B (the far backdrop) as
// the chip holds it, repeated. The console's size everywhere else. Pure. Never writes the game's
// memory.
//
// Measured with buttons only. The game streams
// plane A one 64-cell column (and one row) at a time from a buffer at $FF9200 that its column
// builder (ROM $8706-$87B0, Europe cartridge) fills from three tables:
//   layout  ROM: longword table $17826, one pointer per round (word $FFF940); the layout is one
//           byte per 256-pixel chunk, row by row, W chunks a row (byte table $17C28 by round) and
//           H rows (byte table $17BFE). Byte: bits 0-5 the chunk, bit 7 flips it sideways, bit 6
//           upside down;
//   chunks  work RAM $FF4000: 64 bytes a chunk, 8 x 8 blocks row by row; bits 0-6 the block, bit 7
//           flips it sideways (combined with the chunk's flip);
//   blocks  work RAM $FF6000: 32 bytes a block, 4 x 4 name-table entries row by row; a flipped
//           block reads its cells mirrored and sets the entry's flip bits.
// Camera: words $FFBCC6 (x; the chip shows x + 1 at the picture's left) and $FFBCC8 (y). Plane B
// is a 512 by 512 picture the game never streams (it animates a few cells and scrolls it per
// line), so it is drawn from video memory with the chip's own wrap. Past the layout's edges the
// margins are black. The guard: the chip laid out as in a round, the build's own routine bytes,
// and plane A on the console's picture matching the map but for at most MISMATCH_LIMIT cells.

import { WaitingObjects } from "./sleeping.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { isDark } from "../shared/fog.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The picture grows at a dark frame, or after this many frames in a round in a row. */
const GROW_AFTER = 45;
/** Cells of plane A on the picture that may differ from the map (a column being streamed in). */
export const MISMATCH_LIMIT = 40;

export const ROUND = 0xf940;
export const CAMERA_X = 0xbcc6;
export const CAMERA_Y = 0xbcc8;
export const LAYOUTS = 0x17826;
export const HEIGHTS = 0x17bfe;
export const WIDTHS = 0x17c28;
export const CHUNKS = 0x4000;
export const BLOCKS = 0x6000;
/** Rounds in the tables. */
export const ROUNDS = 41;
/** The column builder's first bytes, and those that load the three table addresses (Europe). */
export const BUILD_CHECKS: readonly [number, readonly number[]][] = [
  [0x8706, [0x26, 0x78, 0xf9, 0x34, 0x30, 0x38, 0xf9, 0x40, 0xe5, 0x48, 0x28, 0x74]],
  [0x8402, [0x49, 0xf9, 0x00, 0x01, 0x78, 0x26, 0x47, 0xf9, 0x00, 0x01, 0x7c, 0x28, 0x45, 0xf9, 0x00, 0x01, 0x7b, 0xfe]],
];

function word(mem: Uint8Array, at: number): number {
  return (mem[at & 0xffff] << 8) | mem[(at + 1) & 0xffff];
}

/** The list the sprite builder draws this frame: longwords $FFxxxx (objects from $A000, the status display from $B000), ended by any other. */
export const DRAW_LIST = 0xb800;
/** The sprite builder's mapping table (a word offset by object frame, from the table's start). */
export const MAPPINGS = 0x17d46;
/** Sprite coordinates (picture + 128) the builder draws an object at; it skips the rest (ROM $1484-$14A0). */
const DRAWN_X = [0x40, 0x1f0];
const DRAWN_Y = [0x40, 0x1c0];

function signed(v: number): number {
  return (v << 16) >> 16;
}

/**
 * The pieces of the objects in the draw list, built as the game's sprite builder (ROM $147E-$150C)
 * builds them: frame word +0 picks the mapping, x and y words +2 and +6 are in sprite coordinates,
 * word +$12 gives the flips (bits 11, 12) and the palette and priority (bits 13-15). Only the objects
 * the builder skips, unless `all` (to prove the copy on those it draws). Writes four numbers a piece
 * to `out` (x and y from the console picture's top-left, size, tile word); returns how many.
 */
export function objectPieces(rom: Uint8Array, ram: Uint8Array, out: Int16Array, all = false): number {
  let n = 0;
  for (let at = DRAW_LIST; at < DRAW_LIST + 0x100 && word(ram, at) === 0xffff; at += 4) {
    const p = word(ram, at + 2);
    // On the world map these are scenery and the walking marker.
    if (p >= 0xb000 && word(ram, ROUND) !== 40) continue;
    const x = signed(word(ram, p + 2));
    const y = signed(word(ram, p + 6));
    const drawn = x >= DRAWN_X[0] && x < DRAWN_X[1] && y >= DRAWN_Y[0] && y < DRAWN_Y[1];
    const frame = word(ram, p);
    if ((drawn && !all) || frame === 0) continue;
    const attr = word(ram, p + 0x12);
    n = appendFrame(rom, frame, attr, x - 128, y - 128, out, n);
  }
  return n;
}

function appendFrame(rom: Uint8Array, frame: number, attr: number, x: number, y: number, out: Int16Array, n: number): number {
  const flips = attr & 0x1800;
  const front = attr & 0xe000;
  let m = MAPPINGS + signed((rom[MAPPINGS + frame * 2 - 2] << 8) | rom[MAPPINGS + frame * 2 - 1]);
  const rw = (q: number) => (rom[q] << 8) | rom[q + 1];
  for (let k = rw(m); k >= 0 && n * 4 < out.length; k--) {
    m += 2;
    const size = rom[m + 2] & 15;
    let py = signed(rw(m));
    if (flips & 0x1000) py = -(py + (size & 3) * 8 + 8);
    let px = signed(rw(m + 6));
    if (flips & 0x800) px = -(px + (size & 12) * 2 + 8);
    out[n * 4] = px + x;
    out[n * 4 + 1] = py + y;
    out[n * 4 + 2] = size;
    out[n * 4 + 3] = (rw(m + 4) | front) ^ flips;
    n++;
    m += 6;
  }
  return n;
}

/** True when the ROM holds the routine and tables these addresses were read from. */
export function buildKnown(rom: Uint8Array): boolean {
  return BUILD_CHECKS.every(([at, bytes]) => bytes.every((b, i) => rom[at + i] === b));
}

/** The round's layout: ROM address, width and height in chunks; null when the round number is not one of the table's. */
export function roundLayout(rom: Uint8Array, ram: Uint8Array): { at: number; width: number; height: number } | null {
  const round = word(ram, ROUND);
  if (round >= ROUNDS) return null;
  const p = LAYOUTS + round * 4;
  const at = ((rom[p] << 24) | (rom[p + 1] << 16) | (rom[p + 2] << 8) | rom[p + 3]) >>> 0;
  const width = rom[WIDTHS + round];
  const height = rom[HEIGHTS + round];
  if (width === 0 || height === 0 || at + width * height > rom.length) return null;
  return { at, width, height };
}

/** The name-table entry of world cell (cellX, cellY) of plane A, or 0 outside the round's layout. */
export function cellEntry(rom: Uint8Array, ram: Uint8Array, cellX: number, cellY: number): number {
  const layout = roundLayout(rom, ram);
  if (!layout || cellX < 0 || cellY < 0 || cellX >= layout.width * 32 || cellY >= layout.height * 32) return 0;
  const c = rom[layout.at + (cellY >> 5) * layout.width + (cellX >> 5)];
  let col = (cellX >> 2) & 7;
  let row = (cellY >> 2) & 7;
  if (c & 0x80) col ^= 7;
  if (c & 0x40) row ^= 7;
  const b = ram[CHUNKS + (c & 0x3f) * 64 + row * 8 + col];
  const flips = (((c ^ b) & 0x80) << 4) | ((c & 0x40) << 6);
  let i = ((cellY & 3) * 4 + (cellX & 3)) * 2;
  if (flips & 0x800) i ^= 6;
  if (flips & 0x1000) i ^= 0x18;
  return word(ram, BLOCKS + (b & 0x7f) * 32 + i) ^ flips;
}

/** The chip laid out as in a round: 320 wide, 224 lines, 64 x 64 planes, whole-screen vertical scroll. */
export function roundScreen(machine: Genesis): boolean {
  const reg = machine.vdp.reg;
  return (
    (reg[12] & 0x81) === 0x81 &&
    (reg[1] & 0x08) === 0 &&
    (reg[16] & 0x33) === 0x11 &&
    (reg[11] & 4) === 0 &&
    roundLayout(machine.rom, machine.ram) !== null
  );
}

/** A plane's horizontal scroll value for picture line `line`, as the chip will use it. */
function hScroll(machine: Genesis, layer: number, line: number): number {
  const v = machine.vdp;
  const mode = v.reg[11] & 3;
  const at = ((v.reg[13] & 0x3f) << 10) + (mode === 0 ? 0 : mode === 3 ? line : line & ~7) * 4 + layer * 2;
  return ((v.vram[at] << 8) | v.vram[at + 1]) & 0x3ff;
}

/** The world pixel congruent to `plane` (mod `page`) nearest to `want`. */
function nearest(want: number, plane: number, page: number): number {
  let x = (want & ~(page - 1)) + (plane & (page - 1));
  if (x - want > page >> 1) x -= page;
  if (want - x > page >> 1) x += page;
  return x;
}

/** The world pixel plane A shows at the picture's top-left: [x, y], from the camera words and the scroll now in video memory. */
export function planeOrigin(machine: Genesis): [number, number] {
  const ram = machine.ram;
  const world = word(ram, ROUND) === 40;
  const x = nearest(word(ram, world ? 0xf700 : CAMERA_X) + 1, -hScroll(machine, 0, 0), 512);
  const y = nearest(word(ram, world ? 0xf708 : CAMERA_Y), machine.vdp.vsram[0] & 0x3ff, 512);
  return [x, y];
}

/**
 * Cells of plane A wholly on the console's picture that differ from the map, with the scroll now
 * in video memory (rows whose lines do not all scroll alike are left out). Stops counting past
 * `limit`; "no match" when the plane is empty.
 */
export function planeMismatches(machine: Genesis, limit = 0x7fffffff): number {
  const ram = machine.ram;
  const rom = machine.rom;
  const vdp = machine.vdp;
  const vram = vdp.vram;
  const base = (vdp.reg[2] & 0x38) << 10;
  const [camX0, camY] = planeOrigin(machine);
  let bad = 0;
  let drawn = 0;
  for (let cy = (camY + 7) >> 3; cy < (camY + SCREEN_HEIGHT) >> 3; cy++) {
    const line = cy * 8 - camY;
    const h = hScroll(machine, 0, line);
    if (hScroll(machine, 0, line + 7) !== h) continue;
    const camX = nearest(camX0, -h, 512);
    for (let cx = (camX + 7) >> 3; cx < (camX + SCREEN_WIDTH) >> 3; cx++) {
      const at = base + ((cy & 63) * 64 + (cx & 63)) * 2;
      const entry = (vram[at] << 8) | vram[at + 1];
      if (entry !== 0) drawn++;
      if (entry !== cellEntry(rom, ram, cx, cy) && ++bad > limit) return bad;
    }
  }
  return drawn === 0 ? 0x7fffffff : bad;
}

/** The whole test for "this frame may be wide": the chip as in a round, and plane A shows the map. */
export function mapShown(machine: Genesis): boolean {
  return roundScreen(machine) && planeMismatches(machine, MISMATCH_LIMIT) <= MISMATCH_LIMIT;
}

/**
 * The status display (score and item counts at the top left, hearts at the bottom left, lives at
 * the bottom right): the first sprites of the game's list, in front of the planes, palette 0, tiles
 * $47C-$4FF (item icons) or $580-$5BF (letters, digits, hearts, the lives face); Buster, listed next,
 * is not in front. Always at the top left (x below 136, y below 64) or along the bottom (y 192 on):
 * the points that float up after a hit are in front too, with icon tiles, but 8 by 8 pieces (the
 * icons are 16 by 16) and usually mid-picture.
 * Seen in normal, tall and boss rounds (boss rounds have no item counts).
 */
function isHud(vram: Uint8Array, at: number): boolean {
  const attr = (vram[at + 4] << 8) | vram[at + 5];
  const tile = attr & 0x7ff;
  const x = (word(vram, at + 6) & 0x1ff) - 128;
  const y = (word(vram, at) & 0x1ff) - 128;
  return (
    (attr & 0xe000) === 0x8000 &&
    ((tile >= 0x47c && tile < 0x500 && (vram[at + 2] & 15) === 5) || (tile >= 0x580 && tile < 0x5c0)) &&
    ((x < 136 && y < 64) || y >= 192)
  );
}

/**
 * The status display moved to the edges of a `viewW` by `viewH` picture: each corner's group the
 * same fraction of the picture from its nearest edges as on the console's (x 24 of 320 is 48 of
 * 640). Writes the entries (as MapSource.spriteEntry, from the console picture's top-left) and marks
 * `set` 2 for each moved sprite; returns how many. The renderer also draws moved pieces over the middle.
 */
export function hudPlaces(vram: Uint8Array, table: number, viewW: number, viewH: number, out: Int16Array, set: Uint8Array): number {
  if (viewW === SCREEN_WIDTH && viewH === SCREEN_HEIGHT) return 0;
  const left = (viewW - SCREEN_WIDTH) >> 1;
  const top = (viewH - SCREEN_HEIGHT) >> 1;
  const scaled = (gap: number, from: number, to: number) => Math.round((gap * to) / from);
  const hud: number[] = [];
  for (let i = 0, n = 0; n < 80 && isHud(vram, (table + i * 8) & 0xffff); n++) {
    hud.push(i);
    i = vram[(table + i * 8 + 3) & 0xffff] & 0x7f;
    if (i === 0) break;
  }
  const box = (i: number) => {
    const at = (table + i * 8) & 0xffff;
    const size = vram[at + 2];
    const x = (word(vram, at + 6) & 0x1ff) - 128;
    const y = (word(vram, at) & 0x1ff) - 128;
    return [x, y, x + (((size >> 2) & 3) + 1) * 8, y + ((size & 3) + 1) * 8];
  };
  const corner = (i: number) => {
    const [x0, y0, x1, y1] = box(i);
    return (x0 + x1 < SCREEN_WIDTH ? 0 : 1) + (y0 + y1 < SCREEN_HEIGHT ? 0 : 2);
  };
  for (let c = 0; c < 4; c++) {
    const group = hud.filter((i) => corner(i) === c);
    if (group.length === 0) continue;
    let [x0, y0, x1, y1] = [0x7fff, 0x7fff, -0x8000, -0x8000];
    for (const i of group) {
      const [a, b, cc, d] = box(i);
      [x0, y0, x1, y1] = [Math.min(x0, a), Math.min(y0, b), Math.max(x1, cc), Math.max(y1, d)];
    }
    const dx = c & 1 ? viewW - scaled(SCREEN_WIDTH - x1, SCREEN_WIDTH, viewW) - left - x1 : scaled(x0, SCREEN_WIDTH, viewW) - left - x0;
    const dy = c & 2 ? viewH - scaled(SCREEN_HEIGHT - y1, SCREEN_HEIGHT, viewH) - top - y1 : scaled(y0, SCREEN_HEIGHT, viewH) - top - y0;
    for (const i of group) {
      const at = (table + i * 8) & 0xffff;
      out[i * 4] = (word(vram, at + 6) & 0x1ff) - 128 + dx;
      out[i * 4 + 1] = (word(vram, at) & 0x1ff) - 128 + dy;
      out[i * 4 + 2] = vram[at + 2];
      out[i * 4 + 3] = word(vram, at + 4);
    }
  }
  for (const i of hud) set[i] = 2;
  return hud.length;
}

export class TinyToonWideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  /** The Display row "Status bars": the status display at the edges of a bigger picture (the default), or where the console has it. */
  panelsAtEdges = true;
  readonly movesPanels = true;
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 0;
  /** Colour 1: black, past the layout's edges. */
  readonly coverRgb = new Uint8Array([0, 0, 0, 0, 0, 0]);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  /** Pieces outside the builder's box, followed by still poses for unclaimed placements. */
  extraCount = 0;
  readonly extraEntry = new Int16Array(1024 * 4);
  private readonly waiting = new WaitingObjects();
  private on = false;
  private waited = 0;
  private columns = 0;
  private rows = 0;
  private bBase = 0;
  private readonly known: boolean;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.known = buildKnown(machine.rom);
  }

  cover(cellX: number, cellY: number): number {
    return cellX < 0 || cellY < 0 || cellX >= this.columns || cellY >= this.rows ? 1 : 0;
  }

  ready(_renderer: WideRenderer): boolean {
    if (!this.on || isDark(this.machine) || !mapShown(this.machine)) return false;
    this.place();
    const vdp = this.machine.vdp;
    this.spriteSet.fill(0);
    // 2: drawn only where spriteEntry puts it, left out of the console's middle (MapSource.spriteSet).
    if (this.panelsAtEdges && word(this.machine.ram, ROUND) !== 40)
      hudPlaces(vdp.vram, (vdp.reg[5] & 0x7e) << 9, this.viewWidth, this.viewHeight, this.spriteEntry, this.spriteSet);
    return true;
  }

  /** Layer 0: plane A from the round's tables. Layer 1: plane B as the chip holds it, repeated. */
  tile(layer: number, cellX: number, cellY: number): number {
    if (layer === 0) return cellEntry(this.machine.rom, this.machine.ram, cellX, cellY);
    const vram = this.machine.vdp.vram;
    const at = this.bBase + ((cellY & 63) * 64 + (cellX & 63)) * 2;
    return (vram[at] << 8) | vram[at + 1];
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const want = this.known && !this.forceConsole && (this.viewWidth > SCREEN_WIDTH || this.viewHeight > SCREEN_HEIGHT);
    const { rom, ram } = this.machine;
    const world = word(ram, ROUND) === 40;
    // $14900 builds the unlocked markers from $C800. Keep the short
    // opening map with just the first node at console size.
    const good = want && (!world || ram.subarray(0xc800, 0xc821).some(Boolean)) && mapShown(this.machine);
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
    // Read before the frame: the builder's list as of now is what the chip shows in it.
    this.extraCount = this.on ? objectPieces(rom, ram, this.extraEntry) : 0;
    if (this.on && !world) {
      this.waiting.each(
        rom,
        ram,
        this.viewWidth,
        this.viewHeight,
        (x, y) => cellEntry(rom, ram, x, y),
        (pose, x, y) => {
          this.extraCount = appendFrame(rom, pose.frame, pose.attr, x, y, this.extraEntry, this.extraCount);
        },
      );
    }
    if (!this.on) return renderer.setView(0, 0, 0, 0);
    this.place();
    const w = Math.max(0, this.viewWidth - SCREEN_WIDTH);
    const h = Math.max(0, this.viewHeight - SCREEN_HEIGHT);
    return renderer.setView(w >> 1, w - (w >> 1), h >> 1, h - (h >> 1));
  }

  /** Where each layer's world sits at the picture's top-left, with the scroll that goes with it. */
  private place(): void {
    const m = this.machine;
    const layout = roundLayout(m.rom, m.ram);
    this.columns = layout ? layout.width * 32 : 0;
    this.rows = layout ? layout.height * 32 : 0;
    const [x, y] = planeOrigin(m);
    this.originX[0] = x;
    this.originY[0] = y;
    this.scrollX[0] = -x & 0x3ff;
    this.scrollY[0] = y & 0x3ff;
    // Plane B is its own world, one 512 by 512 page repeated: placed by its scroll alone.
    this.originX[1] = 0;
    this.originY[1] = 0;
    this.scrollX[1] = 0;
    this.scrollY[1] = 0;
    this.bBase = (m.vdp.reg[4] & 0x07) << 13;
  }
}

export function wideView(machine: Genesis): TinyToonWideView {
  return new TinyToonWideView(machine);
}
