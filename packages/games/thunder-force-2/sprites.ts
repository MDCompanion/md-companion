// Thunder Force II: the sprites round the console's picture, at the places the game works out for
// them before it cuts them to the console's screen.
//
// Read from the ROM and watched running (US addresses; the Japanese "MD" release holds the same
// code 6 bytes earlier):
//   Once a turn the game builds a list of 80 sprites at $FF9400 (y, size and link, tile word, x):
//   the ship and its shield, 22 of the player's shots and Claws, 16 enemy bullets, then 40 for
//   enemies, pick-ups and explosions. $5936 sends the list to the chip in the next vertical blank.
//   The enemy part comes from the records at $FF8A00, through $50CA (top view) or $5198 (side view):
//   an object of one sprite is put at x = 1 when its x leaves 1-$1FF. A larger one goes through
//   $524E, a sprite for every 4 by 4 cells, and each piece past x $1C0 (the console's right edge),
//   left of the chip's range or outside y 0-$1FF gets x = 1 or y = 0.
// So every enemy sprite has its number in the list, its tiles and its colours, and only the place is
// lost. The hooks take the place from the same registers and records at the moment the game writes
// the sprite, and the margins draw it there, in the game's own order.

import type { Genesis } from "../../machine/src/genesis.ts";
import { s16, u16 } from "../shared/bytes.ts";
import { GroundEnemies } from "./ground.ts";

/** The sprite list in work RAM, and how many sprites it holds. */
export const LIST = 0x9400;
export const LIST_SPRITES = 80;
/** The shield's sprite. Without a shield it is a mask at x 0, for the lines of the status bar only: not for the margins. */
export const MASK = 1;
export const OUT_OF_SIGHT = 0x4000;
/** Where the chip has its copy of the list. */
export const SPRITE_TABLE = 0xa800;
/** The instructions watched, in the US release. */
export const BUILD_START = [0x50ca, 0x5198] as const;
export const SINGLE_DONE = [0x516e, 0x5224] as const;
export const PIECE_DONE = 0x5348;
export const LIST_SENT = 0x5936;
/** The first bytes at each watched place, to know the release by: the same code, `shift` bytes on. */
const SIGNS: readonly (readonly [number, readonly number[]])[] = [
  [0x50ca, [0x20, 0x7c, 0x00, 0xff, 0x8a, 0x00, 0x22, 0x7c, 0x00, 0xff, 0x95, 0x40]],
  [0x5198, [0x20, 0x7c, 0x00, 0xff, 0x8a, 0x00, 0x22, 0x7c, 0x00, 0xff, 0x95, 0x40]],
  [0x516e, [0x32, 0xc0, 0x53, 0x46, 0x52, 0x68, 0x00, 0x08]],
  [0x5224, [0x32, 0xc0, 0x53, 0x46, 0x52, 0x68, 0x00, 0x08]],
  [0x5348, [0x50, 0x89, 0x53, 0x46, 0x52, 0x45, 0x51, 0xc8]],
  [0x5936, [0x32, 0x3c, 0xa8, 0x00, 0x61, 0x00]],
];

const ADDR_MODE = 0x9a38;
const ADDR_CAM_AY = 0x99a0;
/** A several-piece object's width and height in pixels, as the builder keeps them. */
const ADDR_WIDTH = 0x97c0;
const ADDR_HEIGHT = 0x97c2;

/** Where the watched code lies in this ROM, counted from the US release, or null when it is not there. */
export function codeShift(rom: Uint8Array): number | null {
  for (const shift of [0, -6]) {
    if (SIGNS.every(([at, bytes]) => bytes.every((b, i) => rom[at + shift + i] === b))) return shift;
  }
  return null;
}

/**
 * Pixels from an object's corner to piece `n` of a row or column. A mirrored object (`flipped`) is
 * filled from its far side, and its last, narrower piece starts at the corner.
 */
export function pieceOffset(n: number, left: number, size: number, flipped: boolean): number {
  if (!flipped) return n * 32;
  return left === 0 ? 0 : size - left * 32;
}

export class FieldSprites {
  /** The list on show, by sprite number: x and y from the picture's corner, size, tile word. */
  readonly place = new Int16Array(LIST_SPRITES * 4);
  /** By sprite number: 0 = an empty place in the list, 1 = where the chip has it, 2 = the chip's place is not the true one. */
  readonly state = new Uint8Array(LIST_SPRITES);
  /** The list on show as the game sent it; nothing yet when `filled` is false. */
  private readonly sent = new Uint8Array(LIST_SPRITES * 8);
  private filled = false;
  /** The true places of the enemy sprites in the list being built, by sprite number. */
  private readonly known = new Uint8Array(LIST_SPRITES);
  private readonly trueX = new Int16Array(LIST_SPRITES);
  private readonly trueY = new Int16Array(LIST_SPRITES);
  /** What the game wrote for each: x and y. A list from another moment (time was wound back) does not match. */
  private readonly wroteX = new Uint16Array(LIST_SPRITES);
  private readonly wroteY = new Uint16Array(LIST_SPRITES);
  /** The top view's ground enemies, taken when the list on show was built. */
  readonly ground: GroundEnemies;
  /** The list being built is a top view's. */
  private top = false;
  private readonly machine: Genesis;

