// The Strike games' moving things (enemy vehicles, guns, soldiers, people to rescue, pick-ups,
// shots, explosions: every object the game draws as sprites), read where the game's own sprite
// routine reads them, so that the wide view can draw the ones the game leaves out past the
// console's picture. Pure. Never writes the game's memory: the machine's `onExec` hook only looks.
//
// Found by watching which code writes the chip's sprite table (no public disassembly of the game
// was found). Desert Strike's
// addresses (Jungle Strike shares the routines at other places and offsets, given as its own facts:
// JUNGLE_SPRITES in ../jungle-strike/module.ts):
//   The game keeps its live objects in one list: the long at $FF2510 is the first, each object's
//   long at +0 the next (0 ends it). An object's +$26 bit 2 says "drawn this frame"; +$28 a long to
//   its position record (x at +0, y at +4, height at +8: whole pixels in the high words); +$52 a
//   word, its number of sprite objects less one, and from +$54 a long to each.
//   Once a frame the cull loop ($7400) tests each object's ground point less its height against a
//   box held at $FF1AE8 (top, left, bottom, right in world pixels: the camera to 448 pixels right
//   and 352 down, which is the console's picture and 64 pixels round it; routine $8A2C): inside,
//   bit 2 is set ($752E); outside it is cleared ($74FE) and the object stays alive, unless its +$14
//   bit 6 says to drop it then. The game makes an object from its "things" record as the camera
//   nears it, so the list holds what is near: live objects were seen up to about 650 pixels past the
//   picture's edge, most
//   within 400. Nothing further out is drawn: the game has nothing there.
//   In the vertical blank the draw loop ($7DC0 to $7E30) writes, for each drawn object, its sprite
//   objects' pieces straight into the chip's sprite table (routine $BF46; there is no copy in work
//   RAM). A sprite object: +0 a long to its frame record (+$12 the pieces less one, +$16 an offset
//   into the piece buffer); +$1A a word ored into the attribute when +$22 bit 6 is set; +$1C and
//   +$1E the place the game last worked out (routine $A302: the position record less the camera
//   words $FF1AF2 and $FF1AF0, and in y less the height and the word at +$20 unless +$22 bit 2 is
//   set, the shadow); +$2E a long to the piece buffer, 8 bytes a piece: y, size and link, the
//   chip's attribute word (tile included), x, with 128 added to each place. Each sprite object has
//   its own tiles in video memory, sent there when its frame changes (routine $C16E), so a far
//   object's tiles are still there.
//   A piece is drawn at its buffer place plus the object's place less 128. The priority bit of each
//   piece is worked out again whenever the object is placed (routine $C062, test $BFEA): four test
//   points by the piece's size (a table at $C526), and where one of the last two lies on a cell of
//   the ground's height map (the long at $FF0004: a word a cell, 64 by 64, the world modulo 512
//   pixels, filled as structures are copied to the plane) whose word is not below the point's
//   ground line, the piece goes behind. A far object's buffer keeps the bit from when it was last
//   placed, often never, so the reading works it out again the same way.

import { s16 as signed, u16 as word, u32 as long } from "../shared/bytes.ts";
import type { Thing } from "./objects.ts";

/** Where the game keeps its objects and when it draws them. Work-RAM addresses are their low 16 bits. */
export interface SpriteFacts {
  /** The long naming the first live object. */
  list: number;
  /** The draw loop's first instruction and the one after its end. */
  drawStart: number;
  drawEnd: number;
  /** Camera words the game takes from an object's place: x and y. */
  cameraX: number;
  cameraY: number;
  /** A long to the ground's height map: a word a cell, 64 by 64 cells of 8 pixels, the world modulo 512 pixels. */
  heights: number;
  /** Four words: the world rectangle the ground's planes hold now (top, left, bottom, right, pixels); null where not read. */
  window: number | null;
  /** Three words added to a test point's x and y and to its ground y (null: the camera words alone make the world point). */
  nudge: number | null;
  /** ROM: the test points, per sprite size four pairs of words (x then y from the piece's corner). */
  points: number;
  /** Offsets in a live object: its flags byte (bit 2 drawn this frame), the long to its position record, the word of its sprite objects less one and the first long to them. */
  object: { flags: number; position: number; subs: number; subsFrom: number };
  /** The flags byte's bit 7 places the object on the picture, not in the world (Desert Strike's messages). */
  picture: boolean;
  /** A byte of the object whose bit 0 says only its first sprite object is drawn (null: none). */
  firstOnly: number | null;
  /** The whole-object test's lift of the ground line: the frame record's word +$0A, or the first size's third point in `points`. */
  wholeLift: "frame" | "points";
  /** A rule of its own that puts a test point behind: while the long at `long` is at least `min`, any point `line` pixels or more down the picture (null: none). */
  lowBehind: { long: number; min: number; line: number } | null;
  /** Leave out a sprite object the game has not yet written to the chip since it was made (its long +$14, the chip address the writer stores, still 0): its frame and buffer are a default and its tiles were never sent. */
  unseen: boolean;
  /** The words at some of the addresses above in the ROM they were read from; another revision is left alone. */
  expect: [number, number][];
}

