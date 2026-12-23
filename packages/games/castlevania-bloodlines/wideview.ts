// Castlevania: Bloodlines' wide view: the console's picture with the scroll planes continued left
// and right. The map source reads those same planes directly so we can cover just the cells
// outside the camera limits and recover wrapped sprites in the margins.
//
// On stage 1, its first two areas, walking both ways: in play
// the chip is in the 320-wide mode with 64 x 64 cell planes (512 x 512 pixels), A at $C000, B at
// $E000, horizontal scroll per line, one vertical scroll value; the window is the top 4 rows (the
// status display). Compared with what the console later showed when those cells came into view,
// plane A is true 10 whole cells (80 pixels) beyond each edge of the view and stale from the 11th;
// plane B (the per-line background) was true as far as was checked (24 cells each side). So the
// margins are at most 80 pixels each side.
//
// $FF9222 holds minus the world x. $FF9220 counts from the area's origin, which can
// differ from the left clamp (by 32 in the approach to the knight in 1-11).
// Plane A trails the world x by up to 2 pixels walking. The camera routine ($166E) keeps minus x between
// $FF9258 and $FF925A, so the camera runs from -($FF925A) to -($FF9258) in the current area (0 to
// 704 in stage 1's first area); past those ends the planes hold what the game left there.
//
// Stage 4 uses whole-screen scroll, stage 5 one entry per cell row. In 5-1 the plane
// starts 32 pixels into the ring (the left clamp), with the camera word still at zero.
// Split foregrounds such as stage 6's mirror hall stay console-sized. Stage 6's opening scrolls by
// two-cell columns, but plane A's columns all hold one value, so it widens like the rest.

import type { MapSource } from "../../wideview/render.ts";
import { WrappedSprites } from "./sprites.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { isDark } from "../shared/fog.ts";
import { wideRenderer } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The plane's width in pixels in play (64 cells). */
export const PLANE_WIDTH = 512;
/** Pixels left and right of the view in which plane A was measured true (10 whole cells each). */
export const MAX_LEFT = 80;
export const MAX_RIGHT = 80;
/** Rows of 8 lines at the top that the window (the status display) covers in play. */
export const STATUS_ROWS = 4;

/** Work RAM offset of the camera's negated world x (a signed word). */
const NEGATIVE_CAMERA_X = 0x9222;
/** Work RAM offsets of the camera routine's limits on minus x (signed words): the camera's right end, then its left end. */
export const CAMERA_LIMIT_RIGHT = 0x9258;
export const CAMERA_LIMIT_LEFT = 0x925a;
/** Pixels the chip's scroll may trail the camera word by (2 while walking). */
export const LAG = 4;
/** The size grows at a dark frame, or after this many frames of play in a row. */
export const GROW_AFTER = 60;

/** True when the chip has the layout of play: 320 wide, 64 x 64 planes, A $C000, B $E000, horizontal scroll, a 4-row window at the top. */
export function playLayout(machine: Genesis): boolean {
  const r = machine.vdp.reg;
  return (
    (r[12] & 0x81) === 0x81 &&
    r[16] === 0x11 &&
    ((r[11] & 4) === 0 || sameColumns(machine)) &&
    (r[11] & 3) !== 1 &&
    (r[2] & 0x38) === 0x30 &&
    (r[4] & 7) === 7 &&
    (r[3] & 0x3c) === 0x2c &&
    r[17] === 0 &&
    r[18] === STATUS_ROWS
  );
}

/** Plane A's x at the picture's left edge on line `line`, from the chip's scroll table. */
export function planeAX(machine: Genesis, line: number): number {
  const vdp = machine.vdp;
  const mode = vdp.reg[11] & 3;
  const at = ((vdp.reg[13] & 0x3f) << 10) + (mode === 0 ? 0 : mode === 2 ? line & ~7 : line) * 4;
  return -((vdp.vram[at & 0xffff] << 8) | vdp.vram[(at + 1) & 0xffff]) & (PLANE_WIDTH - 1);
}

/** The world x the chip shows at the picture's left edge when a stage is in play and plane A is scrolled as one; else -1. */
export function playCamera(machine: Genesis): number {
  if (!playLayout(machine)) return -1;
  // The mirror hall moves strips of the foreground independently, and its plane cells beyond the
  // view change before they come into view. Keep a single width from entry, even before the first split.
  if (machine.ram[0x9123] === MIRROR_HALL) return -1;
  const x = -signed(machine, NEGATIVE_CAMERA_X);
  // Stage 6's opening keeps the far scenery in bands above the floor: only the floor follows the camera.
  const first = machine.ram[0x9123] === OPENING_6 ? FLOOR_6 : STATUS_ROWS * 8;
  const chip = planeAX(machine, first);
  for (let line = first + 1; line < SCREEN_HEIGHT; line++) if (planeAX(machine, line) !== chip) return -1;
  const d = ((x - chip + PLANE_WIDTH / 2) & (PLANE_WIDTH - 1)) - PLANE_WIDTH / 2;
  if (Math.abs(d) > LAG) return -1;
  return Math.max(0, x - d);
}

