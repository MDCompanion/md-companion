// The sprites of map objects, worked out the way the game's own routine does it. Pure.
//
// The game keeps 64 objects for a map (the party's members, townspeople, things), 64 bytes
// each. Once a frame it works out where each is on screen, and builds the chip's sprite table
// from their drawings. It leaves out:
//   - a whole object whose vertical position is more than 32 lines above the console's picture
//     or below its last line;
//   - any one sprite of an object that lies more than 63 pixels left of the picture, or beyond
//     its right edge.
// A bigger picture has room for those. This file repeats the routine's arithmetic for every
// object and hands the renderer the sprites the game left out, so that a townsperson does not
// stop at the edge of the console's picture. tools/widecheck.ts checks the arithmetic on the
// sprites the game did put in its table.
//
// The routine was read in the running game (US version): it starts at $044B60 and is recognised here by
// its first bytes, so on another version nothing is added.

import { findBytes } from "../../machine/src/game.ts";
import { s16, u16 as w16 } from "../shared/bytes.ts";

/** The object table: 64 records of 64 bytes. */
export const OBJECTS = 0xc000;
export const OBJECT_BYTES = 0x40;
export const OBJECT_COUNT = 64;
/** The sprite table the game builds in work RAM and sends to the chip: 8 bytes a sprite. */
export const SPRITE_BUFFER = 0xfc00;

// Offsets in an object's record.
const O_ID = 0x00; // word: 0 = no object
const O_FLAGS = 0x02; // bit 1 hidden, bit 4 in front, bit 5 the second kind of drawing, bit 7 mirrored
const O_FRONT_LIST = 0x05; // non-zero: drawn before all others
const O_DRAWING = 0x0c; // long: address of the drawing (a list of sprites) in the ROM
const O_ATTR_OR = 0x13; // byte or-ed into the attribute's high byte
const O_TILE = 0x16; // word: first tile
const O_SPRITE_X = 0x2c; // word: position on screen, as the chip counts (128 = left edge)
const O_SPRITE_Y = 0x2e;

/** The routine's first instructions: test bit 1 of the flags, return if set, take the drawing's address, test bit 5. */
const ROUTINE = [0x08, 0x2c, 0x00, 0x01, 0x00, 0x02, 0x67, 0x02, 0x4e, 0x75, 0x22, 0x6c, 0x00, 0x0c, 0x08, 0x2c, 0x00, 0x05, 0x00, 0x02];
/** Where the routine's first bytes were read: the US build, the Japanese build, the Working Designs retranslation. */
const ROUTINE_SITES = [0x044b60, 0x044ba2, 0x044bfc];
/** Cells a sprite of each size byte takes: its tiles follow the tiles of the sprites before it. */
const CELLS = [1, 2, 3, 4, 2, 4, 6, 8, 3, 6, 9, 12, 4, 8, 12, 16];
const QUEUE_LOW = 0x60;
const QUEUE_SPAN = 0x100;
const KEEP_LOW = 0x41;
const KEEP_SPAN = 0x17f;

export const MAX_EXTRA = 96;

const s8 = (v: number) => (v << 24) >> 24;

/** One sprite of one object, as the game's routine would write it. */
export interface Piece {
  object: number;
  /** As the chip counts: 128 is the picture's first line and left edge. */
  y: number;
  x: number;
  size: number;
  attr: number;
  /** True when the game puts it in its table; false when it leaves it out. */
  kept: boolean;
  /** True for an object in the list drawn before all others. */
  front: boolean;
}

/** True when this ROM has the routine where it was read. */
export function routineKnown(rom: Uint8Array): boolean {
  return ROUTINE_SITES.some((at) => findBytes(rom, ROUTINE, at, at + ROUTINE.length) === at);
}

