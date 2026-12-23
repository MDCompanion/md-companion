// BattleTech's objects: the mechs, vehicles and turrets the game keeps in work RAM, read so that
// the wide view can draw the far ones in the margins and the map panel can mark them.
//
// Layout, read from the game's code and checked on the running game:
//   A list of solid objects at $FFF820: a word count, then 16 bytes an object from $FFF824:
//   a long pointer to the object's first piece record, its box in world pixels (left, top, right,
//   bottom) and two words; a pointer of 0 ends the list. The player's mech is in it (first, its
//   pieces at $FFD264).
//   A piece record is 26 bytes: +0 long frame (ROM), +4 x and +6 y on the console's picture
//   (kept up to date only while near), +8 the attribute's high bits (palette, flips), +$A a
//   word 1 when the frame is drawn mirrored left to right, +$C the depth word the sprites are
//   sorted by, +$10 its first tile in video memory, +$12 the frame whose tiles are loaded there
//   (0 while far, or when no tiles are left: the game then leaves the piece out), +$16 x and
//   +$18 y in the world. A mech is several records in a row (body,
//   arms, legs, shadow; an empty frame $C03E0 between); a vehicle or a turret is one.
//   A frame in the ROM: long piece count, long tile count, long x and y of the frame's anchor,
//   then 4 bytes a piece (x, y, size byte as the chip's, tiles in the piece), then the tiles,
//   32 bytes each, as the chip keeps them: the game copies them to video memory while the
//   object is near. So a far object's picture comes from the ROM whole. A frame whose piece
//   count is 0 is 20 bytes instead: the size byte, the x and y offsets and the first tile of one
//   sprite whose tiles the game keeps in video memory (most shots).
//   A vehicle or turret record is the start of a slot of $140 bytes (slots from $FFD750); a word
//   at +$54 is 2 once it is destroyed (the game stops drawing it but keeps it in the list for a
//   while, with its place no longer kept).
//   Pick-ups, shots and explosions are in a second pool (the loops at ROM
//   $5F06, $6800 and $14010 walk it): 30 records of $44 bytes from $FF0CB6, each beginning with a
//   piece record as above; live while the long at +$1C (its routine) is not 0; +$1A its type, 8 a
//   pick-up (+$3C which one) and 4 a flash or an explosion.
//   Shots in flight are in a third pool (readShots) and aircraft in the slots (readAircraft).
//   The game's routine at ROM $10128 turns a record into sprites; framePieces follows it.

import { s16 as signed, u16 as word, u32 as long } from "../shared/bytes.ts";

export const OBJECT_LIST = 0xf820;
export const PLAYER_PIECES = 0xd264;
/** The player's mech's facing, 0 (up) to 7, clockwise: found by walking in the eight directions. */
export const PLAYER_FACING = 0xd377;
const ENTRY = 16;
const MAX_OBJECTS = 40;
const RECORD = 26;
/** First vehicle or turret slot; the mechs' records (the player's and enemies') come before. */
export const SLOTS = 0xd750;
export const SLOT_STATE = 0x54;
const MAX_RECORDS = 12;
/** The frame the game gives an unused piece record. */
export const EMPTY_FRAME = 0x0c03e0;

export interface Piece {
  /** World pixel of the sprite's top-left corner. */
  x: number;
  y: number;
  /** The chip's size byte. */
  size: number;
  /** Attribute high bits (priority, palette, flips) from the record. */
  attr: number;
  /** Offset of the piece's first tile: in the ROM, or in video memory when `vram` is set. */
  tiles: number;
  /** Tiles in the piece. */
  count: number;
  /** The tiles are ones the game keeps in video memory (a frame of no pieces), not the ROM's. */
  vram?: boolean;
}

/**
 * What an object is: from the solid-object list (a mech, vehicle or turret), from the pool (a
 * pick-up, or a flash or explosion), from the projectile pool (a shot in flight and its shadow),
 * or an aircraft passing over.
 */
export type BtKind = "solid" | "pickup" | "shot" | "aircraft";

export interface BtObject {
  /** Work-RAM address (low 16 bits) of the first piece record. */
  at: number;
  kind: BtKind;
  player: boolean;
  /** A vehicle or turret the game has marked destroyed (still listed for a while). */
  destroyed: boolean;
  /** Middle of the box, world pixels. */
  x: number;
  y: number;
  box: { left: number; top: number; right: number; bottom: number };
  pieces: Piece[];
}

/**
 * The sprites of one frame drawn at a record's place, as the game's routine at ROM $10128 works
 * them out. `mirror` is the record's word +$A: the frame is drawn flipped left to right about
 * its anchor. A frame of no pieces is one sprite of tiles already in video memory.
 */
