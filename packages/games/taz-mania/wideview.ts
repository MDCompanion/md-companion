// Taz-Mania's wide view: the console's picture with the scroll planes continued left and right
// (both planes through the renderer’s map source) as far as the game keeps them true, while a level is
// in play. Pure. Never writes the game's memory: it reads a few work RAM words and the chip's
// registers and scroll table, and sets the renderer's margins before each frame.
//
// Measured on the first level, 6,000 frames walking both ways: in play the chip is in the 320-wide mode
// with 64 x 32 cell planes (512 x 256 pixels), A at $C000, B at $E000, one horizontal and one vertical
// scroll value for the whole screen, and no window (the status display is sprites). Compared with the
// on-screen sighting of the same world cell nearest in time, plane A is true 12 whole cells beyond each
// edge of the view (98% or more, both directions of travel) and stale from the 13th: the game keeps the
// whole 64-cell plane centred on the view. Plane B was true 24 cells beyond the right edge and 95% or
// more to 12 beyond the left. So the margins are at most 88 pixels each side (88 never reaches a 13th
// cell).
//
// The camera: the routine at $EB78 writes plane A's scroll as minus ($FFFEA8 + $FFFE98) & $1FF
// (the second word is a shake, 0 in play); the chip shows the camera word a frame or two late, as
// the game moves at 30 steps a second. The camera routine ($F2xx) keeps x between the words at
// $FFFEBC (left end, 0) and $FFFEBE (right end of the level); past those ends the planes hold what
// the game left there (at a level's start the left margin would show a cut-off strip).
//
// The title pans its picture with the same layout and camera (limits 0 and 704); the level word
// $FFD020 is 0 there and 1 or more in a level.
//
// The view is on only while: the chip has the layout above, the level word is not 0, the camera word is
// within LAG pixels of plane A's scroll, the camera is between its limits and the margins stay inside
// them. Anything else (the title, the map between levels, the continue screen, the blank frames between
// levels) keeps the console's size, at once.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { Pieces, display, knownBuilder } from "./pieces.ts";
import { u16 } from "../shared/bytes.ts";
import { isDark } from "../shared/fog.ts";
import { wideRenderer } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The plane's width in pixels in play (64 cells). */
export const PLANE_WIDTH = 512;
/** Pixels left and right of the view in which plane A was measured true (to 12 whole cells each side). */
export const MAX_LEFT = 88;
export const MAX_RIGHT = 88;

/** Work RAM offsets of the camera's world x and the shake added to it (words). */
export const CAMERA_X = 0xfea8;
export const SHAKE_X = 0xfe98;
/** Work RAM offsets of the camera routine's limits on x (signed words): left end, right end. */
export const CAMERA_LIMIT_LEFT = 0xfebc;
export const CAMERA_LIMIT_RIGHT = 0xfebe;
/** Work RAM offset of the level number (a word): 0 on the title, whose panning picture uses the same layout and camera; 1 in the first level. */
export const LEVEL = 0xd020;
/** Pixels the chip's scroll may trail the camera word by (measured up to 13: two steps of the game). */
export const LAG = 16;
/** The size grows at a dark frame, or after this many frames of play in a row. */
export const GROW_AFTER = 60;

/** True when the chip has the layout of play: 320 wide, 64 x 32 planes, A $C000, B $E000, whole-screen scroll, no window. */
export function playLayout(machine: Genesis): boolean {
  const r = machine.vdp.reg;
  const noWindow = r[17] === 0 && ((r[18] & 0x1f) === 0 || ((r[18] & 0x80) !== 0 && (r[18] & 0x1f) >= SCREEN_HEIGHT / 8));
  return (r[12] & 0x81) === 0x81 && (r[16] & 0x33) === 0x01 && (r[11] & 7) === 0 && (r[2] & 0x38) === 0x30 && (r[4] & 7) === 7 && noWindow;
}

/** Plane A's x at the picture's left edge, from the chip's scroll table (one value for the screen). */
export function planeAX(machine: Genesis): number {
  const vdp = machine.vdp;
  const at = (vdp.reg[13] & 0x3f) << 10;
  return -((vdp.vram[at & 0xffff] << 8) | vdp.vram[(at + 1) & 0xffff]) & (PLANE_WIDTH - 1);
}

const signed = (machine: Genesis, at: number): number => (((machine.ram[at] << 8) | machine.ram[at + 1]) << 16) >> 16;

/** The camera's range [left end, right end] in the current level, from the camera routine's limits. */
export function cameraRange(machine: Genesis): [number, number] {
  return [signed(machine, CAMERA_LIMIT_LEFT), signed(machine, CAMERA_LIMIT_RIGHT)];
}

/** The world x the chip shows at the picture's left edge when a level is in play; else -1. */
export function playCamera(machine: Genesis): number {
  if (!playLayout(machine) || signed(machine, LEVEL) <= 0) return -1;
  const x = signed(machine, CAMERA_X) + signed(machine, SHAKE_X);
  const [first, last] = cameraRange(machine);
  if (first < 0 || last <= first || x < first || x > last) return -1;
  const d = ((x - planeAX(machine) + PLANE_WIDTH / 2) & (PLANE_WIDTH - 1)) - PLANE_WIDTH / 2;
  if (Math.abs(d) > LAG) return -1;
  return x - d;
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

export class PlanesWideView implements WideViewRules {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = true;
  // The display prefix and both clipping loops are specific to this build.
  readonly movesPanels: boolean;
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  readonly coverRgb = new Uint8Array(3);
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(320);
  primary = 0;
  maskLeft = 0;
  parkedY = -1;
  cover() {
    return 0;
  }

  private pieces: Pieces;
  extraCount = 0;
  get extraEntry() {
    return this.pieces.entries;
  }
  // With origins and scroll references zero the renderer supplies the chip's
  // scroll directly. Wrap both planes on the 64 by 32 grid.
  tile(layer: number, x: number, y: number) {
    return u16(this.machine.vdp.vram, (layer ? 0xe000 : 0xc000) + ((y & 31) * 64 + (x & 63)) * 2);
  }
  ready() {
    const shown = display(
      this.machine,
      wideRenderer(this.machine)!.outWidth,
      this.movesPanels && this.panelsAtEdges,
      this.spriteSet,
      this.spriteEntry,
    );
    this.extraCount = this.pieces.collect(this.machine.frame, shown);
    return this.on && playLayout(this.machine);
  }
  forceConsole = false;
  scene = "console";
  private on = false;
  private waited = 0;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.movesPanels = knownBuilder(machine.rom);
    this.pieces = new Pieces(machine);
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const [left, right] = margins(this.viewWidth - SCREEN_WIDTH);
    const camera = this.forceConsole || left + right === 0 ? -1 : playCamera(this.machine);
    const [first, last] = cameraRange(this.machine);
    if (camera < 0 || camera - left < first || camera + right > last) {
      // Not in play, not sure, or too near an end of the level: the console's picture at once.
      this.on = false;
      this.waited = 0;
    } else if (!this.on && (isDark(this.machine) || ++this.waited > GROW_AFTER)) {
      this.on = true;
      this.waited = 0;
    }
    this.scene = this.on ? "play" : "console";
    renderer.map = this;
    renderer.around = this.on ? "map" : "none";
    if (!this.on) return renderer.setView(0, 0, 0, 0);
    return renderer.setView(left, right, 0, 0);
  }
}

export function wideView(machine: Genesis): PlanesWideView {
  return new PlanesWideView(machine);
}
