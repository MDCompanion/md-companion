// Strider's wide view: in play, both scroll planes drawn past the console's picture from the
// stage's block map in work RAM, through the renderer's "map" source. Off everywhere else (the
// title, the story screens, the blank frames between phases). Pure. Never writes the game's memory.
//
// Measured on the running game (buttons only):
//   in play the chip is in the 320-wide mode, planes 64 by 32 cells, plane A at $C000, plane B at
//   $E000, whole-screen scroll; the window is the top 2 rows (the status display).
//   The routines at $85F8 (plane A) and $8A80 (plane B) read the map: a grid of sections, one byte
//   each, 32 a row ($FFEB00 for A, $FFED00 for B); a section is 256 by 256 pixels, 16 by 16 words
//   (one word a 16 by 16 block), $200 bytes each, at $FF0000 + $200 n for A ($FF3000 + $200 n when
//   bit 7 of the byte is set), at $FF6000 or $FF7C00 likewise for B. Block n's four name-table words
//   (top-left, top-right, bottom-left, bottom-right) are at the long pointer $FFE018 + 8 n.
//   The whole phase is unpacked when it starts; nothing in it is written while walking.
//   Camera: plane A's x and y at $FFEA08 and $FFEA12, plane B's at $FFEA88 and $FFEA92 (B moves
//   at about half speed). The chip's scroll trails those words by a frame, so the picture's
//   origin is taken from the chip's scroll and only its 512 (or 256) pixel page from the words.
//   x wraps at the grid's width (8,192 pixels).
// The view is on only while every whole cell of plane A on the console's picture below the status
// display matches the map. Plane B is drawn in the margins from the map while it matches too. The third
// stage's first phase does not draw plane B from the map: it loads a sky of clouds once (64 by 32
// cells, a 512 by 256 ring) and only scrolls it, drifting left by itself and following the camera both
// ways (in 1,500 frames of that phase, standing, walking and climbing, plane B was never rewritten
// while its vertical scroll ran from 254 to 144), so the map stops matching as the clouds drift. Then
// plane B is drawn in the margins as the chip holds it, wrapped both ways at its own scroll, which is
// what the chip itself shows as it scrolls; if the game rewrites plane B after that, or had rewritten
// it since the view grew, plane B is left out of the margins until the view next grows. Checked in
// the first and third stages. The game's own sprites stay as it builds them;
// the pieces it builds and drops past the picture are drawn in the margins (`sprites.ts`). The
// console's own picture stays the middle.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { isDark } from "../shared/fog.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource } from "../../wideview/render.ts";
import { DroppedPieces } from "./sprites.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The picture grows at a dark frame, or after this many frames of play in a row. */
const GROW_AFTER = 60;
/** Rows of 8 lines at the top that the window (the status display) covers in play. */
export const STATUS_ROWS = 2;

/** Per layer (0 = plane A, 1 = plane B): camera x and y words, the section grid, and the two section banks. */
export const CAMERA_X = [0xea08, 0xea88];
export const CAMERA_Y = [0xea12, 0xea92];
export const GRID = [0xeb00, 0xed00];
export const BANK = [
  [0x0000, 0x3000],
  [0x6000, 0x7c00],
];
/** Sections a grid row holds, and grid rows (each grid is $200 bytes). */
export const GRID_COLUMNS = 32;
export const GRID_ROWS = 16;
/** Work RAM offset of the long pointer to the block table (8 bytes a block). */
export const BLOCK_TABLE = 0xe018;

function word(mem: Uint8Array, at: number): number {
  return (mem[at & 0xffff] << 8) | mem[(at + 1) & 0xffff];
}

/** A word of the 68000's address space that the block table can be in: ROM or work RAM. */
function bus16(machine: Genesis, at: number): number {
  at &= 0xffffff;
  if (at >= 0xe00000) return word(machine.ram, at);
  const rom = machine.rom;
  return at + 1 < rom.length ? (rom[at] << 8) | rom[at + 1] : 0;
}