/** Stage 6's opening room, and its first line that scrolls with the camera. */
const OPENING_6 = 0x37;
const FLOOR_6 = 144;
/** Stage 6's mirror hall, whose foreground slides in strips of lines. */
const MIRROR_HALL = 0x38;

/**
 * True when the chip's two-cell column scroll gives every column of plane A the same value (as one value would),
 * and of plane B too, except in stage 6's opening, where B tilts as the bridge falls near the area's right end
 * (each margin then carries on the height of its nearest column).
 */
function sameColumns(machine: Genesis): boolean {
  const v = machine.vdp.vsram;
  const step = machine.ram[0x9123] === OPENING_6 ? 2 : 1;
  for (let c = 2; c < 40; c += step) if ((v[c] & 0x3ff) !== (v[c & 1] & 0x3ff)) return false;
  return true;
}

/** The picture line where a layer's cell row `y` starts, from the first column's vertical scroll. */
const lineOf = (machine: Genesis, layer: number, y: number): number => (y * 8 - (machine.vdp.vsram[layer] & 0x3ff)) & 511;

const signed = (machine: Genesis, at: number): number => (((machine.ram[at] << 8) | machine.ram[at + 1]) << 16) >> 16;

/** The camera's range [left end, right end] in the current area, from the camera routine's limits. */
export function cameraRange(machine: Genesis): [number, number] {
  return [-signed(machine, CAMERA_LIMIT_LEFT), -signed(machine, CAMERA_LIMIT_RIGHT)];
}

export function inPlay(machine: Genesis): boolean {
  return playCamera(machine) >= 0;
}

/** The margins [left, right] for `total` pixels of margin wished in all: right up to MAX_RIGHT, left the rest up to MAX_LEFT. */
export function margins(total: number): [number, number] {
  const right = Math.max(0, Math.min(MAX_RIGHT, Math.floor(total / 2)));
  const left = Math.max(0, Math.min(MAX_LEFT, total - right));
  return [left, right];
}

