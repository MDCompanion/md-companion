// The objects of the two Ecco games (the fish, enemies, crystals, shells and other dolphins the
// game keeps in work RAM), read so that a wide view can draw the far ones in the margins. Pure.
//
// Both games share one design, at other addresses (each game's objects.ts has its own facts and
// where they were read):
//   Objects are records of $80 bytes in linked lists, a long at +0 naming the next (0 ends the
//   list). Once a frame one loop walks the drawn lists; for each object with a picture it works
//   out where the object's middle is on the console's picture, draws it when that is within half
//   its size of the picture and leaves it out otherwise. The watch below looks at the loop at
//   that moment (the machine's `onExec`, nothing written), so it has every object the game has,
//   at the place the game itself would draw it, drawn or not.
//   A record names its animation (a pointer to a long, the sprite set, and a word, which
//   animation of the set) and its frame. The long before a sprite set is the address of its
//   tiles (32 bytes a tile, as the chip keeps them); the set's first byte is its sort.
//   Sort 0: byte +1 the number of animations; from +2 a word an animation, its offset from the
//   set. An animation: a word, its frames; then a word a frame, its offset from the set. A frame
//   is pieces of 6 bytes: a word of flags (bits 11 to 14 the flips and palette as the chip's
//   attribute has them; bit 0 "the same tiles as the piece before"; bit 7 "the last piece"; bit
//   15 "skip this piece"), a word whose low 4 bits are the chip's size and whose high 12 bits,
//   doubled, are the offset of the piece's first tile, then signed bytes x and y from the
//   object's middle. The game sends such a piece's tiles to video memory when it draws it, so a
//   far object's picture comes from the ROM whole.
//   A "loaded" sort: the tiles are already in video memory. From +2 a long a frame, its address;
//   a frame is pieces of 8 bytes: a word y, the size byte, a spare byte, the chip's attribute
//   word (tile and all) and a word x; a word $8000 where the next y would be ends it.
//   No set (a long 0): a small picture. The low byte of the frame word picks an entry of the
//   level's table (a word, the entries, then 6 bytes each: a word whose bits 10 to 13 are the
//   chip's size and low 10 bits y plus 128, the chip's attribute word, tile and all, and a word
//   x plus 128; bit 15 of the first word says another piece follows). The frame word's top 5
//   bits are xored into the attribute. Its tiles are in video memory.
//   The draw routine is also handed a word of flags: its top 5 bits are xored into every piece's
//   attribute (ored, for a small picture), and bits 11 and 12 mirror the whole frame about the
//   object's middle (the sequel only; the first game passes none).

import { s16 as signedWord, u16 as word, u32 as long } from "./bytes.ts";

const MAX_OBJECTS = 128;
const MAX_PIECES = 80;
/** The loop not finishing for this many frames means the game is doing something else (a card, a fade): the objects are dropped. */
const STALE_AFTER = 6;

const signedByte = (n: number) => (n << 24) >> 24;

/** Where a 68000 address (24 bits) lies: work RAM when the bank is $FF, else the ROM; null when `n` bytes do not fit. */
export function place(rom: Uint8Array, ram: Uint8Array, addr: number, n: number): [Uint8Array, number] | null {
  const a = addr & 0xffffff;
  if (a >= 0xff0000) return (a & 0xffff) + n <= ram.length ? [ram, a & 0xffff] : null;
  return a + n <= rom.length ? [rom, a] : null;
}

export interface Piece {
  /** Top-left corner, counted from the object's middle. */
  dx: number;
  dy: number;
  /** The chip's size nibble. */
  size: number;
  /** Priority, palette and flips, as the chip's attribute word has them. */
  attr: number;
  /** 68000 address of the piece's first tile; or, with `vram`, its offset in video memory. */
  tiles: number;
  /** The tiles are ones the game keeps in video memory (a loaded set, a small picture). */
  vram?: boolean;
  /** Tiles in the piece. */
  count: number;
}