/** Desert Strike. */
export const DESERT_SPRITES: SpriteFacts = {
  list: 0x2510,
  drawStart: 0x7dc0,
  drawEnd: 0x7e30,
  cameraX: 0x1af2,
  cameraY: 0x1af0,
  heights: 0x0004,
  window: 0x1ab0,
  nudge: 0x1b02,
  points: 0xc526,
  object: { flags: 0x26, position: 0x28, subs: 0x52, subsFrom: 0x54 },
  picture: true,
  firstOnly: null,
  wholeLift: "frame",
  lowBehind: null,
  unseen: false,
  // movem.l at $7DC0; movea.l #$FF2510,a0; the draw call bsr $BF46; the end's move.w ($FF25BC).
  expect: [
    [0x7dc0, 0x48e7],
    [0x7dc4, 0x207c],
    [0x7dc6, 0x00ff],
    [0x7dc8, 0x2510],
    [0x7e14, 0x6100],
    [0x7e30, 0x3039],
    [0xbf46, 0x48e7],
  ],
};

const MAX_OBJECTS = 128;
const MAX_SUBS = 16;
const MAX_PIECES = 64;
/** No draw for this many frames: the game is doing something else (a map screen, a briefing). */
const STALE_AFTER = 6;

/** One sprite piece as the chip's sprite table would hold it, its place counted from the console picture's top-left. */
export interface SpritePiece {
  x: number;
  y: number;
  size: number;
  attr: number;
  /** The place counted from its sprite object's own place (what stays when the object moves). */
  dx: number;
  dy: number;
  /** Read from this ROM frame record, its tile counted from the frame's own (an object the game has not drawn yet). */
  frame?: number;
}

/** A live object at the moment the game's draw loop began. */
export interface StrikeObject {
  /** Work-RAM address (low 16 bits) of the object. */
  at: number;
  /** The game draws it itself this frame. */
  drawn: boolean;
  /** Placed on the picture rather than in the world (a message, the status): never a margin's. */
  onPicture: boolean;
  /** Its pieces in the game's order, the first in front, at the place the game would draw them. */
  pieces: SpritePiece[];
}

/** Does a structure stand on this world pixel? (null: trust the game's map everywhere.) */
export type Covered = ((x: number, y: number) => boolean) | null;

/** Inside the rectangle of the world the ground's planes (and so the height map) hold now. */
function inWindow(ram: Uint8Array, facts: SpriteFacts, x: number, y: number): boolean {
  const w = facts.window;
  if (w === null) return false;
  return y >= signed(ram, w) && x >= signed(ram, w + 2) && y < signed(ram, w + 4) && x < signed(ram, w + 6);
}

/** The world point (x, y) and the ground line it is tested against, as routine $BFEA does: false when a building there stands in front. */
function inFront(_rom: Uint8Array, ram: Uint8Array, facts: SpriteFacts, x: number, y: number, ground: number, covered: Covered): boolean {
  if (!lowFront(ram, facts, y)) return false;
  const map = long(ram, facts.heights);
  if ((map & 0xff0000) !== 0xff0000) return true;
  const nudge = facts.nudge;
  const wx = x + (nudge === null ? 0 : signed(ram, nudge));
  const wy = y + (nudge === null ? 0 : signed(ram, nudge + 2));
  // The map holds the world modulo 512 pixels, so far from the camera its cell can be another
  // place's: where the caller knows no structure stands, nothing is in front.
  if (covered && !covered(wx, wy) && !inWindow(ram, facts, wx, wy)) return true;
  const cell = ((wy & 0x1ff) >> 3) * 64 + ((wx & 0x1ff) >> 3);
  const at = (map & 0xffff) + cell * 2;
  if (at + 2 > ram.length) return true;
  const line = signed(ram, at);
  if (line <= 0) return true;
  return (((ground + (nudge === null ? 0 : signed(ram, nudge + 4))) & 0xfffc) << 16) >> 16 > line;
}