export function framePieces(rom: Uint8Array, frame: number, wx: number, wy: number, attr: number, mirror = false): Piece[] {
  if (frame <= 0x200 || frame + 20 > rom.length || frame === EMPTY_FRAME) return [];
  const n = long(rom, frame);
  if (n > 16) return [];
  const flip = mirror ? 0x800 : 0;
  if (n === 0) {
    const size = rom[frame + 7] & 0x0f;
    const word16 = (attr + word(rom, frame + 18)) & 0xffff;
    const ax = long(rom, frame + 8) | 0;
    const x = mirror ? wx + ax - (size & 0x0c) * 2 - 7 : wx - ax;
    return [
      {
        x,
        y: wy - (long(rom, frame + 12) | 0),
        size,
        attr: (word16 & 0xf800) | flip,
        tiles: (word16 & 0x7ff) * 32,
        count: ((size >> 2) + 1) * ((size & 3) + 1),
        vram: true,
      },
    ];
  }
  const ax = signed(rom, frame + 10);
  const ay = signed(rom, frame + 14);
  let tiles = frame + 16 + n * 4;
  const out: Piece[] = [];
  for (let i = 0; i < n; i++) {
    const p = frame + 16 + i * 4;
    const dy = (rom[p + 1] << 24) >> 24;
    const size = rom[p + 2] & 0x0f;
    const count = rom[p + 3];
    if (tiles + count * 32 > rom.length) break;
    const x = mirror ? wx + ax - ((rom[p] << 24) >> 24) - (size & 0x0c) * 2 - 7 : wx - ax + rom[p];
    out.push({ x, y: wy - ay + dy, size, attr: (attr & 0xf800) | flip, tiles, count });
    tiles += count * 32;
  }
  return out;
}

/** The sprites of the piece record at `rec`: its frame (a negative long is the frame's address negated) at its place in the world. */
function recordPieces(rom: Uint8Array, ram: Uint8Array, rec: number, attrOr = 0): Piece[] {
  let frame = long(ram, rec);
  if (frame >= 0x80000000) frame = -frame >>> 0;
  if (frame === 0 || frame >= 0x400000) return [];
  return framePieces(rom, frame, signed(ram, rec + 0x16), signed(ram, rec + 0x18), word(ram, rec + 8) | attrOr, word(ram, rec + 10) !== 0);
}

/** The objects in the game's solid-object list now, with their pieces (none without the ROM). */
export function readObjects(rom: Uint8Array | null, ram: Uint8Array): BtObject[] {
  const out: BtObject[] = [];
  for (let k = 0; k < MAX_OBJECTS; k++) {
    const e = OBJECT_LIST + 4 + k * ENTRY;
    if (e + ENTRY > 0xfffe) break;
    const ptr = long(ram, e);
    if ((ptr & 0xff0000) !== 0xff0000 || ptr === 0) break;
    const at = ptr & 0xffff;
    if (at + RECORD > 0xfffe) break;
    if (out.some((o) => o.at === at)) continue;
    const destroyed = at >= SLOTS && at + SLOT_STATE < 0xfffe && word(ram, at + SLOT_STATE) !== 0;
    const pieces: Piece[] = [];
    for (let r = 0; r < MAX_RECORDS; r++) {
      const rec = at + r * RECORD;
      if (rec + RECORD > 0xfffe) break;
      const frame = long(ram, rec);
      if (frame === 0 || frame >= 0x400000) break;
      if (frame === EMPTY_FRAME) continue;
      if (rom) pieces.push(...recordPieces(rom, ram, rec));
    }
    const left = signed(ram, e + 4);
    const top = signed(ram, e + 6);
    const right = signed(ram, e + 8);
    const bottom = signed(ram, e + 10);
    out.push({
      at,
      kind: "solid",
      player: at === PLAYER_PIECES,
      destroyed,
      x: (left + right) >> 1,
      y: (top + bottom) >> 1,
      box: { left, top, right, bottom },
      pieces,
    });
  }
  return out;
}

/** The pool of pick-ups, shots and explosions: 30 records of $44 bytes. */
export const POOL = 0x0cb6;
export const POOL_RECORDS = 30;
export const POOL_BYTES = 0x44;
export const POOL_PICKUP = 8;
export const POOL_SHOT = 4;

/** The live pick-ups, flashes and explosions in the pool. */
export function readPool(rom: Uint8Array | null, ram: Uint8Array): BtObject[] {
  const out: BtObject[] = [];
  for (let k = 0; k < POOL_RECORDS; k++) {
    const at = POOL + k * POOL_BYTES;
    if (long(ram, at + 0x1c) === 0) continue;
    const type = word(ram, at + 0x1a);
    if (type !== POOL_PICKUP && type !== POOL_SHOT) continue;
    const frame = long(ram, at);
    if (frame <= 0x200 || frame === EMPTY_FRAME || (frame >= 0x400000 && frame < 0xffc00000)) continue;
    const x = signed(ram, at + 0x16);
    const y = signed(ram, at + 0x18);
    const pieces = rom ? recordPieces(rom, ram, at) : [];
    if (rom && pieces.length === 0) continue;
    out.push({
      at,
      kind: type === POOL_PICKUP ? "pickup" : "shot",
      player: false,
      destroyed: false,
      x,
      y,
      box: { left: x, top: y, right: x, bottom: y },
      pieces,
    });
  }
  return out;
}

