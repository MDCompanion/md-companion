// Ecco the Dolphin's objects: the fish, enemies, crystals, shells and other dolphins the game
// keeps in work RAM, read so that the wide view can draw the far ones in the margins. Pure.
//
// Read from the game's own routines (no public RAM map of this game's objects was found. The sequel's
// public notes, Cokie1's disassembly of The Tides of Time, describe the same design at other
// addresses; the piece format is as JohnnyLdeAlba's ecco-lib reads it):
//   The object loop is at ROM $53114. Objects are records of $80 bytes in linked lists, a long at
//   +0 naming the next record (0 ends the list). The heads are longs at $FFD824, $FFD828, $FFD82C
//   and $FFD830. Only the lists at $FFD828 and $FFD82C are drawn (the loops at ROM $534A4 and
//   $5365E); the other two hold things with no picture.
//   A record: +4 a word of flags, 0 when the record is free, bit 14 set when it has a picture;
//   +6 its routine; +$B its kind; +$E x and +$12 y in the level, longs in 1/1024 of a pixel; +$30
//   and +$34 half its width and height, the same unit; +$38 a pointer to its animation (a long,
//   the sprite set, then a word, which animation of the set); +$3C a word, the frame of the
//   animation; +$63 not 0 while it blinks (it is then drawn only while the word at $FFA584 is not
//   0); +$6E and +$70 the 128-pixel square of the level it came from.
//   The camera (the level pixel at the console picture's top-left) is two longs at $FFB6D0 and
//   $FFB6D4. An object is drawn when its middle is no further outside the console's picture than
//   half its size (ROM $534DC to $5350A), through the routine at ROM $900, which is handed the
//   place on the picture, the sprite set, the animation and the frame.
//   A sprite set: the long before it is the address of its tiles (in the ROM, as the chip keeps
//   them, 32 bytes a tile); byte +1 the number of animations; from +2 a word an animation, its
//   offset from the set. An animation: a word, its frames; then a word a frame, its offset from
//   the set. A frame is pieces of 6 bytes: a word of flags (bits 11 to 14 the flips and palette as
//   the chip's attribute has them; bit 0 "the same tiles as the piece before"; bit 7 "the last
//   piece"; bit 15 "skip this piece"), a word whose low 4 bits are the chip's size and whose high
//   12 bits, doubled, are the offset of the piece's first tile, then signed bytes x and y from the
//   object's middle (ROM $9FE to $AB2). The game sends a piece's tiles to video memory on the
//   frame it draws it, so a far object's picture comes from the ROM whole.
//   The set's first byte is its sort (the routine at ROM $900 picks its reader from the table at
//   ROM $D1E): 0 is the above (reader ROM $930). 4 (reader ROM $752) is a set whose tiles are
//   already in video memory: from +2 a long a frame, its address; a frame is pieces of 8 bytes: a
//   word y, the size byte, a spare byte, the chip's attribute word (tile and all) and a word x; a
//   word $8000 where the next y would be ends it. 8 (reader ROM $2816) is not read here: no
//   object in the two drawn lists had one in any level checked.
//   An object whose animation names no set (a long 0) is a small picture (reader ROM $EEC): the
//   low byte of its frame word picks an entry of the level's table (a long at $FFA458 points at
//   it: a word, the entries, then 6 bytes each: a word whose bits 10 to 13 are the chip's size
//   and low 10 bits y plus 128, the chip's attribute word, tile and all, and a word x plus 128;
//   bit 15 of the first word says another piece follows). The frame word's top 5 bits are
//   xored into the attribute. Its tiles are in video memory.
//   The game makes an object when the camera comes near its 128-pixel square and frees it when it
//   is more than 132 pixels outside the console's picture (ROM $531EA, $532C8; a blinking one 512)
//   and its square is more than 48 pixels outside (ROM $52784). So the margins can show objects
//   out to 132 pixels from the picture's edge, and nearer ones only once the game has made them.

// The reading itself is shared with Ecco: The Tides of Time (shared/eccoobjects.ts); this file
// holds this game's addresses (FACTS) and the record reader its tests use.

import type { EccoObjectFacts, Piece, Watched } from "../shared/eccoobjects.ts";
import { ObjectWatch as SharedWatch, framePieces, place } from "../shared/eccoobjects.ts";
import { s32 as signedLong, u16 as word, u32 as long } from "../shared/bytes.ts";

export type { Piece, Seen } from "../shared/eccoobjects.ts";
export { TILE_BANK, framePieces, placeSeen } from "../shared/eccoobjects.ts";