/** False where the game's own rule (`lowBehind`) puts a point at world y behind. */
function lowFront(ram: Uint8Array, facts: SpriteFacts, y: number): boolean {
  const low = facts.lowBehind;
  return !low || (long(ram, low.long) | 0) < low.min || y - signed(ram, facts.cameraY) < low.line;
}

/** The priority bit for a piece whose corner is (x, y) on the world and whose ground is `ground`: routine $C062's four test points, the last two of which can put it behind. */
function pieceInFront(
  rom: Uint8Array,
  ram: Uint8Array,
  facts: SpriteFacts,
  size: number,
  x: number,
  y: number,
  ground: number,
  covered: Covered,
): boolean {
  const t = facts.points + size * 16;
  for (let k = 0; k < 4; k++) {
    const tx = signed(rom, t + k * 4);
    const ty = signed(rom, t + k * 4 + 2);
    if (k >= 2 && !inFront(rom, ram, facts, x + tx, y + ty, ground + ty, covered)) return false;
    // The rule of the game's own that needs no map tests the first two points as well.
    if (k < 2 && facts.lowBehind && !lowFront(ram, facts, y + ty)) return false;
  }
  return true;
}

/**
 * The pieces of one object as the game's routine would write them with the records as they are
 * now, the priority worked out again as the game does when it places the object (see inFront
 * for `covered`).
 */
export function objectPieces(
  rom: Uint8Array,
  ram: Uint8Array,
  facts: SpriteFacts,
  at: number,
  covered: Covered = null,
  unseen = false,
): SpritePiece[] {
  const out: SpritePiece[] = [];
  const o = facts.object;
  const position = long(ram, at + o.position);
  if ((position & 0xff0000) !== 0xff0000) return out;
  const p = position & 0xffff;
  if (p + 12 > ram.length) return out;
  const camX = signed(ram, facts.cameraX);
  const camY = signed(ram, facts.cameraY);
  // Bit 7 of +$26: an object placed on the picture, not in the world.
  const onPicture = facts.picture && (ram[at + o.flags] & 0x80) !== 0;
  const ox = signed(ram, p) - (onPicture ? 0 : camX);
  const oy = signed(ram, p + 4) - (onPicture ? 0 : camY);
  const ground = signed(ram, p + 4);
  const height = signed(ram, p + 8);
  const subs = facts.firstOnly !== null && ram[at + facts.firstOnly] & 1 ? 0 : word(ram, at + o.subs);
  if (subs >= MAX_SUBS) return out;
  for (let i = 0; i <= subs; i++) {
    const sub = long(ram, at + o.subsFrom + i * 4);
    if ((sub & 0xff0000) !== 0xff0000) continue;
    const s = sub & 0xffff;
    if (s + 0x46 > ram.length) continue;
    const frame = long(ram, s) & 0xffffff;
    const buffer = long(ram, s + 0x2e);
    if (frame + 0x18 > rom.length || (buffer & 0xff0000) !== 0xff0000) continue;
    // (One the game draws this frame gets its frame as it is written.) Not yet drawn: its frame is
    // already the one the game will first draw, but the buffer and tiles are not; `unseen` reads
    // only those, their pieces from the ROM frame as $C16E copies them (read after the frame, when
    // the cull may already have marked it to be drawn next).
    const fromRom = facts.unseen && (unseen || !(ram[at + o.flags] & 0x04)) && long(ram, s + 0x14) === 0;
    if (fromRom !== unseen) continue;
    if (fromRom && frame + 0x28 > rom.length) continue;
    const flags = ram[s + 0x22];
    // Bit 2: drawn on the ground (the shadow); otherwise lifted by the height and the word at +$20.
    const y = flags & 0x04 ? oy : oy - height - signed(ram, s + 0x20);
    // Bit 6: one test for the whole object, at its own point, its result ored into every piece.
    let or = 0;
    if (flags & 0x40)
      or =
        onPicture ||
        inFront(
          rom,
          ram,
          facts,
          ox + camX,
          y + camY,
          ground + signed(rom, facts.wholeLift === "frame" ? frame + 0x0a : facts.points + 0x0a),
          covered,
        )
          ? 0x8000
          : 0;
    const test = !(flags & 0x44) && !onPicture;
    const count = word(rom, frame + 0x12);
    if (count >= MAX_PIECES) continue;
    const from = fromRom ? rom : ram;
    let b = fromRom ? frame + 0x28 : (buffer & 0xffff) + word(rom, frame + 0x16);
    for (let k = 0; k <= count; k++, b += 8) {
      if (b + 8 > from.length) break;
      const dx = signed(from, b + 6) - 128;
      const dy = signed(from, b) - 128;
      const size = from[b + 2] & 0x0f;
      let attr = word(from, b + 4);
      if (test)
        attr = (attr & 0x7fff) | (pieceInFront(rom, ram, facts, size, ox + dx + camX, y + dy + camY, ground + dy, covered) ? 0x8000 : 0);
      const piece: SpritePiece = { x: ox + dx, y: y + dy, size, attr: attr | or, dx, dy };
      if (fromRom) piece.frame = frame;
      out.push(piece);
    }
  }
  return out;
}