/**
 * The projectile pool: 32 records of $80 bytes (the loops at ROM $3584 and $35EE walk it), live
 * while the long at +$36 (the projectile's table of frames) is not 0. Each holds two piece
 * records: the projectile at +0, drawn its height (+$46) above its place on the ground (+$3E,
 * +$42), and its shadow at +$1A, drawn on the ground while the long at +$3A is not 0.
 */
export const SHOTS = 0x244e;
export const SHOT_RECORDS = 32;
export const SHOT_BYTES = 0x80;
export const SHOT_FRAMES = 0x36;
export const SHOT_SHADOW = 0x1a;
export const SHOT_SHADOW_FRAMES = 0x3a;

/** The projectiles in flight, each with its shadow. */
export function readShots(rom: Uint8Array | null, ram: Uint8Array): BtObject[] {
  const out: BtObject[] = [];
  for (let k = 0; k < SHOT_RECORDS; k++) {
    const at = SHOTS + k * SHOT_BYTES;
    if (long(ram, at + SHOT_FRAMES) === 0 || long(ram, at) === 0) continue;
    const x = signed(ram, at + 0x16);
    const y = signed(ram, at + 0x18);
    const pieces: Piece[] = [];
    if (rom) {
      pieces.push(...recordPieces(rom, ram, at));
      if (long(ram, at + SHOT_SHADOW_FRAMES) !== 0) pieces.push(...recordPieces(rom, ram, at + SHOT_SHADOW));
      if (pieces.length === 0) continue;
    }
    out.push({ at, kind: "shot", player: false, destroyed: false, x, y, box: { left: x, top: y, right: x, bottom: y }, pieces });
  }
  return out;
}

/** The slots a vehicle, a turret or an aircraft can take: 22 of $140 bytes from $FFD750. */
export const SLOT_RECORDS = 22;
export const SLOT_BYTES = 0x140;
/** Long at +$A2 of a slot: its table of frames, 0 while the slot is free. */
export const SLOT_FRAMES = 0xa2;
/** The aircraft's table of frames (ROM): eight headings, three of them the mirror of another. */
export const AIRCRAFT_FRAMES = 0x040328;
const PRIORITY = 0x8000;

/**
 * Aircraft passing over: the slots whose table of frames is the aircraft's. The game keeps them
 * out of the solid-object list (ROM $1FD66) and sorts them in front of everything (ROM $1F7B0:
 * the depth word +$C is 30,000), so their sprites are given priority here.
 */
export function readAircraft(rom: Uint8Array | null, ram: Uint8Array): BtObject[] {
  const out: BtObject[] = [];
  for (let k = 0; k < SLOT_RECORDS; k++) {
    const at = SLOTS + k * SLOT_BYTES;
    if (long(ram, at + SLOT_FRAMES) !== AIRCRAFT_FRAMES || long(ram, at) === 0) continue;
    const x = signed(ram, at + 0x16);
    const y = signed(ram, at + 0x18);
    const pieces = rom ? recordPieces(rom, ram, at, PRIORITY) : [];
    if (rom && pieces.length === 0) continue;
    out.push({ at, kind: "aircraft", player: false, destroyed: false, x, y, box: { left: x, top: y, right: x, bottom: y }, pieces });
  }
  return out;
}

/** Bytes of tiles the extra sprites can use (as video memory: 2,048 tiles). */
export const TILE_BANK = 0x10000;

/**
 * Fills `entry` (four numbers a sprite, as the renderer's extraEntry, relative to the console
 * picture whose top-left is world (camX, camY)) and `bank` (their tiles, copied from the ROM, or
 * from video memory `vram` for a frame of no pieces) with the pieces of every object but the
 * player's. Returns the count. Aircraft in front of everything, then shots and explosions, then
 * lower objects in front of higher ones.
 */
export function placeObjects(
  rom: Uint8Array,
  objects: BtObject[],
  camX: number,
  camY: number,
  entry: Int16Array,
  bank: Uint8Array,
  vram?: Uint8Array,
): number {
  const rank = (o: BtObject) => (o.kind === "aircraft" ? 0 : o.kind === "shot" ? 1 : 2);
  const list = objects.filter((o) => !o.player && !o.destroyed).sort((a, b) => rank(a) - rank(b) || b.y - a.y);
  let n = 0;
  let tile = 0;
  for (const o of list) {
    for (const p of o.pieces) {
      const from = p.vram ? vram : rom;
      if (!from || p.tiles + p.count * 32 > from.length) continue;
      if (n * 4 + 4 > entry.length || (tile + p.count) * 32 > bank.length) return n;
      bank.set(from.subarray(p.tiles, p.tiles + p.count * 32), tile * 32);
      const k = n++ << 2;
      entry[k] = p.x - camX;
      entry[k + 1] = p.y - camY;
      entry[k + 2] = p.size;
      entry[k + 3] = p.attr | tile;
      tile += p.count;
    }
  }
  return n;
}