/** What differs between the two games. Addresses in work RAM are their low 16 bits. */
export interface EccoObjectFacts {
  /** The object loop's first and last instructions. */
  loopStart: number;
  loopEnd: number;
  /** The places in the loop where it has an object's record in a2 and its place on the picture in two data registers. */
  placed: number[];
  /** The numbers of the data registers that hold x and y there. */
  xRegister: number;
  yRegister: number;
  /** The main loop waits here for the vertical blank; the blank then sends the sprite list just built. */
  waitFrom: number;
  waitTo: number;
  /** The words at some of those addresses in the ROM this was read from; another revision is left alone. */
  expect: [number, number][];
  /** Offsets in a record: its kind byte, the pointer to its animation, the word of its frame. */
  kind: number;
  animation: number;
  frame: number;
  /** Half the object's width and height, pixels. */
  half(ram: Uint8Array, at: number): [number, number];
  /** The game leaves the object out on this frame (it blinks and this is an off frame). */
  hidden(ram: Uint8Array, at: number): boolean;
  /** The game shows no sprites at all (a fade, Ecco's death). */
  noSprites(ram: Uint8Array): boolean;
  /** The word of flags the loop hands the draw routine with every object. */
  flags(ram: Uint8Array): number;
  /** The bits of the animation word that count. */
  animationMask: number;
  /** Is a sprite set with this first byte one whose tiles are already in video memory? */
  loaded(sort: number): boolean;
  /** A loaded set's second byte is the number of its frames (a frame past it is not drawn). */
  loadedCounted: boolean;
  /** Long: the level's table of small pictures. */
  smallPictures: number;
}

const tilesOf = (size: number) => ((size >> 2) + 1) * ((size & 3) + 1);
const widthOf = (size: number) => (((size >> 2) & 3) + 1) * 8;
const heightOf = (size: number) => ((size & 3) + 1) * 8;

function loadedPieces(
  facts: EccoObjectFacts,
  rom: Uint8Array,
  ram: Uint8Array,
  mem: Uint8Array,
  base: number,
  frame: number,
  flags: number,
): Piece[] {
  if (facts.loadedCounted && frame >= mem[base + 1]) return [];
  if (base + 6 + frame * 4 > mem.length) return [];
  const at = place(rom, ram, long(mem, base + 2 + frame * 4), 2);
  if (!at) return [];
  const [m, start] = at;
  const out: Piece[] = [];
  for (let p = start, k = 0; k < MAX_PIECES && p + 10 <= m.length; k++, p += 8) {
    const size = m[p + 2] & 0x0f;
    const attr = word(m, p + 4) ^ (flags & 0xf800);
    // Mirrored, the game works on the low byte alone.
    const dx = flags & 0x0800 ? signedByte(-m[p + 7] - widthOf(size)) : signedWord(m, p + 6);
    const dy = flags & 0x1000 ? signedByte(-m[p + 1] - heightOf(size)) : signedWord(m, p);
    out.push({ dx, dy, size, attr: attr & 0xf800, tiles: (attr & 0x7ff) * 32, count: tilesOf(size), vram: true });
    if (word(m, p + 8) === 0x8000) break;
  }
  return out;
}

function smallPieces(facts: EccoObjectFacts, rom: Uint8Array, ram: Uint8Array, frame: number, flags: number): Piece[] {
  const table = place(rom, ram, long(ram, facts.smallPictures), 2);
  if (!table) return [];
  const [m, start] = table;
  const out: Piece[] = [];
  for (let index = frame & 0xff, k = 0; k < MAX_PIECES && index < word(m, start); k++, index++) {
    const p = start + 2 + index * 6;
    if (p + 6 > m.length) break;
    const first = word(m, p);
    const size = (first >> 10) & 0x0f;
    const attr = (word(m, p + 2) ^ (frame & 0xf800)) | flags;
    out.push({
      dx: signedWord(m, p + 4) - 128,
      dy: (first & 0x3ff) - 128,
      size,
      attr: attr & 0xf800,
      tiles: (attr & 0x7ff) * 32,
      count: tilesOf(size),
      vram: true,
    });
    if (!(first & 0x8000)) break;
  }
  return out;
}