/** What the watch needs of the machine (the Genesis has it all). */
export interface Watched {
  rom: Uint8Array;
  ram: Uint8Array;
  onExec(pc: number, fn: () => void): void;
}

/**
 * Follows the game's draw loop without changing anything: when it begins, every live object is
 * noted with the pieces the game's routine would write for it now. The loop runs in the vertical
 * blank, so the list it makes is the one the next frame shows.
 */
export class SpriteWatch {
  /** False when the ROM is not the one the addresses were read from: nothing is watched. */
  readonly known: boolean;
  /** Where a structure stands, for the priority of far pieces (see inFront); null trusts the game's map. */
  covered: Covered = null;
  private latest: StrikeObject[] = [];
  private idle = 0;
  private readonly machine: Watched;
  private readonly facts: SpriteFacts;

  constructor(machine: Watched, facts: SpriteFacts) {
    this.machine = machine;
    this.facts = facts;
    const rom = machine.rom;
    this.known = facts.expect.every(([at, w]) => at + 2 <= rom.length && word(rom, at) === w);
    if (!this.known) return;
    machine.onExec(facts.drawStart, () => {
      this.latest = readObjects(this.machine.rom, this.machine.ram, this.facts, this.covered);
      this.idle = 0;
    });
  }

  /** The objects as the draw loop last began (for tests: what the next frame will be given). */
  get seen(): readonly StrikeObject[] {
    return this.latest;
  }

  /** Call before each frame: the objects as the frame about to run shows them (none once the game stops drawing). */
  beforeFrame(): StrikeObject[] {
    if (++this.idle > STALE_AFTER) this.latest = [];
    return this.latest;
  }

  /** Forget everything (the view went off, or a position was loaded). */
  reset(): void {
    this.latest = [];
  }
}

/** Every live object with its pieces, in the game's list order. */
export function readObjects(rom: Uint8Array, ram: Uint8Array, facts: SpriteFacts, covered: Covered = null): StrikeObject[] {
  const out: StrikeObject[] = [];
  for (let a = long(ram, facts.list); a !== 0 && out.length < MAX_OBJECTS; a = long(ram, a & 0xffff)) {
    if ((a & 0xff0000) !== 0xff0000) break;
    const at = a & 0xffff;
    if (at + facts.object.subsFrom + 4 > ram.length) break;
    const flags = ram[at + facts.object.flags];
    out.push({
      at,
      drawn: (flags & 0x04) !== 0,
      onPicture: facts.picture && (flags & 0x80) !== 0,
      pieces: objectPieces(rom, ram, facts, at, covered),
    });
  }
  return out;
}

/**
 * Fills `entry` (four numbers a sprite, as the renderer's extraEntry, counted from the console
 * picture's top-left) with the pieces of the objects the game did not draw itself. Their tiles are
 * the game's own, in video memory. Returns the count. The first is in front, as in the game's list.
 */
export function placeFar(objects: readonly StrikeObject[], entry: Int16Array): number {
  let n = 0;
  for (const o of objects) {
    if (o.drawn || o.onPicture) continue;
    for (const p of o.pieces) {
      if (n * 4 + 4 > entry.length) return n;
      const k = n++ << 2;
      entry[k] = p.x;
      entry[k + 1] = p.y;
      entry[k + 2] = p.size;
      entry[k + 3] = p.attr;
    }
  }
  return n;
}

/**
 * A sprite frame's tiles from the ROM, 16 words a tile, as routine $C16E sends them to video
 * memory: from the long at +$24; packed when the word at +$1E is $16 (+$1C bytes once unpacked;
 * routine $64EA: a word of sixteen flags a tile, lowest first, a set flag a zero word, a clear one
 * the next word), otherwise the +$20 bytes as they are.
 */
export function frameTiles(rom: Uint8Array, frame: number): Uint16Array {
  const packed = word(rom, frame + 0x1e) === 0x16;
  const out = new Uint16Array(Math.min((packed ? word(rom, frame + 0x1c) : long(rom, frame + 0x20)) >> 1, 0x8000) & ~15);
  let p = long(rom, frame + 0x24);
  let flags = 0;
  for (let i = 0; i < out.length; i++) {
    if (p + 2 > rom.length) return out.subarray(0, i & ~15);
    if (packed && (i & 15) === 0) {
      flags = word(rom, p);
      p += 2;
    }
    if (packed && flags & (1 << (i & 15))) continue;
    out[i] = word(rom, p);
    p += 2;
  }
  return out;
}