export const LIST_ACTIVE = 0xd828;
export const LIST_PASSIVE = 0xd82c;
/** The two lists the game draws, in the order it draws them. */
export const DRAWN_LISTS = [LIST_ACTIVE, LIST_PASSIVE];
export const CAMERA_X = 0xb6d0;
export const CAMERA_Y = 0xb6d4;
/** Word: not 0 on the frames a blinking object is shown. */
export const BLINK_ON = 0xa584;
export const RECORD_BYTES = 0x80;
/** A set whose tiles are already in video memory (the reader at ROM $752). */
export const SORT_LOADED = 4;
/** Long: the level's table of small pictures, for an object with no sprite set (the reader at ROM $EEC). */
export const SMALL_PICTURES = 0xa458;
/** The object loop's first and last instructions, and the two places where it has an object's place on the picture in d3 and d4. */
export const LOOP_START = 0x53114;
export const LOOP_END = 0x537ea;
export const ACTIVE_PLACED = 0x534d6;
export const PASSIVE_PLACED = 0x53690;
/** The main loop waits here for the vertical blank (ROM $2CF4: until the word at $FFA426 is 0); the blank then sends the sprite list just built. */
export const WAIT_FROM = 0x2cf4;
export const WAIT_TO = 0x2cfa;
/** The game's sprite list in work RAM (sent to the chip at the blank); its first word is 0 while the game shows no sprites at all (a fade, Ecco's death). */
export const SPRITE_LIST = 0xa100;
const FLAGS = 0x04;
const KIND = 0x0b;
const X = 0x0e;
const Y = 0x12;
const HALF_WIDTH = 0x30;
const HALF_HEIGHT = 0x34;
const ANIMATION = 0x38;
const FRAME = 0x3c;
const BLINKING = 0x63;
const HAS_PICTURE = 0x4000;
const MAX_OBJECTS = 128;

/** A long of the record, in 1/1024 of a pixel, as whole pixels (the loop's word). */
const pixels = (ram: Uint8Array, at: number) => ((signedLong(ram, at) >> 10) << 16) >> 16;

export const FACTS: EccoObjectFacts = {
  loopStart: LOOP_START,
  loopEnd: LOOP_END,
  placed: [ACTIVE_PLACED, PASSIVE_PLACED],
  xRegister: 3,
  yRegister: 4,
  waitFrom: WAIT_FROM,
  waitTo: WAIT_TO,
  // The words at those addresses in the ROM this was read from; another revision is left alone.
  expect: [
    [LOOP_START, 0x48e7],
    [LOOP_END, 0x4fef],
    [ACTIVE_PLACED, 0x08aa],
    [PASSIVE_PLACED, 0x3005],
    [WAIT_FROM, 0x4a78],
  ],
  kind: KIND,
  animation: ANIMATION,
  frame: FRAME,
  half: (ram, at) => [pixels(ram, at + HALF_WIDTH), pixels(ram, at + HALF_HEIGHT)],
  hidden: (ram, at) => ram[at + BLINKING] !== 0 && word(ram, BLINK_ON) === 0,
  noSprites: (ram) => word(ram, SPRITE_LIST) === 0,
  flags: () => 0, // this game's loop hands the draw routine no flags
  animationMask: 0xbfff,
  loaded: (sort) => sort === SORT_LOADED,
  loadedCounted: false,
  smallPictures: SMALL_PICTURES,
};

/** Follows the game's object loop (it only looks): see shared/eccoobjects.ts. */
export class ObjectWatch extends SharedWatch {
  constructor(machine: Watched) {
    super(machine, FACTS);
  }
}

export interface EccoObject {
  /** Work-RAM address (low 16 bits) of the record. */
  at: number;
  /** The head of the list it is in. */
  list: number;
  kind: number;
  /** Its middle in the level, pixels. */
  x: number;
  y: number;
  halfWidth: number;
  halfHeight: number;
  /** The game leaves it out on this frame (it blinks and this is an off frame). */
  hidden: boolean;
  pieces: Piece[];
}

/** The objects with a picture in the two lists the game draws, in its order (none of their pieces without the ROM). Read after the loop: tools and tests. */
export function readObjects(rom: Uint8Array | null, ram: Uint8Array): EccoObject[] {
  const out: EccoObject[] = [];
  for (const list of DRAWN_LISTS) {
    let ptr = long(ram, list);
    for (let k = 0; k < MAX_OBJECTS && ptr !== 0; k++) {
      if ((ptr & 0xff0000) !== 0xff0000) break;
      const at = ptr & 0xffff;
      if (at + RECORD_BYTES > ram.length) break;
      ptr = long(ram, at);
      if (!(word(ram, at + FLAGS) & HAS_PICTURE)) continue;
      let pieces: Piece[] = [];
      if (rom) {
        const anim = place(rom, ram, long(ram, at + ANIMATION), 6);
        if (anim) pieces = framePieces(FACTS, rom, ram, long(anim[0], anim[1]), word(anim[0], anim[1] + 4), word(ram, at + FRAME));
      }
      out.push({
        at,
        list,
        kind: ram[at + KIND],
        x: signedLong(ram, at + X) >> 10,
        y: signedLong(ram, at + Y) >> 10,
        halfWidth: signedLong(ram, at + HALF_WIDTH) >> 10,
        halfHeight: signedLong(ram, at + HALF_HEIGHT) >> 10,
        hidden: FACTS.hidden(ram, at),
        pieces,
      });
    }
  }
  return out;
}

/** The level pixel at the console picture's top-left, as the object loop uses it. */
export function camera(ram: Uint8Array): [number, number] {
  return [signedLong(ram, CAMERA_X), signedLong(ram, CAMERA_Y)];
}

/** The game's own test (ROM $534DC): it draws the object when its middle is within half its size of the console's picture. */
export function gameDraws(o: EccoObject, camX: number, camY: number): boolean {
  const sx = o.x - camX;
  const sy = o.y - camY;
  const w = (o.halfWidth << 16) >> 16;
  const h = (o.halfHeight << 16) >> 16;
  return (sx << 16) >> 16 >= -w && sx <= w + 320 && (sy << 16) >> 16 >= -h && sy <= h + 224;
}
