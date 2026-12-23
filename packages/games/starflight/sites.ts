// Starflight's wide view: the fixed things on a planet's surface, as far as the picture reaches.
// Pure: only reads the live machine.
//
// When the ship lands the game makes one list of the planet's fixed sites (the ruin-like marks
// and whatever the cartridge's own table puts on this planet): 50 records of 12 bytes, each a
// world position in pixels (the planet is 4,096 by 4,096 and wraps) and a kind. The list covers
// the whole planet and stays in work RAM for as long as the ship is down. Every frame the game's
// draw loop asks, for each record whose kind is not 0, where it falls on the screen; a record
// outside a window a little bigger than the console's picture (32 pixels left and above, none
// right and below) gets the place $3FF, $3FF and no sprite. So nothing has to be predicted: the
// records the game leaves out are drawn here, at the place its own sum gives, with the sprite it
// would use (16 by 16, palette 3, one of four pictures by kind, already in video memory). A
// record the game has placed is its own sprite and is left alone, so nothing is drawn twice; a
// record whose kind the game has cleared (the thing was picked up) is skipped as the game skips
// it.
//
// The list's address and length are read out of the draw loop's own instructions, after checking
// that the loop is where this revision's table says: another build is either matched or left alone.
//
// The moving things on a surface (life forms and the like) are another matter: the game makes
// each one just outside the console's picture, at a moment and of a kind that its random numbers
// decide. They do not exist farther out, and are not drawn here.

import { addressesOf } from "./addresses.ts";
import type { Addresses } from "./addresses.ts";
import type { Genesis } from "../../machine/src/genesis.ts";

/** Bytes in a record: +0 world x, +2 world y, +4 kind (0 = none or taken), +6 x and +8 y on the screen as the chip counts ($3FF = left out), +10 a message number. */
export const SITE_RECORD = 12;
/** The place the game writes for a record outside its window. */
export const SITE_LEFT_OUT = 0x3ff;
/** Sprite size byte (16 by 16) and attribute words by kind (1 to 4), as the draw loop loads them. */
export const SITE_SIZE = 0x05;
export const SITE_ATTR = [0, 0x6571, 0x6575, 0x6579, 0x657d];
const MAX_SITES = 64;

/**
 * The start of the game's draw loop, with the operands that differ between builds left out
 * (null): skip when the zoomed-out view is on; 50 records (count - 1 in D7); the list's address;
 * a record of kind 0 is passed over.
 */
export const DRAW_LOOP: readonly (number | null)[] = [
  0x0c38,
  0x0001,
  null,
  0x6700,
  0x008a,
  0x3e3c,
  null,
  0x6b00,
  0x0082,
  0x41f8,
  null,
  0x0c68,
  0x0000,
  0x0004,
];

export class SurfaceSites {
  /** True when the draw loop was found, so the list's place is known. */
  readonly found: boolean;
  /** Work RAM offset of the list, and how many records it holds. */
  readonly table: number;
  readonly count: number;
  /** Four numbers per site drawn (render.ts, `fieldExtraEntry`). */
  readonly entry = new Int16Array(MAX_SITES * 4);
  private readonly machine: Genesis;
  private readonly a: Addresses;
  private readonly zoomFlag: number;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.a = addressesOf(machine.rom);
    const rom = machine.rom;
    const at = this.a.rom.SITES_DRAW;
    const word = (i: number) => (at + i * 2 + 1 < rom.length ? (rom[at + i * 2] << 8) | rom[at + i * 2 + 1] : -1);
    this.found = DRAW_LOOP.every((w, i) => w === null || word(i) === w);
    this.zoomFlag = this.found ? word(2) : 0;
    this.count = this.found ? Math.min(MAX_SITES, word(6) + 1) : 0;
    this.table = this.found ? word(10) : 0;
  }

  /**
   * The sites the game holds but has left out of this frame, into `entry`. Returns how many.
   * `left`, `right`, `top`, `bottom`: how far the picture reaches beyond the console's own.
   * Call on a surface only, before the frame is run.
   */
  collect(left: number, right: number, top: number, bottom: number): number {
    if (!this.found) return 0;
    const ram = this.machine.ram;
    // The zoomed-out view draws the sites by another rule; the margins show nothing of it.
    if (ram[this.zoomFlag] === 1) return 0;
    const word = (addr: number) => (ram[addr] << 8) | ram[addr + 1];
    const maskX = word(this.a.ram.PIXEL_MASK_X);
    const maskY = word(this.a.ram.PIXEL_MASK_Y);
    if (maskX === 0 || maskY === 0) return 0;
    const originX = word(this.a.ram.FINE_X) & maskX;
    const originY = word(this.a.ram.FINE_Y) & maskY;
    let n = 0;
    for (let i = 0; i < this.count; i++) {
      const rec = this.table + i * SITE_RECORD;
      const kind = word(rec + 4);
      if (kind === 0) continue; // none here, or taken
      if (word(rec + 6) !== SITE_LEFT_OUT || word(rec + 8) !== SITE_LEFT_OUT) continue; // the game's own sprite shows it
      // The game's sum (ROM $7B26, revision 01): position less the view origin; the planet wraps.
      const x = wrapped((word(rec) & maskX) - originX, maskX);
      const y = wrapped((word(rec + 2) & maskY) - originY, maskY);
      if (x + 16 <= -left || x >= 320 + right || y + 16 <= -top || y >= 224 + bottom) continue;
      const at = n << 2;
      this.entry[at] = x;
      this.entry[at + 1] = y;
      this.entry[at + 2] = SITE_SIZE;
      this.entry[at + 3] = SITE_ATTR[kind] ?? SITE_ATTR[2]; // the loop's own fall-through
      n++;
    }
    return n;
  }
}

/** A difference of two wrapped coordinates as the nearer way round: -(mask + 1) / 2 up to (mask + 1) / 2 - 1. */
export function wrapped(d: number, mask: number): number {
  const half = (mask + 1) >> 1;
  return ((d + half) & mask) - half;
}