/** The name-table entry of world cell (cellX, cellY) of a layer, read as the game reads it, or 0 outside the grid. */
export function mapEntry(machine: Genesis, layer: number, cellX: number, cellY: number): number {
  if (cellX < 0 || cellY < 0) return 0;
  const ram = machine.ram;
  const x = cellX << 3;
  const y = cellY << 3;
  // x wraps at the grid's width (plane B's sky in the third stage scrolls on past x = 8,192).
  const at = ((x & 0x1fff) >> 8) + ((y >> 3) & 0xffe0);
  if (at >= GRID_COLUMNS * GRID_ROWS) return 0;
  let section = ram[GRID[layer] + at];
  const bank = BANK[layer][section >> 7];
  section &= 0x7f;
  const block = word(ram, bank + section * 0x200 + ((x >> 3) & 0x1e) + ((y << 1) & 0x1e0));
  const table = ((word(ram, BLOCK_TABLE) << 16) | word(ram, BLOCK_TABLE + 2)) >>> 0;
  return bus16(machine, table + block * 8 + (((cellY & 1) << 1) | (cellX & 1)) * 2);
}

/** World pixel at screen pixel `px` of a 512-wide plane: the page nearest the camera word. */
function worldX(cam: number, scroll: number, px: number): number {
  let x = (cam & ~511) + ((px - scroll) & 511);
  const want = cam + px;
  if (x - want > 256) x -= 512;
  if (want - x > 256) x += 512;
  return x;
}

/** World pixel at screen pixel `py` of a 256-tall plane: the page nearest the camera word. */
function worldY(cam: number, scroll: number, py: number): number {
  let y = (cam & ~255) + ((py + scroll) & 255);
  const want = cam + py;
  if (y - want > 128) y -= 256;
  if (want - y > 128) y += 256;
  return y;
}

/** The chip has the layout of play: picture on, 320 wide, no interlace, 64 by 32 planes, A $C000, B $E000, whole-screen scroll, a 2-row window at the top. */
export function playLayout(machine: Genesis): boolean {
  const r = machine.vdp.reg;
  return (
    (r[1] & 0x40) !== 0 &&
    (r[12] & 0x81) === 0x81 &&
    (r[12] & 6) === 0 &&
    (r[16] & 0x33) === 0x01 &&
    (r[2] & 0x38) === 0x30 &&
    (r[4] & 7) === 7 &&
    (r[11] & 7) === 0 &&
    r[17] === 0 &&
    r[18] === STATUS_ROWS
  );
}

/** Per layer: [world x, world y, chip x scroll, chip y scroll] at the console picture's top-left. */
export function origins(machine: Genesis): number[][] {
  const v = machine.vdp;
  const table = (v.reg[13] & 0x3f) << 10;
  const out: number[][] = [];
  for (let layer = 0; layer < 2; layer++) {
    const at = table + layer * 2;
    const hs = ((v.vram[at] << 8) | v.vram[at + 1]) & 0x3ff;
    const vs = v.vsram[layer] & 0x3ff;
    const camX = word(machine.ram, CAMERA_X[layer]);
    const camY = word(machine.ram, CAMERA_Y[layer]);
    out.push([worldX(camX, hs, 0), worldY(camY, vs, 0), hs, vs]);
  }
  return out;
}

/** How many cells of a plane (0 = A, 1 = B) wholly on the console's picture below the status display differ from the map. */
export function contradictions(machine: Genesis, layer: number): number {
  const v = machine.vdp;
  const [ox, oy, hs, vs] = origins(machine)[layer];
  const base = layer === 0 ? (v.reg[2] & 0x38) << 10 : (v.reg[4] & 7) << 13;
  // Only whole cells: skip the partly shown column and row at the edges.
  const dx = (8 - (ox & 7)) & 7;
  const dy = (8 - (oy & 7)) & 7;
  let bad = 0;
  for (let sy = STATUS_ROWS; sy < 27; sy++) {
    for (let sx = 0; sx < 39; sx++) {
      const px = sx * 8 + dx;
      const py = sy * 8 + dy;
      const col = ((px - hs) & 511) >> 3;
      const row = ((py + vs) & 255) >> 3;
      const at = base + (row * 64 + col) * 2;
      if (((v.vram[at] << 8) | v.vram[at + 1]) !== mapEntry(machine, layer, (ox + px) >> 3, (oy + py) >> 3)) bad++;
    }
  }
  return bad;
}

/** Plane B's name table: 64 by 32 cells at $E000 in play (`playLayout`). */
export const PLANE_B = 0xe000;

/** The entry plane B holds at (column, row) of its own 64 by 32 cells, wrapped. */
export function planeBEntry(vram: Uint8Array, column: number, row: number): number {
  const at = PLANE_B + (((row & 31) * 64 + (column & 63)) << 1);
  return (vram[at] << 8) | vram[at + 1];
}

/** A cheap fingerprint of plane B's cells, to notice the game rewriting it. */
function planeBSum(vram: Uint8Array): number {
  let sum = 0;
  for (let at = PLANE_B; at < PLANE_B + 64 * 32 * 2; at += 2) sum = (Math.imul(sum, 31) + ((vram[at] << 8) | vram[at + 1])) | 0;
  return sum;
}

