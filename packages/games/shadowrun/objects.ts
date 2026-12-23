// Shadowrun's people and objects, from the game's own table, and the sprites the game would
// draw for those it leaves out because they stand outside the console's picture. Pure.
//
// Read from the game's code (the loop at ROM $A8EE, the placing at $5A56) after the public notes on
// the sprite format (okcmallrat's "Shadowrealm" on GitHub, its characters-hud-animation notes);
// checked against the game's own sprite table for everything inside the picture
// (test/wideview.test.ts).
//
//   $FF0100  16 records of $100 bytes: the party's three, then everyone else in the area
//     +$00, +$04  x and y in the area, in 1/16 pixel (words)
//     +$08        a height added to the picture's y (word, signed)
//     +$0A, +$0C  where the game last placed it: picture x and y plus 128. The y is 0 when
//                 the game left it out (x under -16 or over 301, y under -29 or over 249)
//     +$10        flags (byte): bit 0 the record is in use, bit 2 it has a picture
//     +$12        the frame now shown (long, ROM): an optional $8002, a graphics address
//                 and a length, then pieces of four words (x and y from the placed point, the
//                 chip's size byte, the tile word) up to $8000
//     +$20        the first tile of its graphics in video memory (word)
//     +$2C        colour-line bits added to every piece's tile word
// The game keeps every record's frame and graphics up to date in video memory whether it
// draws it or not, so one that stands outside the picture can be drawn from what is there.

import { CAMERA_X, CAMERA_Y, word } from "./map.ts";

export const RECORDS = 0x0100;
export const RECORD_BYTES = 0x100;
export const RECORD_COUNT = 16;
const X = 0x00;
const Y = 0x04;
const HEIGHT = 0x08;
const PLACED_Y = 0x0c;
const FLAGS = 0x10;
const FRAME = 0x12;
const FIRST_TILE = 0x20;
const COLOURS = 0x2c;
const IN_USE = 0x01;
const HAS_PICTURE = 0x04;
/** Most pieces read from one frame (the game's own frames have one to a few). */
const MAX_PIECES = 16;

const signed = (v: number) => (v << 16) >> 16;

/** One piece of a record's picture: its top-left corner counted from the console picture's top-left, the chip's size byte and attribute word. */
export interface Piece {
  x: number;
  y: number;
  size: number;
  attr: number;
}

export interface Placed {
  /** The record's offset in work RAM. */
  at: number;
  /** True when the game itself left it out of its sprite table (it stands outside the picture). */
  leftOut: boolean;
  pieces: Piece[];
}

/** Where the game places a point of the area in its picture: the difference in 1/16 pixel, halved four times and rounded up at a half (ROM $5A56). */
export function placedAt(units: number, cameraUnits: number): number {
  const d = signed((units - cameraUnits) & 0xffff);
  return (d >> 4) + ((d >> 3) & 1);
}

/**
 * Every record in use that has a picture, with its sprite pieces placed as the game places
 * them (whether or not it drew them). `rom` is the cartridge, `ram` the work RAM.
 */
export function placedRecords(rom: Uint8Array, ram: Uint8Array): Placed[] {
  const out: Placed[] = [];
  const camX = word(ram, CAMERA_X);
  const camY = word(ram, CAMERA_Y);
  for (let n = 0; n < RECORD_COUNT; n++) {
    const at = RECORDS + n * RECORD_BYTES;
    if ((ram[at + FLAGS] & (IN_USE | HAS_PICTURE)) !== (IN_USE | HAS_PICTURE)) continue;
    let p = ((ram[at + FRAME] << 24) | (ram[at + FRAME + 1] << 16) | (ram[at + FRAME + 2] << 8) | ram[at + FRAME + 3]) >>> 0;
    if (p === 0 || p + 8 >= rom.length || (p & 1) !== 0) continue;
    if (((rom[p] << 8) | rom[p + 1]) === 0x8002) p += 8;
    const x = placedAt(word(ram, at + X), camX);
    const y = placedAt(word(ram, at + Y), camY) + signed(word(ram, at + HEIGHT));
    const first = word(ram, at + FIRST_TILE);
    const colours = word(ram, at + COLOURS);
    const pieces: Piece[] = [];
    while (p + 7 < rom.length && pieces.length < MAX_PIECES) {
      const dx = (rom[p] << 8) | rom[p + 1];
      if (dx === 0x8000) break;
      pieces.push({
        x: x + signed(dx),
        y: y + signed((rom[p + 2] << 8) | rom[p + 3]),
        size: rom[p + 5] & 0x0f,
        attr: (((rom[p + 6] << 8) | rom[p + 7] | colours) + first) & 0xffff,
      });
      p += 8;
    }
    if (pieces.length > 0) out.push({ at, leftOut: word(ram, at + PLACED_Y) === 0, pieces });
  }
  return out;
}
