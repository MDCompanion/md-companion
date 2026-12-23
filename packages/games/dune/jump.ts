// Dune's camera jump: a tap on the map panel, the radar box or the wide margin moves the
// battlefield's view there at once. It writes the game's memory, and only this way:
//   - only when the player taps (the panel asks; the player applies it between two frames);
//   - everything the game keeps in step with the camera, as measured on the running game: the
//     master $E3EC/$E3EE and its copy $E3BE/$E3C0, the four scroll words $E3B6, $E3B8 ((-x) & $3FF)
//     and $E3BA, $E3BC (y & $3FF), and both planes' name tables (64 by 32 cells from (x >> 3) - 11,
//     (y >> 3) - 1, each the cell wideview.ts's cellEntry gives, the same function the wide view's
//     check holds equal to what the game draws). The target is held to the master's limits
//     ($E3FC-$E402), one short of the greatest as the game itself stops;
//   - only on the battlefield in play: the layout of play, the screen lit, both planes on the
//     console's picture equal to the grid (so not a building's menu, a briefing, a map between
//     missions or any other screen, which were not tested), the limits sane, and the
//     processor between two passes of the game's work, so no scroll of the game's is half done:
//     at a frame's end while it waits in the game's own wait loop ($0FDA-$0FDE), or, where the
//     game's work runs past every frame's end (later missions) and so never waits, inside the
//     frame when its main loop reaches the pacer that would call that wait ($4668). Otherwise it
//     is refused (or, for the last, waits a few frames) and the panel says why.
// The vertical interrupt that begins a frame sends the scroll words to the chip itself; the planes
// are drawn for the new place only once the scroll the chip shows will be the new one.
// Pure: Node and the browser.

import type { Genesis } from "../../machine/src/genesis.ts";
import { GRACE, cellEntry, contradictions, picturesKnown, playLayout } from "./wideview.ts";
import { isDark } from "../shared/fog.ts";
import { u16 as word } from "../shared/bytes.ts";

export const MASTER_X = 0xe3ec;
export const MASTER_Y = 0xe3ee;
export const COPY_X = 0xe3be;
export const COPY_Y = 0xe3c0;
export const HSCROLL = [0xe3b6, 0xe3b8] as const;
export const VSCROLL = [0xe3ba, 0xe3bc] as const;
/** The master's limits: least y, greatest y, least x, greatest x. */
export const LIMITS = 0xe3fc;
/** The game's wait for the next frame: `cmp.w ($FFE006).w,d0; beq.s` at $0FDA-$0FDE (the routine at $0FD4). */
export const WAIT_FIRST = 0x0fda;
export const WAIT_LAST = 0x0fde;
/** The routine's bytes there, checked so another cartridge's code is never taken for the wait. */
const WAIT_BYTES = [0x30, 0x38, 0xe0, 0x06, 0xb0, 0x78, 0xe0, 0x06, 0x67, 0xfa];
const WAIT_AT = 0x0fd6;
/**
 * The main loop's pacer (called once a pass, from $12562): it calls the wait at $0FD4 only when
 * the frame counter $E006 equals $E008, so on a busy mission it never
 * waits. Its entry is the same point in the program as the wait, without the waiting.
 */
export const PACER = 0x4668;
const PACER_BYTES = [0x30, 0x38, 0xe0, 0x08, 0xb0, 0x78, 0xe0, 0x06, 0x66, 0x04, 0x4e, 0xb8, 0x0f, 0xd4];
/** The frame counter the vertical interrupt moves. */
export const FRAMES = 0xe006;
/** The console's picture, in pixels. */
export const SCREEN_W = 320;
export const SCREEN_H = 224;
/** World pixels of the grid's side (64 squares of 32). */
const GRID_PIXELS = 64 * 32;

/** Writes a big-endian word. */
export const put = (mem: Uint8Array, at: number, v: number) => {
  mem[at] = (v >> 8) & 0xff;
  mem[at + 1] = v & 0xff;
};

