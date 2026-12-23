// Crack Down's wide view: in play, the whole act drawn round the game's own window through the
// renderer's "map" source, read from plane B itself. It
// reads the chip's registers, scroll and plane B, and two camera words to cross-check them.
//
// In play the chip is in the 320-wide mode with
// 64 x 32 cell planes, plane B at $C000 (the act), plane A at $E000 (the right-hand panel), whole
// screen scroll, and the window plane on the top 11 rows (status and the small map). Plane B shows
// through a 150 by 136 opening at the lower left. The game keeps the whole act (512 by 256 pixels)
// in plane B and does not rewrite it while the camera moves (only on a death, when it is cleared
// and drawn again the same). The camera words $FFE024 (x) and $FFE026 (y, 0 to 120) agree with
// the chip: plane B's top-left on screen is world (x, y - 88), sometimes a frame apart.
//
// So the world is plane B, unwrapped: x from the scroll as it is (0 to 511), y from the scroll
// taken between -128 and 127 (the screen's top is 88 lines above the opening). The console's
// picture is drawn by the unchanged console path, so the opening, the status rows and the right
// panel are preserved. With enough width the complete radar strip can sit
// at the top left instead. Targets and pickups outside the opening come from
// their records. Resting guards keep their recorded pose. Shots are left alone.
//
// The margins: their sum is fixed for a wish, so the picture's size never changes while the camera
// moves; they are split so the act sits in the middle of the bigger picture where it fits, while
// the console's picture always stays whole inside it. On only while the chip has the layout above
// and the scroll agrees with the camera words (within LAG pixels); the attract demo shares the play layout.

import { guards } from "./guards.ts";
import { itemPieces, single } from "./sites.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import type { WideViewRules } from "../../machine/src/game.ts";
import { isDark } from "../shared/fog.ts";
import { wideRenderer } from "../../wideview/render.ts";
import type { MapSource } from "../../wideview/render.ts";

const SCREEN_WIDTH = 320;
const SCREEN_HEIGHT = 224;
/** The act: plane B, 64 by 32 cells. */
export const ACT_CELLS_X = 64;
export const ACT_CELLS_Y = 32;
export const ACT_WIDTH = ACT_CELLS_X * 8;
export const ACT_HEIGHT = ACT_CELLS_Y * 8;
/** Rows of 8 lines at the top that the window plane covers in play. */
export const STATUS_ROWS = 11;
/** Work RAM offsets of the camera words (x, then y). */
export const CAMERA_X = 0xe024;
export const CAMERA_Y = 0xe026;
/** Pixels the chip's scroll may differ from the camera words by (it is sometimes a frame behind). */
export const LAG = 4;
/** The size grows at a dark frame, or after this many frames of play in a row. */
export const GROW_AFTER = 60;

/** True when the chip has the layout of play: 320 wide, 64 x 32 planes, A $E000, B $C000, whole-screen scroll, an 11-row window at the top. */
export function playLayout(machine: Genesis): boolean {
  const r = machine.vdp.reg;
  return (
    (r[1] & 0x40) !== 0 &&
    (r[12] & 0x81) === 0x81 &&
    r[16] === 0x01 &&
    (r[11] & 7) === 0 &&
    (r[2] & 0x38) === 0x38 &&
    (r[4] & 7) === 6 &&
    r[17] === 0 &&
    r[18] === STATUS_ROWS
  );
}

/** The world pixel plane B shows at the top-left of the console's picture, from the chip's scroll: [x, y]. */
export function chipOrigin(machine: Genesis): [number, number] {
  const vdp = machine.vdp;
  const at = ((vdp.reg[13] & 0x3f) << 10) + 2;
  const h = (vdp.vram[at & 0xffff] << 8) | vdp.vram[(at + 1) & 0xffff];
  const x = -h & (ACT_WIDTH - 1);
  const v = vdp.vsram[1] & (ACT_HEIGHT - 1);
  return [x, v >= ACT_HEIGHT / 2 ? v - ACT_HEIGHT : v];
}

/** In play, with the scroll agreeing with the camera words. */
export function inPlay(machine: Genesis): boolean {
  if (!playLayout(machine)) return false;
  const ram = machine.ram;
  const camX = (ram[CAMERA_X] << 8) | ram[CAMERA_X + 1];
  const camY = (ram[CAMERA_Y] << 8) | ram[CAMERA_Y + 1];
  if (camX > ACT_WIDTH || camY > ACT_HEIGHT) return false;
  const [x, y] = chipOrigin(machine);
  return Math.abs(x - camX) <= LAG && Math.abs(y - (camY - STATUS_ROWS * 8)) <= LAG;
}

/**
 * The margin before the console's picture, on one axis: the act in the middle of `view` pixels,
 * moved as little as needed to keep the console's `screen` pixels whole. `origin` is the world
 * pixel at the console's first column (or row), `act` the act's size.
 */
export function placeAct(view: number, screen: number, act: number, origin: number): number {
  const spare = Math.max(0, view - screen);
  return Math.max(0, Math.min(spare, Math.round((view - act) / 2) + origin));
}

