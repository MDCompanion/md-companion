// Dune's tap to select and command: a tap or click on the battlefield becomes the game's own
// select or order at that place. Tap one of your units: it is selected. Tap ground or an enemy with
// a unit selected: that is its order. Tap your building: its menu opens. The game decides what
// the tap means; this only puts the cursor there and presses A for one frame, through the pad.
//
// It writes the game's memory, and only this way:
//   - the cursor's two words, $BF12 (x) / $BF14 (y), in the console's screen pixels, held to the
//     cursor's own limits ($BF1A-$BF20). The game then pulls the cursor back toward the middle band
//     and scrolls the view by the same amount, so it stays over the same ground;
//   - for a tap outside the cursor's reach (the wide view's margin, or the picture's outer edge):
//     first the camera jump of jump.ts, centred on the tapped place, then on a later frame the
//     cursor and A as above;
//   - only when the player taps, only between two passes of the game's work (jump.ts: between
//     two frames in the game's own wait loop, or inside a frame at its main loop's pacer, the cursor
//     then and A on the next frame), and only on the battlefield in play (jump.ts's jumpRefusal: not in a menu, a
//     briefing or a dark screen). Otherwise it is refused with a short note and writes nothing.
// A tap on the side panel (sprites over the picture's right) is not taken; a tap on the radar box
// moves the view there (radarPlace, with menuinput.ts), as the jump of jump.ts.
// Pure: Node and the browser.

import type { SideOffsets } from "./wideview.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { buttonMask } from "../../machine/src/genesis.ts";
import {
  COPY_X,
  COPY_Y,
  FRAMES,
  JUMP_PATIENCE,
  MASTER_X,
  MASTER_Y,
  SCREEN_H,
  SCREEN_W,
  applyJump,
  atNextPass,
  cameraLimits,
  finishJump,
  jumpAtPass,
  jumpRefusal,
  put,
  waitingForFrame,
} from "./jump.ts";
import { u16 as word } from "../shared/bytes.ts";

export const CURSOR_X = 0xbf12;
export const CURSOR_Y = 0xbf14;
/** The cursor's limits: least x, least y, greatest x, greatest y (24, 24, 296, 200 in play). */
export const CURSOR_LIMITS = 0xbf1a;
/** Long: the selected unit's record ($00FF220C for the record at $220C), 0 for none. */
export const SELECTED = 0xc25c;
/**
 * The side panel's pictures and the radar box, in the console's screen pixels (x, y, width,
 * height), measured from the game's sprite buffer in play. A tap there is not taken.
 */
export const SIDE_PANEL: readonly (readonly [number, number, number, number])[] = [
  [256, 16, 48, 96],
  [240, 144, 64, 64],
];

const A = buttonMask("A");

/** The radar box (x, y, width, height) on the console's picture: the last of SIDE_PANEL. */
export const RADAR = SIDE_PANEL[1];

/**
 * The world pixel that a point of the radar box stands for, or null off the box or off the
 * battlefield. Measured in mission 1 from the cursor's dot (sprite $7A1 in the sprite buffer): the
 * box shows the camera's whole range (its least place to its greatest plus one screen), one pixel
 * of the box for 16 of the world, the dot at 240 + (cursor x - least x) / 16 and the same for y.
 * Measured on one mission, with a square range; other sizes are not checked.
 */
export function radarPlace(ram: Uint8Array, x: number, y: number): { x: number; y: number } | null {
  const [rx, ry, rw, rh] = RADAR;
  if (x < rx || x >= rx + rw || y < ry || y >= ry + rh) return null;
  const lim = cameraLimits(ram);
  if (!lim) return null;
  const spanX = lim.maxX - lim.minX + SCREEN_W,
    spanY = lim.maxY - lim.minY + SCREEN_H;
  return { x: Math.round(lim.minX + ((x - rx + 0.5) * spanX) / rw), y: Math.round(lim.minY + ((y - ry + 0.5) * spanY) / rh) };
}