/** True when this cartridge has the game's wait loop where WAIT_FIRST says. */
const hasWait = (rom: Uint8Array) =>
  WAIT_BYTES.every((b, i) => rom[WAIT_AT + i] === b) && PACER_BYTES.every((b, i) => rom[PACER + i] === b);

export interface CameraLimits {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** The master's limits, or null when they are not a battlefield's (not set, or outside the grid). */
export function cameraLimits(ram: Uint8Array): CameraLimits | null {
  const minY = word(ram, LIMITS),
    maxY = word(ram, LIMITS + 2),
    minX = word(ram, LIMITS + 4),
    maxX = word(ram, LIMITS + 6);
  if (minX > maxX || minY > maxY || maxX > GRID_PIXELS - SCREEN_W || maxY > GRID_PIXELS - SCREEN_H) return null;
  if (maxX === 0 && maxY === 0) return null;
  return { minX, maxX, minY, maxY };
}

/**
 * The camera (the world pixel of the screen's top left) that puts world pixel (x, y) in the
 * middle of the console's picture, held to the limits as the game holds it (one short of the
 * greatest).
 */
export function cameraFor(limits: CameraLimits, x: number, y: number): { x: number; y: number } {
  const hold = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(Math.max(lo, hi - 1), Math.round(v)));
  return { x: hold(x - SCREEN_W / 2, limits.minX, limits.maxX), y: hold(y - SCREEN_H / 2, limits.minY, limits.maxY) };
}

/** True while the processor is in the game's wait for the next frame (and this cartridge has that wait there). */
export function waitingForFrame(machine: Genesis): boolean {
  const pc = machine.cpu.pc;
  return pc >= WAIT_FIRST && pc <= WAIT_LAST && hasWait(machine.rom);
}

/** Why a jump may not be made now (for the panel's note), or null when it may. Reads only. */
export function jumpRefusal(machine: Genesis): string | null {
  if (!picturesKnown(machine.rom) || !hasWait(machine.rom)) return "Not on this cartridge.";
  if (isDark(machine)) return "Not now: the screen is dark.";
  if (!playLayout(machine)) return "Not now: only on the battlefield.";
  if (!cameraLimits(machine.ram)) return "Not now: only on the battlefield.";
  const x = word(machine.ram, COPY_X),
    y = word(machine.ram, COPY_Y);
  if (contradictions(machine, x, y, GRACE) > GRACE) return "Not now: only on the battlefield.";
  return null;
}

/**
 * Moves the camera at once so world pixel (x, y) is in the middle of the picture, with every
 * write listed at the top of this file. Call only between two frames, after `jumpRefusal` gave
 * null and while `waitingForFrame` is true. Returns the camera set.
 */
export function applyJump(machine: Genesis, x: number, y: number): { x: number; y: number } {
  const limits = cameraLimits(machine.ram);
  if (!limits) throw new Error("no camera limits");
  const cam = cameraFor(limits, x, y);
  setCamera(machine, cam.x, cam.y);
  return cam;
}

/** The writes themselves, for a camera already held to the limits. */
export function setCamera(machine: Genesis, x: number, y: number): void {
  setWords(machine, x, y);
  drawPlanes(machine, x, y);
}

/** The camera's eight words in work RAM. */
function setWords(machine: Genesis, x: number, y: number): void {
  const ram = machine.ram;
  put(ram, MASTER_X, x);
  put(ram, MASTER_Y, y);
  put(ram, COPY_X, x);
  put(ram, COPY_Y, y);
  const h = (0x400 - x) & 0x3ff;
  const v = y & 0x3ff;
  for (const at of HSCROLL) put(ram, at, h);
  for (const at of VSCROLL) put(ram, at, v);
}

