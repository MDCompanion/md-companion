// Starflight's wide view: the mineral deposits on a planet's surface (the pick marks), as far as
// the picture reaches. Pure: only reads the live machine.
//
// The game keeps up to 10 deposits in one list in work RAM: records of 12 bytes, each a world
// position in pixels (the planet is 4,096 by 4,096 and wraps) and a word that is non-zero while
// the deposit is there. A deposit is made while the vehicle drives: every few steps (fewer on a
// planet whose mineral byte is higher) the game picks a spot just beyond the console's picture in
// the direction the vehicle is going, with a random offset, and puts it in the first free record
// (unless the ground there is of a kind it refuses). It stays in the list wherever the vehicle
// goes, until the vehicle drives over it (the game mines it and clears the word) or the vehicle
// returns to the ship (the list is emptied at the next landing). So nothing exists before the
// game makes it, and nothing is predicted here: only the records in the list are drawn.
//
// Every frame the game's draw loop asks, for each record that is there, where it falls on the
// screen, with the same routine as the fixed sites (sites.ts): outside a window a little bigger
// than the console's picture (32 pixels left and above, none right and below) the record gets the
// place $3FF, $3FF and no sprite. The records the game leaves out are drawn here, at the place its
// own sum gives, with the sprite it would use (16 by 16, the pick picture, already in video
// memory); a record the game has placed is its own sprite and is left alone.
//
// The list's address, length and the sprite are read out of the draw loop's own instructions,
// after checking that the loop is where this revision's table says: another build is either
// matched or left alone.

import { addressesOf } from "./addresses.ts";
import type { Addresses } from "./addresses.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { wrapped } from "./sites.ts";

/** Bytes in a record: +0 world x, +2 world y, +6 x and +8 y on the screen as the chip counts ($3FF = left out), +10 non-zero while the deposit is there. */
export const DEPOSIT_RECORD = 12;
/** The place the game writes for a record outside its window. */
export const DEPOSIT_LEFT_OUT = 0x3ff;
const MAX_DEPOSITS = 16;
/** The game's window round the view origin, in pixels, both ends counted (ROM $7A80, revision 01). */
const WINDOW_LEFT = -32;
const WINDOW_RIGHT = 320;
const WINDOW_TOP = -32;
const WINDOW_BOTTOM = 224;

/**
 * The start of the game's draw loop (ROM $6C4C, revision 01), with the operands read from it or
 * that differ between builds left out (null): skip when the zoomed-out view is on; skip on one
 * planet; 10 records (count - 1 in D7); the list's address; a record whose word at +10 is 0 is
 * passed over; ask the window routine; a place of $3FF is passed over; the sprite's size; the
 * next sprite number; its attribute word.
 */
export const DRAW_LOOP: readonly (number | null)[] = [
  0x0c38,
  0x0000,
  null,
  0x6600,
  null,
  0x0c78,
  null,
  null,
  0x6700,
  null,
  0x3e3c,
  null,
  0x41f8,
  null,
  0x4a68,
  0x000a,
  0x6700,
  null,
  0x2f07,
  0x6100,
  null,
  0x0240,
  0x03ff,
  0x0241,
  0x03ff,
  0x2e1f,
  0xb07c,
  0x03ff,
  0x6700,
  null,
  0x343c,
  null,
  0x3638,
  null,
  0x3c03,
  0x5243,
  0x383c,
  null,
];

export class SurfaceDeposits {
  /** True when the draw loop was found, so the list's place is known. */
  readonly found: boolean;
  /** Work RAM offset of the list, and how many records it holds. */
  readonly table: number;
  readonly count: number;
  /** The sprite the game gives a deposit: size byte and attribute word. */
  readonly size: number;
  readonly attr: number;
  /** Four numbers per deposit drawn (render.ts, `fieldExtraEntry`). */
  readonly entry = new Int16Array(MAX_DEPOSITS * 4);
  private readonly machine: Genesis;
  private readonly a: Addresses;
  private readonly zoomFlag: number;
  /** The planet the game draws no deposits on, and where the planet's number is kept. */
  private readonly skipPlanet: number;
  private readonly planetAt: number;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.a = addressesOf(machine.rom);
    const rom = machine.rom;
    const at = this.a.rom.DEPOSITS_DRAW;
    const word = (i: number) => (at + i * 2 + 1 < rom.length ? (rom[at + i * 2] << 8) | rom[at + i * 2 + 1] : -1);
    this.found = DRAW_LOOP.every((w, i) => w === null || word(i) === w);
    this.zoomFlag = this.found ? word(2) : 0;
    this.skipPlanet = this.found ? word(6) : -1;
    this.planetAt = this.found ? word(7) : 0;
    this.count = this.found ? Math.min(MAX_DEPOSITS, word(11) + 1) : 0;
    this.table = this.found ? word(13) : 0;
    this.size = this.found ? word(31) & 0xff : 0;
    this.attr = this.found ? word(37) : 0;
  }

  /**
   * The deposits the game holds but has left out of this frame, into `out` from entry `first` on.
   * Returns how many. `left`, `right`, `top`, `bottom`: how far the picture reaches beyond the
   * console's own. Call on a surface only, before the frame is run.
   */
  collect(left: number, right: number, top: number, bottom: number, out: Int16Array = this.entry, first = 0): number {
    if (!this.found) return 0;
    const ram = this.machine.ram;
    if (ram[this.zoomFlag] !== 0) return 0; // the zoomed-out view: the game's loop draws none
    const word = (addr: number) => (ram[addr] << 8) | ram[addr + 1];
    if (word(this.planetAt) === this.skipPlanet) return 0;
    const maskX = word(this.a.ram.PIXEL_MASK_X);
    const maskY = word(this.a.ram.PIXEL_MASK_Y);
    if (maskX === 0 || maskY === 0) return 0;
    const originX = word(this.a.ram.FINE_X) & maskX;
    const originY = word(this.a.ram.FINE_Y) & maskY;
    let n = 0;
    for (let i = 0; i < this.count && first + n < out.length >> 2; i++) {
      const rec = this.table + i * DEPOSIT_RECORD;
      if (word(rec + 10) === 0) continue; // none here, or mined
      // The game's sum (ROM $7B26, revision 01): position less the view origin; the planet wraps.
      const x = wrapped((word(rec) & maskX) - originX, maskX);
      const y = wrapped((word(rec + 2) & maskY) - originY, maskY);
      // Left alone when the game's own sprite shows it. A record the game has not yet asked about
      // (made after the draw loop ran) still holds an old place: then its window decides.
      const leftOut = word(rec + 6) === DEPOSIT_LEFT_OUT && word(rec + 8) === DEPOSIT_LEFT_OUT;
      const inWindow = x >= WINDOW_LEFT && x <= WINDOW_RIGHT && y >= WINDOW_TOP && y <= WINDOW_BOTTOM;
      if (!leftOut && inWindow) continue;
      if (x + 16 <= -left || x >= 320 + right || y + 16 <= -top || y >= 224 + bottom) continue;
      const at = (first + n) << 2;
      out[at] = x;
      out[at + 1] = y;
      out[at + 2] = this.size;
      out[at + 3] = this.attr;
      n++;
    }
    return n;
  }
}

/** A difference of two wrapped coordinates as the nearer way round: -(mask + 1) / 2 up to (mask + 1) / 2 - 1. */