export interface CursorLimits {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/** The cursor's limits, or null when they are not sane for the console's picture. */
export function cursorLimits(ram: Uint8Array): CursorLimits | null {
  const minX = word(ram, CURSOR_LIMITS),
    minY = word(ram, CURSOR_LIMITS + 2);
  const maxX = word(ram, CURSOR_LIMITS + 4),
    maxY = word(ram, CURSOR_LIMITS + 6);
  if (minX >= maxX || minY >= maxY || maxX > 320 || maxY > 224) return null;
  return { minX, minY, maxX, maxY };
}

/** True when a point of the console's picture is on the side panel or the radar box. */
export function onSidePanel(x: number, y: number, side: SideOffsets | null = null): boolean {
  if (side) {
    x -= side.dx;
    if (x >= 256 && x < 304 && y >= 16 + side.credits && y < 24 + side.credits) return true;
    if (side.selection !== null && x >= 272 && x < 304 && y >= 48 + side.selection && y < 112 + side.selection) return true;
    y -= side.radar;
    return x >= RADAR[0] && x < RADAR[0] + RADAR[2] && y >= RADAR[1] && y < RADAR[1] + RADAR[3];
  }
  return SIDE_PANEL.some(([px, py, w, h]) => x >= px && x < px + w && y >= py && y < py + h);
}

/** Why a tap may not be taken now, or null when it may. Reads only. */
export function tapRefusal(machine: Genesis): string | null {
  const refused = jumpRefusal(machine);
  if (refused) return refused;
  if (!cursorLimits(machine.ram)) return "Not now: only on the battlefield.";
  return null;
}

interface Tap {
  /** The world pixel tapped. */
  x: number;
  y: number;
  jumped: boolean;
  waited: number;
  /** The frame counter before this frame, a jump inside the frame's planes still to draw, A due. */
  frames: number;
  planes: boolean;
  press: boolean;
}

/**
 * The taps the player made, waiting for a safe moment between frames: `tap` from the click (the
 * console's screen pixels; outside 0-319 / 0-223 in the wide view's margin), `pad` once a frame
 * just before the frame runs, which makes the writes and gives the buttons to press. `note` says
 * what became of the last tap.
 */
export class TapSelector {
  private pending: Tap | null = null;
  note = "";
  /** Taps given to the game (cursor placed and A pressed), and camera jumps made for them. */
  made = 0;
  jumps = 0;

  get waiting(): boolean {
    return this.pending !== null;
  }

  /** A tap at (x, y) of the console's picture. True when it was taken (to be made between frames). A newer tap replaces one not yet made. */
  tap(machine: Genesis, x: number, y: number, side: SideOffsets | null = null): boolean {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
    const refused = tapRefusal(machine);
    if (refused) {
      this.note = refused;
      return false;
    }
    if (onSidePanel(x, y, side)) {
      this.note = "That is the side panel: use the buttons there.";
      return false;
    }
    // The world pixel tapped, from the camera the picture was drawn with.
    this.pending = {
      x: word(machine.ram, COPY_X) + Math.round(x),
      y: word(machine.ram, COPY_Y) + Math.round(y),
      jumped: false,
      waited: 0,
      frames: 0,
      planes: false,
      press: false,
    };
    this.note = "";
    return true;
  }

  cancel(): void {
    this.pending = null;
  }

  /** Between two frames: the writes for the tap waiting, when they may be made; the buttons to press this frame. */
  pad(machine: Genesis): number {
    const p = this.pending;
    if (!p) return 0;
    if (p.press) {
      this.pending = null;
      this.made++;
      return A;
    }
    if (p.planes) {
      finishJump(machine);
      p.planes = false;
      return 0;
    }
    const refused = tapRefusal(machine);
    if (refused) {
      this.pending = null;
      this.note = refused;
      return 0;
    }
    if (!waitingForFrame(machine)) {
      if (++p.waited > JUMP_PATIENCE) {
        this.pending = null;
        this.note = "Not now: the game is busy. Tap again.";
        return 0;
      }
      p.frames = word(machine.ram, FRAMES);
      atNextPass(machine, this.atPass);
      return 0;
    }
    if (!this.place(machine, p, null)) return 0;
    this.pending = null;
    this.made++;
    return A;
  }

  private readonly atPass = (machine: Genesis): void => {
    const p = this.pending;
    if (!p || p.press || p.planes || tapRefusal(machine)) return;
    if (this.place(machine, p, p.frames)) p.press = true;
  };

  /**
   * The writes for the tap: out of the cursor's reach the jump first (between frames when `frames`
   * is null, else inside one, `jumpAtPass`); otherwise the cursor. True when the cursor is placed.
   */
  private place(machine: Genesis, p: Tap, frames: number | null): boolean {
    const ram = machine.ram;
    const lim = cursorLimits(ram)!;
    let sx = p.x - word(ram, MASTER_X);
    let sy = p.y - word(ram, MASTER_Y);
    const reachable = sx >= lim.minX && sx <= lim.maxX && sy >= lim.minY && sy <= lim.maxY;
    if (!reachable && !p.jumped) {
      // Out of the cursor's reach: bring the place onto the picture first; the cursor next frame.
      if (frames === null) applyJump(machine, p.x, p.y);
      else p.planes = jumpAtPass(machine, p.x, p.y, frames);
      p.jumped = true;
      p.waited = 0;
      this.jumps++;
      return false;
    }
    // At the mission's edge the camera cannot bring it nearer: the cursor's nearest place.
    sx = Math.max(lim.minX, Math.min(lim.maxX, sx));
    sy = Math.max(lim.minY, Math.min(lim.maxY, sy));
    put(ram, CURSOR_X, sx);
    put(ram, CURSOR_Y, sy);
    return true;
  }
}