/** The pieces of one frame of one animation of a sprite set, as the game's draw routine reads them when handed `flags`. */
export function framePieces(
  facts: EccoObjectFacts,
  rom: Uint8Array,
  ram: Uint8Array,
  set: number,
  animation: number,
  frame: number,
  flags = 0,
): Piece[] {
  if ((set & 0xffffff) === 0) return smallPieces(facts, rom, ram, frame, flags);
  const head = place(rom, ram, set - 4, 8);
  if (!head) return [];
  const [mem, at] = head;
  const base = at + 4;
  if (facts.loaded(mem[base])) return loadedPieces(facts, rom, ram, mem, base, frame, flags);
  if (mem[base] !== 0) return [];
  const art = long(mem, at);
  const a = animation & facts.animationMask;
  if (a >= mem[base + 1] || base + 4 + a * 2 > mem.length) return [];
  const anim = base + signedWord(mem, base + 2 + a * 2);
  if (anim < 0 || anim + 4 + frame * 2 > mem.length || frame >= word(mem, anim)) return [];
  let p = base + signedWord(mem, anim + 2 + frame * 2);
  const out: Piece[] = [];
  let tiles = 0;
  for (let k = 0; k < MAX_PIECES; k++) {
    if (p < 0 || p + 6 > mem.length) break;
    const own = word(mem, p);
    if (own & 0x8000) {
      p += 6;
      continue;
    }
    const second = word(mem, p + 2);
    const size = second & 0x0f;
    if (!(own & 1)) tiles = (art + (second & 0xfff0) * 2) & 0xffffff;
    const dx = flags & 0x0800 ? signedByte(-mem[p + 4] - widthOf(size)) : signedByte(mem[p + 4]);
    const dy = flags & 0x1000 ? signedByte(-mem[p + 5] - heightOf(size)) : signedByte(mem[p + 5]);
    out.push({ dx, dy, size, attr: (own & 0x7800) ^ (flags & 0xf800), tiles, count: tilesOf(size) });
    if (mem[p + 1] & 0x80) break;
    p += 6;
  }
  return out;
}

/** An object as the game's draw loop had it: its place on the console's picture when the loop reached it. */
export interface Seen {
  /** Work-RAM address (low 16 bits) of the record. */
  at: number;
  kind: number;
  /** Its middle, counted from the console picture's top-left. */
  x: number;
  y: number;
  /** The game drew it itself (its own test passed). */
  near: boolean;
  /** The game leaves it out on this frame (it blinks and this is an off frame). */
  hidden: boolean;
  pieces: Piece[];
}

/** What the watch needs of the machine (the Genesis has it all). */
export interface Watched {
  rom: Uint8Array;
  ram: Uint8Array;
  cpu: { pc: number; r: Int32Array };
  onExec(pc: number, fn: () => void): void;
}

/**
 * Follows the game's object loop without changing anything: each time the loop has worked out
 * where an object is on the picture (the moment it decides whether to draw it), the watch notes
 * the object, that place and its frame. Records read after the loop are not the same: some
 * objects are moved again later in the frame, and the game drew them where the loop had them.
 */
export class ObjectWatch {
  /** False when the ROM is not the one the addresses were read from: nothing is watched. */
  readonly known: boolean;
  private building: Seen[] = [];
  private built: Seen[] = [];
  private shown: Seen[] = [];
  /** Frames begun since the loop last finished. */
  private idle = 0;
  private readonly machine: Watched;
  private readonly facts: EccoObjectFacts;

