// Shinobi III's wide view: the console's picture with the scroll planes continued left and right
// (both through the renderer's map source) as far as the game keeps them true, while a round is
// in play. Pure. Never writes the game's memory: it reads work RAM and the chip's
// registers and scroll table, and sets the renderer's margins before each frame.
//
// Measured on the running game: in play the chip is in the 320-wide mode with 64 x 64 cell planes
// (512 x 512 pixels), A at $C000, B at $E000, horizontal scroll per 8 lines, one vertical scroll
// value; the window is the top 3 rows (the status display). The game streams plane A's columns 9
// and 10 cells beyond the view's right edge while the camera moves right, and 11 to 14 beyond its
// left edge while it moves left. Checked against what the console later showed when those cells
// came into view: plane A is true 10 whole cells (80 pixels) left of the view and 8 (64 pixels)
// right of it, in both directions of travel and while the camera also moved up and down; past that
// it is stale. Plane B held true cells as far as was checked (24 cells each side).
//
// So the margins are at most 80 pixels left and 64 right, whatever the wish; their sum is fixed for
// a wish. Use the planes as a map source to move the three window rows to
// opposite corners while preserving every band's scroll. Nothing above or below.
//
// The ordinary view is on only while: work RAM $FF0066 (the game's copy of the window's height) is 3, the
// chip has the layout above, every line of plane A below the status display has the same scroll,
// and that scroll is within 4 pixels of the camera word $FFE018 (equal on all but the frame of a
// turn, when the chip trails it). A camera nearer
// the world's left end than the left margin would show the plane's far side, so the view stays at
// the console's size there. The exceptions are the repeating horseback and surf layouts
// below. The pause window and unknown layouts keep the console's size.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { u16 } from "../shared/bytes.ts";
import { isDark } from "../shared/fog.ts";
import { wideRenderer } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The plane's width in pixels in play (64 cells). */
export const PLANE_WIDTH = 512;
/** Pixels left and right of the view in which plane A was measured true (10 and 8 whole cells). */
export const MAX_LEFT = 80;
export const MAX_RIGHT = 64;
/** Rows of 8 lines at the top that the window (the status display) covers in play. */
export const STATUS_ROWS = 3;

/** Work RAM offset of the game's copy of the window's height: 3 in play, more while paused. */
export const WINDOW_ROWS = 0x0066;
/** Work RAM offset of the camera's x as the chip shows it (a word). */
export const CAMERA_X = 0xe018;
/** Pixels the chip's scroll may trail the camera word by (it trails by 1 or 2 on a turn). */
export const LAG = 4;
/** The size grows at a dark frame, or after this many frames of play in a row. */
export const GROW_AFTER = 60;

/** True when the chip has the layout of play: 320 wide, 64 x 64 planes, A $C000, B $E000, scroll per 8 lines, a 3-row window at the top. */
export function playLayout(machine: Genesis): boolean {
  const r = machine.vdp.reg;
  return (
    (r[12] & 0x81) === 0x81 && r[16] === 0x11 && (r[11] & 7) === 2 && (r[2] & 0x38) === 0x30 && (r[4] & 7) === 7 && r[18] === STATUS_ROWS
  );
}

/** Plane A's x at the picture's left edge on screen row `row` (of 8 lines), from the chip's scroll table. */
export function planeAX(machine: Genesis, row: number): number {
  const vdp = machine.vdp;
  const at = ((vdp.reg[13] & 0x3f) << 10) + row * 32;
  return -((vdp.vram[at & 0xffff] << 8) | vdp.vram[(at + 1) & 0xffff]) & (PLANE_WIDTH - 1);
}

/** The world x the chip shows at the picture's left edge when a round is in play and plane A is scrolled as one; else -1. */
export function playCamera(machine: Genesis): number {
  const ram = machine.ram;
  if (ram[WINDOW_ROWS] !== STATUS_ROWS || !playLayout(machine)) return -1;
  const x = (ram[CAMERA_X] << 8) | ram[CAMERA_X + 1];
  const chip = planeAX(machine, STATUS_ROWS);
  for (let row = STATUS_ROWS + 1; row < SCREEN_HEIGHT / 8; row++) if (planeAX(machine, row) !== chip) return -1;
  // The chip shows the camera a frame late when it turns round: allow LAG pixels either way.
  const d = ((x - chip + PLANE_WIDTH / 2) & (PLANE_WIDTH - 1)) - PLANE_WIDTH / 2;
  if (Math.abs(d) > LAG) return -1;
  return Math.max(0, x - d);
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

// The full tables repeat on horseback and on the surfboard. Each scene
// has its own vertical offsets and rows where the scroll can change.
export function bands(m: Genesis): boolean {
  const ride = m.ram[0x37a6] === 1;
  if ((!ride && m.ram[0x37a6] !== 3) || m.ram[0x37a8] !== 0 || m.ram[WINDOW_ROWS] !== 3 || !playLayout(m)) return false;
  if (m.vdp.vsram[0] !== 0 || m.vdp.vsram[1] !== (ride ? 0 : 32)) return false;
  for (let y = 1; y < 28; y++) {
    if (ride ? y === 17 : y === 14 || y === 22) continue;
    if (planeAX(m, y) !== planeAX(m, y - 1)) return false;
  }
  return true;
}

export class PlanesWideView implements WideViewRules {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = true;
  readonly movesPanels = true;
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

  topPanel = 0;
  // Column 17 is the spacer between the eight life cells and the next icon: the meter's outline
  // ends at pixel 135 at any health, the weapon icon's red frame starts at 144. With the ends each
  // part closes as the panel's left edge does (1 white, 7 grey), the spacer becoming the LIFE end.
  readonly topPanelSplit = 18 * 8;
  readonly topPanelEnds = 8;
  tile(layer: number, x: number, y: number) {
    return u16(this.machine.vdp.vram, (layer ? 0xe000 : 0xc000) + ((y & 63) * 64 + (x & 63)) * 2);
  }
  ready() {
    const v = this.machine.vdp,
      base = (v.reg[5] & 126) << 9;
    // Too little room for both closed ends: the renderer keeps the status display whole in the
    // middle, inside what the screen shows, and the masking sprites stay where the game put them.
    const fits = wideRenderer(this.machine)?.topPanelEndsFit() !== false;
    this.topPanel = this.panelsAtEdges && v.reg[18] === STATUS_ROWS ? 24 : 0;
    this.spriteSet.fill(0);
    // The leading three pairs suppress sprites over the window. Keep them on
    // the original lines but out of the gap between the halves of the bar.
    if (this.topPanel && fits)
      for (let i = 0; i < 6; i++) {
        const a = base + 8 * i;
        if (u16(v.vram, a) !== 120 || v.vram[a + 2] !== 3 || u16(v.vram, a + 4) !== 0 || u16(v.vram, a + 6) !== 1 - (i & 1)) break;
        this.spriteSet[i] = 1;
        this.spriteEntry[4 * i + 1] = -4096;
      }
    return this.on && playLayout(this.machine);
  }
  forceConsole = false;
  scene = "console";
  private on = false;
  private waited = 0;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const [left, right] = margins(this.viewWidth - SCREEN_WIDTH);
    const camera = this.forceConsole || left + right === 0 ? -1 : playCamera(this.machine);
    const strips = !this.forceConsole && left + right > 0 && bands(this.machine);
    if (!strips && camera < left) {
      // Not in play, not sure, or too near the world's left end: the console's picture at once.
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