/** The size number's bit that has the renderer read a piece's tiles from the map source's own bank (render.ts, MapSource.extraEntry). */
const FROM_BANK = 0x100;

/**
 * The level's things the game has not woken yet (no live object, armour left, one it wakes near
 * the camera rather than one kept inside a structure, not winched up), added to `entry` after its first `n`, each where it stands on the
 * ground and in the first frame of its kind's animation: the long at +$36 of its kind record
 * leads to the animation, whose +$E is the first frame; its pieces from +$28 on, 8 bytes each as
 * $C16E copies them (y, size, attribute with the tile counted from the frame's own, x; 128 added
 * to places). `bank` puts a frame's tiles in the module's tile bank and gives its first tile
 * there (-1: no room). Only things within `margin` pixels of the picture rectangle `view`
 * (left, top, right, bottom, counted from the console picture's top-left) are placed. Where the game
 * sends an object's tiles only when it first draws it (`facts.unseen`), a thing whose live object in
 * `objects` it has not drawn yet (no pieces read) is placed as it stands, in the frame it already
 * holds (the one the game will draw), tiles from the ROM the same way. Returns the new count.
 */
export function placeSleeping(
  rom: Uint8Array,
  ram: Uint8Array,
  facts: SpriteFacts,
  things: readonly Thing[],
  entry: Int16Array,
  n: number,
  bank: (frame: number) => number,
  view: [number, number, number, number],
  covered: Covered = null,
  objects: readonly StrikeObject[] = [],
): number {
  const camX = signed(ram, facts.cameraX);
  const camY = signed(ram, facts.cameraY);
  const margin = 64;
  for (const t of things) {
    if (t.taken || t.armour <= 0 || !t.wakes) continue;
    if (t.live) {
      if (!facts.unseen || !t.object) continue;
      // Not in `objects`: made since the draw loop last began, so not drawn yet either.
      const o = objects.find((o) => o.at === t.object);
      if (o && (o.drawn || o.onPicture || o.pieces.length)) continue;
      for (const p of objectPieces(rom, ram, facts, t.object, covered, true)) {
        if (n * 4 + 4 > entry.length) return n;
        if (p.x < view[0] - margin || p.y < view[1] - margin || p.x > view[2] + margin || p.y > view[3] + margin) continue;
        const base = bank(p.frame!);
        if (base < 0) continue;
        const e = n++ << 2;
        entry[e] = p.x;
        entry[e + 1] = p.y;
        entry[e + 2] = p.size | FROM_BANK;
        entry[e + 3] = (p.attr & 0xf800) | ((p.attr + base) & 0x7ff);
      }
      continue;
    }
    const { x, y } = t.moved ?? t;
    const ox = x - camX;
    const oy = y - camY;
    if (ox < view[0] - margin || oy < view[1] - margin || ox > view[2] + margin || oy > view[3] + margin) continue;
    if (t.record + 0x3a > rom.length) continue;
    // Only the kind's first sprite object, on the ground. A few things have more: a turret, a base, or
    // a lift (in Jungle Strike they wake 12 pixels higher with a base).
    const anim = long(rom, t.record + 0x36);
    if (anim < 0x200 || anim + 0x12 > rom.length) continue;
    const frame = long(rom, anim + 0x0e);
    if (frame < 0x200 || frame + 0x28 > rom.length) continue;
    const count = word(rom, frame + 0x12);
    if (count >= MAX_PIECES || frame + 0x28 + count * 8 + 8 > rom.length) continue;
    const base = bank(frame);
    if (base < 0) continue;
    for (let k = 0, b = frame + 0x28; k <= count; k++, b += 8) {
      if (n * 4 + 4 > entry.length) return n;
      const dx = signed(rom, b + 6) - 128;
      const dy = signed(rom, b) - 128;
      const size = rom[b + 2] & 0x0f;
      const attr = word(rom, b + 4);
      const front = pieceInFront(rom, ram, facts, size, x + dx, y + dy, y + dy, covered);
      const e = n++ << 2;
      entry[e] = ox + dx;
      entry[e + 1] = oy + dy;
      entry[e + 2] = size | FROM_BANK;
      entry[e + 3] = (attr & 0x7800) | ((attr + base) & 0x7ff) | (front ? 0x8000 : 0);
    }
  }
  return n;
}