/** Every sprite of every object in the table, kept or left out. `ram` is work RAM; drawings are read from the ROM. */
export function pieces(ram: Uint8Array, rom: Uint8Array, out: Piece[] = []): Piece[] {
  out.length = 0;
  for (let n = 0; n < OBJECT_COUNT; n++) {
    const o = OBJECTS + n * OBJECT_BYTES;
    if (w16(ram, o + O_ID) === 0) continue;
    const flags = ram[o + O_FLAGS];
    if (flags & 0x02) continue;
    const spriteY = s16(ram, o + O_SPRITE_Y);
    const spriteX = s16(ram, o + O_SPRITE_X);
    const queued = ((spriteY - QUEUE_LOW) & 0xffff) < QUEUE_SPAN;
    let at = ((ram[o + O_DRAWING] << 24) | (ram[o + O_DRAWING + 1] << 16) | (ram[o + O_DRAWING + 2] << 8) | ram[o + O_DRAWING + 3]) >>> 0;
    if (at < 0x200 || at + 2 > rom.length) continue;
    const count = rom[at] + 1;
    at += 2;
    if (count > 32 || at + count * 6 > rom.length) continue;
    const front = ram[o + O_FRONT_LIST] !== 0;
    const base = ram[o + O_TILE];
    const baseLow = ram[o + O_TILE + 1];
    const or = ram[o + O_ATTR_OR] | (flags & 0x10 ? 0x80 : 0);
    let tiles = 0;
    for (let k = 0; k < count; k++, at += 6) {
      const y = (spriteY + s8(rom[at])) & 0xffff;
      const size = rom[at + 1];
      let attr: number;
      let dx: number;
      if (flags & 0x20) {
        // The second kind: tiles are loaded for the object as it is drawn, one sprite after another.
        let high = (base | or) & 0xf7;
        if (rom[at + 2] & 0x08) high |= 0x08;
        attr = (((high << 8) | baseLow) + tiles) & 0xffff;
        tiles += CELLS[size & 15];
        dx = rom[at + 4];
        if (flags & 0x80) {
          attr ^= 0x0800;
          dx = rom[at + 5];
        }
      } else {
        const low = baseLow + rom[at + 3];
        const high = (((base + rom[at + 2]) & 0xff) | or) + (low > 0xff ? 1 : 0);
        attr = ((high & 0xff) << 8) | (low & 0xff);
        dx = rom[at + 4];
      }
      const x = (spriteX + s8(dx)) & 0xffff;
      const kept = queued && ((x - KEEP_LOW) & 0xffff) < KEEP_SPAN;
      out.push({ object: n, y, x, size, attr, kept, front });
    }
  }
  return out;
}

/**
 * The sprites the game left out, for the renderer: four numbers each (x and y counted from the
 * top-left of the console's picture, the size byte, the attribute word), in the order they are
 * to be drawn, the first in front.
 *
 * Only objects the game itself has drawn since the map was loaded are given: an object that
 * has never been on screen may not have its tiles in video memory yet.
 */
export class ObjectSprites {
  count = 0;
  readonly entries = new Int16Array(MAX_EXTRA * 4);
  /** False on a ROM where the routine was not found: nothing is ever given. */
  readonly known: boolean;
  private readonly rom: Uint8Array;
  private readonly all: Piece[] = [];
  private readonly drawn = new Uint8Array(OBJECT_COUNT);
  private readonly ids = new Uint16Array(OBJECT_COUNT);
  private map = -1;

  constructor(rom: Uint8Array) {
    this.rom = rom;
    this.known = routineKnown(rom);
  }

  /**
   * True when every sprite the rule says the game kept is in the game's own table in work RAM
   * (as `take` last saw the objects). The game can hide objects by means this file does not
   * know (it does in at least one scripted scene); on such a frame the rule is not to be
   * trusted, and the caller shows no added sprites.
   */
  agreesWithTable(ram: Uint8Array): boolean {
    if (!this.known) return true;
    const inTable = new Set<number>();
    let link = 0;
    for (let n = 0; n < 80; n++) {
      const at = SPRITE_BUFFER + link * 8;
      // Position words and the attribute word in one number; the size nibble with them.
      inTable.add(w16(ram, at) * 0x100000000 + w16(ram, at + 6) * 0x10000 + w16(ram, at + 4) + (ram[at + 2] & 15) * 0x1000000000000);
      link = ram[at + 3] & 0x7f;
      if (link === 0) break;
    }
    for (const p of this.all)
      if (p.kept && !inTable.has(p.y * 0x100000000 + p.x * 0x10000 + p.attr + (p.size & 15) * 0x1000000000000)) return false;
    return true;
  }

  /** Works out the list from work RAM as it stands before a frame. `map` is the map's index: a new map forgets which objects were drawn. */
  take(ram: Uint8Array, map = (ram[0xec28] << 8) | ram[0xec29]): void {
    this.count = 0;
    if (!this.known) return;
    if (map !== this.map) {
      this.map = map;
      this.drawn.fill(0);
    }
    const all = pieces(ram, this.rom, this.all);
    for (let n = 0; n < OBJECT_COUNT; n++) {
      const id = w16(ram, OBJECTS + n * OBJECT_BYTES + O_ID);
      if (id !== this.ids[n]) {
        this.ids[n] = id;
        this.drawn[n] = 0;
      }
    }
    for (const p of all) if (p.kept) this.drawn[p.object] = 1;
    // In front first: the front list, then the lower on screen the further in front, as the game orders them.
    const left = all.filter((p) => !p.kept && this.drawn[p.object] === 1);
    left.sort((a, b) => (a.front === b.front ? ((b.y << 16) >> 16) - ((a.y << 16) >> 16) : a.front ? -1 : 1));
    for (const p of left) {
      if (this.count === MAX_EXTRA) break;
      const at = this.count << 2;
      this.entries[at] = ((p.x << 16) >> 16) - 128;
      this.entries[at + 1] = ((p.y << 16) >> 16) - 128;
      this.entries[at + 2] = p.size;
      this.entries[at + 3] = p.attr;
      this.count++;
    }
  }
}