/** Both planes' name tables for camera (x, y), each cell the game's own. */
export function drawPlanes(machine: Genesis, x: number, y: number): void {
  const ram = machine.ram;
  const vdp = machine.vdp;
  const bases = [(vdp.reg[2] & 0x38) << 10, (vdp.reg[4] & 7) << 13];
  const x0 = (x >> 3) - 11;
  const y0 = (y >> 3) - 1;
  for (let layer = 0; layer < 2; layer++) {
    for (let cy = y0; cy < y0 + 32; cy++) {
      for (let cx = x0; cx < x0 + 64; cx++) {
        const e = cellEntry(machine.rom, ram, layer, cx, cy);
        const at = bases[layer] + (((cy & 31) * 64 + (cx & 63)) << 1);
        vdp.vram[at] = e >> 8;
        vdp.vram[at + 1] = e & 0xff;
      }
    }
  }
}

const passHooks = new WeakMap<Genesis, Set<(machine: Genesis) => void>>();

/** Calls `fn` once, the next time the game's main loop reaches its pacer (inside a frame). */
export function atNextPass(machine: Genesis, fn: (machine: Genesis) => void): void {
  let fns = passHooks.get(machine);
  if (!fns) {
    const set = (fns = new Set());
    passHooks.set(machine, set);
    machine.onExec(PACER, (m) => {
      const now = [...set];
      set.clear();
      for (const f of now) f(m);
    });
  }
  fns.add(fn);
}

/**
 * A jump made at the pacer, inside a frame: the words now; the planes now too if this frame's
 * vertical interrupt has not yet sent the scroll (the frame counter is still `frames`, read before
 * the frame), else not until the frame has ended, so the rest of this frame shows the old place
 * whole. True when the planes are still to draw (`drawPlanes` with the copy, before the next frame).
 */
export function jumpAtPass(machine: Genesis, x: number, y: number, frames: number): boolean {
  const cam = cameraFor(cameraLimits(machine.ram)!, x, y);
  setWords(machine, cam.x, cam.y);
  if (word(machine.ram, FRAMES) !== frames) return true;
  drawPlanes(machine, cam.x, cam.y);
  return false;
}

/** Draws the planes a jump inside the last frame left to draw, for the camera the game now has. */
export function finishJump(machine: Genesis): void {
  drawPlanes(machine, word(machine.ram, COPY_X), word(machine.ram, COPY_Y));
}

/** A jump asked for and not yet made gives up after this many frames of no safe moment. */
export const JUMP_PATIENCE = 30;

/**
 * The jump the player asked for, waiting for a safe moment between frames: `ask` from the panel's
 * tap, `between` once a frame from the player just before the frame runs. `note` says what became
 * of the last one, for the panel.
 */
export class CameraJumper {
  private pending: { x: number; y: number; waited: number; frames: number; planes: boolean } | null = null;
  note = "";
  /** Jumps made (for tests and the panel). */
  made = 0;

  /** A tap at world pixel (x, y). A newer tap replaces one not yet made. */
  ask(x: number, y: number): void {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    this.pending = { x, y, waited: 0, frames: 0, planes: false };
  }

  get waiting(): boolean {
    return this.pending !== null;
  }

  cancel(): void {
    this.pending = null;
  }

  /** Between two frames: makes the jump asked for when it may, says why not when it may not. */
  between(machine: Genesis): void {
    const p = this.pending;
    if (!p) return;
    if (p.planes) {
      finishJump(machine);
      this.done();
      return;
    }
    const refused = jumpRefusal(machine);
    if (refused) {
      this.pending = null;
      this.note = refused;
      return;
    }
    if (!waitingForFrame(machine)) {
      if (++p.waited > JUMP_PATIENCE) {
        this.pending = null;
        this.note = "Not now: the game is busy. Tap again.";
        return;
      }
      p.frames = word(machine.ram, FRAMES);
      atNextPass(machine, this.atPass);
      return;
    }
    applyJump(machine, p.x, p.y);
    this.done();
  }

  private done(): void {
    this.pending = null;
    this.made++;
    this.note = "";
  }

  private readonly atPass = (machine: Genesis): void => {
    const p = this.pending;
    if (!p || p.planes || jumpRefusal(machine)) return;
    if (jumpAtPass(machine, p.x, p.y, p.frames)) p.planes = true;
    else this.done();
  };
}