export class PlanesWideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = true;
  readonly movesPanels = true;
  readonly columnScroll = true;
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  readonly primary = 0;
  readonly coverRgb = new Uint8Array(6);
  readonly parkedY = -1;
  maskLeft = 0;
  private hidden = 0;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(320);
  private readonly wrapped: WrappedSprites;
  private first = 0;
  private last = 0;
  forceConsole = false;
  scene = "console";
  private on = false;
  private waited = 0;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.wrapped = new WrappedSprites(machine);
    // The shared topPanel moves two halves. This game's window has four independent
    // groups and a continuous border. Finish only this renderer's window lines, using
    // their actual pixels (including changes made during the vertical interrupt).
    const renderer = wideRenderer(machine);
    if (!renderer) return;
    const draw = renderer.renderLine.bind(renderer);
    renderer.renderLine = (y) => {
      // The window's border stays as drawn; only play lines have the hidden columns.
      this.maskLeft = y < STATUS_ROWS * 8 ? 0 : this.hidden;
      draw(y);
      if (y < STATUS_ROWS * 8 && renderer.map === this && renderer.mapDrawn)
        placeStatus(renderer.pixels, y * renderer.outWidth, renderer.outWidth, renderer.left, this.panelsAtEdges);
    };
  }

  stateLoad(): void {
    // A loaded chip list belongs to a different frame. Wait for a fresh
    // pass through the sprite writers before correcting any coordinates.
    this.wrapped.reset();
    this.spriteSet.fill(0);
  }

  tile(layer: number, x: number, y: number): number {
    const v = this.machine.vdp.vram;
    // In 3-1 (above the moving lower strip) and 4-1 the stationary painted
    // backdrop ends at column 39. Mirror just that decoration at its edges.
    // Never reflect a platform, object, scrolling row or piece of the HUD.
    const room = this.machine.ram[0x9123];
    const row = y & 63;
    // Stage 6's opening paints its still sky on B only 48 cells wide.
    const mirror =
      layer === 1 &&
      (x < 0 || x >= 40) &&
      ((row >= 36 && ((room === 0x11 && row < 57) || (room === 0x17 && row < 60))) || (room === OPENING_6 && this.stillB(y)));
    if (mirror) x = x < 0 ? -1 - x : 79 - x;
    const at = (layer ? 0xe000 : 0xc000) + (y & 63) * 128 + (x & 63) * 2;
    return (v[at] * 256 + v[at + 1]) ^ (mirror ? 0x800 : 0);
  }

  cover(x: number, y: number): number {
    // Above stage 6's floor the far scenery moves at its own pace: never cover it.
    if (this.machine.ram[0x9123] === OPENING_6 && lineOf(this.machine, 0, y) < FLOOR_6) return 0;
    return x * 8 < this.first || x * 8 >= this.last + SCREEN_WIDTH ? 1 : 0;
  }

  /** True when the picture line of plane B's cell row `y` does not scroll sideways. */
  private stillB(y: number): boolean {
    const line = lineOf(this.machine, 1, y);
    if (line < STATUS_ROWS * 8 || line >= SCREEN_HEIGHT) return false;
    const v = this.machine.vdp.vram;
    const at = ((this.machine.vdp.reg[13] & 0x3f) << 10) + line * 4 + 2;
    return v[at] === 0 && v[at + 1] === 0;
  }

  ready(): boolean {
    const { vdp } = this.machine;
    if (!this.on || !playLayout(this.machine) || vdp.vram[0xb000] !== 0x85 || vdp.vram[0xb001] !== 0x1f) return false;
    this.wrapped.place(vdp, this.spriteSet, this.spriteEntry);
    return true;
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const [left, right] = margins(this.viewWidth - SCREEN_WIDTH);
    const camera = this.forceConsole || left + right === 0 ? -1 : playCamera(this.machine);
    const [first, last] = cameraRange(this.machine);
    if (camera < 0 || first < 0 || first >= last || camera < first || camera > last || signed(this.machine, 0x90d0) !== 4) {
      this.on = false;
      this.waited = 0;
    } else if (!this.on && (isDark(this.machine) || ++this.waited > GROW_AFTER)) {
      this.on = true;
      this.waited = 0;
    }
    this.scene = this.on ? "play" : "console";
    // Stage 6's opening hides its first two cells behind a column of sprites, as games with column scroll do.
    this.hidden = this.machine.ram[0x9123] === OPENING_6 ? 16 : 0;
    renderer.around = this.on ? "map" : "none";
    renderer.map = this.on ? this : null;
    this.first = first;
    this.last = last;
    // Align the 512-pixel ring to world x. The renderer takes the final scroll per line.
    this.originX[0] = camera;
    this.scrollX[0] = -camera;
    if (!this.on) return renderer.setView(0, 0, 0, 0);
    return renderer.setView(left, right, 0, 0);
  }
}

export function wideView(machine: Genesis): PlanesWideView {
  return new PlanesWideView(machine);
}

// The window's column 0 and 39 borders stay outside. The score and gauges begin
// 16 pixels in, stage and lives end 16 and 24 pixels in. The jewel and
// its count end 104 from the right. The item box is centred at 168.
// Stretch only the empty runs (tile $500), never a digit, gauge or icon.
export function placeStatus(pixels: Uint32Array, row: number, width: number, left: number, edges: boolean): void {
  const from = row + left;
  const back = pixels[from + 8];
  if (!edges) {
    pixels.fill(back, row, from);
    pixels.fill(back, from + 320, row + width);
    return;
  }
  const inset = Math.round((width * 16) / 320);
  const lives = row >= 24 * width;
  const end = width - Math.round((width * (lives ? 24 : 16)) / 320);
  const start = end - (lives ? 56 : 80);
  const jewels = width - Math.round((width * 104) / 320) - 16;
  const slot = Math.round((width * 168) / 320) - 16;
  // Move the outside groups outwards first, before the slot can overwrite either.
  pixels.copyWithin(row, from, from + 8);
  pixels.copyWithin(row + width - 8, from + 312, from + 320);
  pixels.copyWithin(row + inset, from + 16, from + 144);
  pixels.copyWithin(row + start, from + (lives ? 240 : 224), from + (lives ? 296 : 304));
  pixels.copyWithin(row + jewels, from + 200, from + 216);
  pixels.copyWithin(row + slot, from + 152, from + 184);
  pixels.fill(back, row + 8, row + inset);
  pixels.fill(back, row + inset + 128, row + slot);
  pixels.fill(back, row + slot + 32, row + jewels);
  pixels.fill(back, row + jewels + 16, row + start);
  pixels.fill(back, row + end, row + width - 8);
}