/** Where the margins' plane B comes from: the map, plane B as the chip holds it, or nowhere. */
export type FarSource = "map" | "plane" | "none";

/**
 * The next frame's source for plane B, from this frame's: the map while it matches (`bad` 0); when it
 * stops matching, the plane itself if the game has not rewritten it since the view grew
 * (`changedSinceGrow`); the plane only while the game leaves it as it is (`changedNow`); nothing after.
 */
export function nextFarSource(now: FarSource, bad: number, changedNow: boolean, changedSinceGrow: boolean): FarSource {
  if (now === "map") return bad === 0 ? "map" : changedSinceGrow || changedNow ? "none" : "plane";
  if (now === "plane") return changedNow ? "none" : "plane";
  return "none";
}

/** Play, and the map is what plane A is showing. */
export function inPlay(machine: Genesis): boolean {
  return playLayout(machine) && contradictions(machine, 0) === 0;
}

export class StriderWideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  readonly movesPanels = true;
  panelsAtEdges = false;
  // The status display is one piece (score, lives, health): it stays whole in the top-left corner.
  readonly topPanelSplit = SCREEN_WIDTH;
  topPanel = 0;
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
  private on = false;
  private waited = 0;
  /** Where plane B in the margins comes from (`nextFarSource`), and plane B's fingerprint last frame. */
  far: FarSource = "none";
  private farSum = 0;
  private farChanged = false;
  private readonly machine: Genesis;
  /** Pieces the game drops past the picture: the renderer's extra sprites. */
  private readonly pieces: DroppedPieces;
  readonly extraEntry: Int16Array;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.pieces = new DroppedPieces(machine);
    this.extraEntry = this.pieces.extraEntry;
  }

  get extraCount(): number {
    return this.pieces.extraCount;
  }

  stateLoad(): void {
    this.pieces.clear();
  }

  cover(): number {
    return 0;
  }

  ready(): boolean {
    return this.on;
  }

  tile(layer: number, cellX: number, cellY: number): number {
    if (layer === 1) {
      if (this.far === "plane") return planeBEntry(this.machine.vdp.vram, cellX, cellY);
      if (this.far === "none") return 0;
    }
    return mapEntry(this.machine, layer, cellX, cellY);
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const want = !this.forceConsole && (this.viewWidth > SCREEN_WIDTH || this.viewHeight > SCREEN_HEIGHT);
    const good = want && inPlay(this.machine);
    const sum = good ? planeBSum(this.machine.vdp.vram) : 0;
    const changedNow = sum !== this.farSum;
    this.farSum = sum;
    if (!good) {
      this.on = false;
      this.waited = 0;
      this.far = "none";
    } else if (!this.on && (isDark(this.machine) || ++this.waited > GROW_AFTER)) {
      this.on = true;
      this.waited = 0;
      this.far = "map";
      this.farChanged = false;
    } else if (this.on) {
      // The third stage's clouds are not drawn from the map (see the head of this file).
      const bad = this.far === "map" ? contradictions(this.machine, 1) : 0;
      this.far = nextFarSource(this.far, bad, changedNow, this.farChanged);
      if (changedNow) this.farChanged = true;
    }
    this.scene = this.on ? "play" : "console";
    this.topPanel = this.on && this.panelsAtEdges ? STATUS_ROWS * 8 : 0;
    renderer.map = this;
    renderer.around = this.on ? "map" : "none";
    if (!this.on) return renderer.setView(0, 0, 0, 0);
    const o = origins(this.machine);
    for (let layer = 0; layer < 2; layer++) {
      this.originX[layer] = o[layer][0];
      this.originY[layer] = o[layer][1];
      this.scrollX[layer] = o[layer][2];
      this.scrollY[layer] = o[layer][3];
    }
    if (this.far === "plane") {
      // Plane B's world is the plane itself: the pixel at the console's top-left is the one the chip shows there.
      this.originX[1] = -o[1][2] & 511;
      this.originY[1] = o[1][3] & 255;
    }
    const w = Math.max(0, this.viewWidth - SCREEN_WIDTH);
    const h = Math.max(0, this.viewHeight - SCREEN_HEIGHT);
    return renderer.setView(w >> 1, w - (w >> 1), h >> 1, h - (h >> 1));
  }
}

export function wideView(machine: Genesis): StriderWideView {
  return new StriderWideView(machine);
}