  /** `shift` is where the code lies in this release (see codeShift). */
  constructor(machine: Genesis, shift: number) {
    this.machine = machine;
    this.ground = new GroundEnemies(machine.rom);
    for (const at of BUILD_START) {
      machine.onExec(at + shift, (m) => {
        this.known.fill(0);
        this.top = at === BUILD_START[0];
        if (this.top) this.ground.build(m.ram);
      });
    }
    for (const at of SINGLE_DONE) machine.onExec(at + shift, (m) => this.keep(m, (m.cpu.r[9] & 0xffff) - 6, m.cpu.r[0] & 0xffff, 0, 0));
    machine.onExec(PIECE_DONE + shift, (m) => {
      const { r } = m.cpu;
      const flips = m.ram[(r[8] + 4) & 0xffff];
      const dx = pieceOffset(r[5] & 0xffff, r[0] & 0xffff, u16(m.ram, ADDR_WIDTH), (flips & 0x08) !== 0);
      const dy = pieceOffset(r[4] & 0xffff, r[1] & 0xffff, u16(m.ram, ADDR_HEIGHT), (flips & 0x10) !== 0);
      this.keep(m, r[9] & 0xffff, u16(m.ram, (r[9] & 0xffff) + 6), dx, dy);
    });
    machine.onExec(LIST_SENT + shift, () => this.send());
  }

  /** The place of the sprite written at `at` with `x`, from its object's record. */
  private keep(m: Genesis, at: number, x: number, dx: number, dy: number): void {
    const n = (at - LIST) >> 3;
    if (n < 0 || n >= LIST_SPRITES) return; // past the end of the list: never sent to the chip
    const record = m.cpu.r[8] & 0xffff;
    this.known[n] = 1;
    this.wroteX[n] = x;
    this.wroteY[n] = u16(m.ram, at);
    this.trueX[n] = u16(m.ram, record + 0x10) + dx;
    this.trueY[n] = u16(m.ram, record + 0x12) + dy + (u16(m.ram, ADDR_MODE) === 0 ? 16 : s16(m.ram, ADDR_CAM_AY));
  }

  /** The list goes to the chip: what it shows from now on. */
  private send(): void {
    const { ram } = this.machine;
    this.sent.set(ram.subarray(LIST, LIST + this.sent.length));
    this.filled = true;
    if (this.top) this.ground.send();
    this.top = false;
    for (let n = 0; n < LIST_SPRITES; n++) {
      const at = LIST + n * 8;
      const y = u16(ram, at);
      const x = u16(ram, at + 6);
      const known = this.known[n] !== 0 && this.wroteX[n] === x && this.wroteY[n] === y;
      const to = n * 4;
      this.place[to] = known ? this.trueX[n] : x - 128;
      this.place[to + 1] = known ? this.trueY[n] : y - 128;
      this.place[to + 2] = ram[at + 2] & 0x0f;
      this.place[to + 3] = u16(ram, at + 4);
      if (!known && (y === 0 || (n === MASK && x === 0))) {
        // Put away, or the mask. With x 1 as well it is an empty place in the list, and needs nothing.
        this.place[to + 1] = OUT_OF_SIGHT;
        this.state[n] = y === 0 && x <= 1 ? 0 : 2;
      } else {
        const same = this.place[to] === s16(ram, at + 6) - 128 && this.place[to + 1] === y - 128;
        // The chip keeps nine bits of y, and takes a sprite whose nine bits of x are 0 as a mask.
        this.state[n] = same && y <= 0x1ff && (x & 0x1ff) !== 0 ? 1 : 2;
      }
    }
    // Once: a boss's arrival puts the enemies' sprites away in the same list (y 0) and sends it again.
    this.known.fill(0);
  }

  /**
   * Whether the chip shows the list kept here (not after a saved state was loaded, or when something
   * else wrote the table). The first sprite's size and link are not compared: in the top view of
   * stages 2 and 4 the game changes them part-way down the picture.
   */
  shown(): boolean {
    if (!this.filled) return false;
    const { vdp } = this.machine;
    const table = (vdp.reg[5] & 0x7e) << 9;
    for (let i = 0; i < this.sent.length; i++) {
      if (i !== 2 && i !== 3 && vdp.vram[table + i] !== this.sent[i]) return false;
    }
    return true;
  }

  /** Forgets everything until the game builds its next list (a saved state was loaded). */
  clear(): void {
    this.filled = false;
    this.known.fill(0);
    this.ground.clear();
  }
}