export class CrackDownWideView implements WideViewRules, MapSource {
  viewWidth = SCREEN_WIDTH;
  viewHeight = SCREEN_HEIGHT;
  panelsAtEdges = true;
  readonly movesPanels = true;
  topPanel = 0;
  readonly topPanelSplit = SCREEN_WIDTH;
  topPanelInMiddle = false;
  extraCount = 0;
  readonly extraEntry = new Int16Array((32 + (0x4e00 - 0x3040) / 32) * 4);
  forceConsole = false;
  scene = "console";
  readonly originX = new Int32Array(2);
  readonly originY = new Int32Array(2);
  readonly scrollX = new Int32Array(2);
  readonly scrollY = new Int32Array(2);
  primary = 1;
  /** Colour 1: outside the act. */
  readonly coverRgb = new Uint8Array([0, 0, 0, 0, 0, 0]);
  maskLeft = 0;
  parkedY = -1;
  readonly spriteSet = new Uint8Array(80);
  readonly spriteEntry = new Int16Array(80 * 4);
  private on = false;
  private waited = 0;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
  }

  ready(): boolean {
    this.spriteSet.fill(0);
    this.extraCount = 0;
    if (!this.on) return false;
    const m = this.machine;
    // Status sprites must stay on the strip. Keep the game's own copy
    // there, but leave it out of the newly exposed map spans.
    const v = m.vdp.vram,
      table = (m.vdp.reg[5] & 126) << 9;
    for (let i = 0, n = 0; n < 80; n++) {
      const p = table + 8 * i;
      const y = (((v[p] << 8) | v[p + 1]) & 511) - 128;
      if ((this.topPanel && !this.topPanelInMiddle && y < 88) || (v[p + 4] === 255 && v[p + 5] === 255)) {
        this.spriteSet[i] = 1;
        this.spriteEntry[4 * i + 1] = -4096;
      }
      i = v[p + 3] & 127;
      if (!i || i >= 80) break;
    }
    if (single(m.ram)) {
      const [cx, cy] = chipOrigin(m);
      const add = (x: number, y: number, attr: number) => {
        // Never duplicate a piece crossing the original opening.
        if (x + 16 > 0 && x < 152 && y + 16 > 88 && y < 224) return;
        this.extraEntry.set([x, y, 5, attr], 4 * this.extraCount++);
      };
      for (const a of guards(m.ram, m.rom)) if (a.dormant) add(a.x - cx, a.y - cy, a.attr);
      for (const { x, y, attr } of itemPieces(m.ram, m.rom, cx, cy + 88)) add(x, y, attr);
    }
    return true;
  }

  /** Plane B's entry for a cell of the act; plane A (the panel) is left empty round the picture. */
  tile(layer: number, cellX: number, cellY: number): number {
    if (layer !== 1 || cellX < 0 || cellY < 0 || cellX >= ACT_CELLS_X || cellY >= ACT_CELLS_Y) return 0;
    const vdp = this.machine.vdp;
    const at = (((vdp.reg[4] & 7) << 13) + ((cellY * ACT_CELLS_X + cellX) << 1)) & 0xffff;
    return (vdp.vram[at] << 8) | vdp.vram[(at + 1) & 0xffff];
  }

  cover(cellX: number, cellY: number): number {
    return cellX < 0 || cellY < 0 || cellX >= ACT_CELLS_X || cellY >= ACT_CELLS_Y ? 1 : 0;
  }

  beforeFrame(): boolean {
    const renderer = wideRenderer(this.machine);
    if (!renderer) return false;
    const want = !this.forceConsole && (this.viewWidth > SCREEN_WIDTH || this.viewHeight > SCREEN_HEIGHT);
    if (!want || !inPlay(this.machine)) {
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
    const [x, y] = chipOrigin(this.machine);
    const vdp = this.machine.vdp;
    // Each layer with its own scroll, so the renderer finds it where it is (plane A is empty round the picture anyway).
    const table = (vdp.reg[13] & 0x3f) << 10;
    for (let layer = 0; layer < 2; layer++) {
      const at = table + layer * 2;
      this.originX[layer] = x;
      this.originY[layer] = y;
      this.scrollX[layer] = (vdp.vram[at & 0xffff] << 8) | vdp.vram[(at + 1) & 0xffff];
      this.scrollY[layer] = vdp.vsram[layer];
    }
    const w = Math.max(0, this.viewWidth - SCREEN_WIDTH);
    const h = Math.max(0, this.viewHeight - SCREEN_HEIGHT);
    // At 400 wide and up the full strip fits clear of the tab column.
    // Keep both side margins nonempty for the renderer.
    const room = w >= 80 && single(this.machine.ram);
    // Otherwise the strip stays in the middle, as the console has it, moved down only by what a
    // big zoom cuts off the top of the picture.
    this.topPanelInMiddle = !(this.panelsAtEdges && room);
    this.topPanel = single(this.machine.ram) ? 88 : 0;
    const left = placeAct(this.viewWidth, SCREEN_WIDTH, ACT_WIDTH, x);
    const top = placeAct(this.viewHeight, SCREEN_HEIGHT, ACT_HEIGHT, y);
    // Both settings keep the playfield still and leave space for the tabs at the right.
    if (room) {
      const gutter = Math.max(Math.floor(this.viewWidth / 10), Math.floor((this.viewWidth - ACT_WIDTH) / 2));
      const l = Math.min(w - gutter, Math.max(1, left));
      const t = Math.max(0, Math.min(h, Math.round((this.viewHeight - ACT_HEIGHT + 88) / 2) + y));
      return renderer.setView(l, w - l, t, h - t);
    }
    return renderer.setView(left, w - left, top, h - top);
  }
}

export function wideView(machine: Genesis): CrackDownWideView {
  return new CrackDownWideView(machine);
}