  constructor(machine: Watched, facts: EccoObjectFacts) {
    this.machine = machine;
    this.facts = facts;
    const rom = machine.rom;
    this.known = facts.expect.every(([at, w]) => at + 2 <= rom.length && word(rom, at) === w);
    if (!this.known) return;
    machine.onExec(facts.loopStart, () => {
      this.building = [];
    });
    for (const pc of facts.placed) machine.onExec(pc, () => this.note());
    machine.onExec(facts.loopEnd, () => {
      this.built = this.building;
      this.building = [];
      this.idle = 0;
    });
  }

  private note(): void {
    const { rom, ram, cpu } = this.machine;
    const facts = this.facts;
    const ptr = cpu.r[10] >>> 0;
    if ((ptr & 0xff0000) !== 0xff0000 || this.building.length >= MAX_OBJECTS) return;
    const at = ptr & 0xffff;
    if (at + 0x80 > ram.length) return;
    const x = (cpu.r[facts.xRegister] << 16) >> 16;
    const y = (cpu.r[facts.yRegister] << 16) >> 16;
    const [w, h] = facts.half(ram, at);
    const anim = place(rom, ram, long(ram, at + facts.animation), 6);
    this.building.push({
      at,
      kind: ram[at + facts.kind],
      x,
      y,
      near: x >= -w && x <= w + 320 && y >= -h && y <= h + 224,
      hidden: facts.hidden(ram, at),
      pieces: anim
        ? framePieces(facts, rom, ram, long(anim[0], anim[1]), word(anim[0], anim[1] + 4), word(ram, at + facts.frame), facts.flags(ram))
        : [],
    });
  }

  /**
   * Call before each frame: the objects as the frame about to run will show them. When the main
   * loop is waiting for the blank, the blank sends the list the last finished loop built, so
   * that loop's objects are the ones; otherwise the picture keeps its sprites and so do these.
   */
  beforeFrame(): Seen[] {
    const pc = this.machine.cpu.pc >>> 0;
    if (++this.idle > STALE_AFTER) this.reset();
    else if (this.facts.noSprites(this.machine.ram)) this.shown = [];
    else if (pc >= this.facts.waitFrom && pc < this.facts.waitTo) this.shown = this.built;
    return this.shown;
  }

  /** Forget everything (the view went off, or a position was loaded). */
  reset(): void {
    this.building = [];
    this.built = [];
    this.shown = [];
  }
}

/** Bytes of tiles the extra sprites can use (as video memory: 2,048 tiles). */
export const TILE_BANK = 0x10000;

/**
 * Fills `entry` (four numbers a sprite, as the renderer's extraEntry, counted from the console
 * picture's top-left) and `bank` (their tiles, copied from where the game would send them from)
 * with the pieces of the objects the game did not draw itself, at the places its loop had them.
 * Returns the count. The first in the list is in front, as in the game's own sprite list.
 */
export function placeSeen(
  rom: Uint8Array,
  ram: Uint8Array,
  vram: Uint8Array,
  seen: readonly Seen[],
  entry: Int16Array,
  bank: Uint8Array,
): number {
  let n = 0;
  let tile = 0;
  for (const o of seen) {
    if (o.hidden || o.near) continue;
    let last = -1;
    let lastTile = 0;
    for (const p of o.pieces) {
      if (n * 4 + 4 > entry.length) return n;
      if (p.tiles !== last || p.vram) {
        const from: [Uint8Array, number] | null = p.vram
          ? p.tiles + p.count * 32 <= vram.length
            ? [vram, p.tiles]
            : null
          : place(rom, ram, p.tiles, p.count * 32);
        if (!from || (tile + p.count) * 32 > bank.length) continue;
        bank.set(from[0].subarray(from[1], from[1] + p.count * 32), tile * 32);
        last = p.vram ? -1 : p.tiles;
        lastTile = tile;
        tile += p.count;
      }
      const k = n++ << 2;
      entry[k] = o.x + p.dx;
      entry[k + 1] = o.y + p.dy;
      entry[k + 2] = p.size;
      entry[k + 3] = p.attr | lastTile;
    }
  }
  return n;
}
