// Aladdin's things not yet woken: the level's enemies and items the game has not made, each drawn
// as a still picture of the first frame it will show, where it will come alive. Pure.
//
// Read from the game's code (USA ROM):
//   - the waiting list: one type byte per block number, at $FFAE87 + (layout word >> 1), so each
//     block of the layout that holds a thing has a block number of its own. The spawner scans a
//     column or row of the layout at the picture's edge (routines $1AE406 and $1AE47E), and for a
//     non-zero byte calls the kind's maker from the long table at ROM $4154 (four bytes a kind),
//     clears the byte, and writes the block number to the new object's +$32 and the kind to +$34;
//   - where: the object's x is the block's left edge minus 16, its y the block's top plus 240 (the
//     slots' coordinates); a maker may move it a few pixels (`addi.w`/`subi.w` to +2 and +4);
//   - the maker loads a template with `lea (template).l,a6` ($1AE30A copies it): +2 the object's
//     +6 to +9 (+5: mirrored), +$A the colour bits (+$1E), +$C its animation (+$20) unless the maker
//     sets +$20 itself (`move.l #script,$20(a5)`);
//   - the animation (routine $1AC7C2): its first word is a ROM address holding the frame's
//     address; an $F7 byte right after it turns the thing to face Aladdin (mirrored when his x, at
//     $FF7E02, is less than its own; routine $1AD138);
//   - a frame (routine $1ABA0A draws it): word +0 the pieces less one; 12 bytes a piece from +6:
//     a word pointing at the piece's shape (+6 the sprite size bits, +8 width, +9 height), the x
//     and y bytes (128 added; mirrored as 256 minus x minus width), the piece's DMA source as
//     written to registers 21-23 (+5, +7, +9) and the piece's tile count (+$A). The tiles are
//     sent from the ROM as they are (unpacked).

/** Work-RAM offsets. */
export const WAITING = 0xae87;
const SLOTS = 0x7e40;
const SLOT_SIZE = 0x42;
const SLOT_COUNT = 32;
const ALADDIN_X = 0x7e02;
/** The kinds' makers in the ROM, four bytes a kind. */
const MAKERS = 0x4154;
/** An animation byte from here up is a command, not a frame. */
const FACE_ALADDIN = 0xf7;
/** The renderer's size bit for an extra sprite whose tiles come from the module's own bank. */
const FROM_BANK = 0x100;

function word(mem: Uint8Array, at: number): number {
  return (mem[at] << 8) | mem[at + 1];
}

function long(mem: Uint8Array, at: number): number {
  return ((word(mem, at) << 16) | word(mem, at + 2)) >>> 0;
}

/** What the game shows of a kind the moment it wakes: the frame's address, the maker's nudge, and how it faces. */
export interface KindArt {
  frame: number;
  dx: number;
  dy: number;
  /** The colour and priority bits of its pieces. */
  attr: number;
  mirrored: boolean;
  facesAladdin: boolean;
}

/** The first frame of a kind, read from its maker and template, or null where the maker is not one of the plain shapes read here. */
export function kindArt(rom: Uint8Array, kind: number): KindArt | null {
  const maker = long(rom, MAKERS + kind * 4);
  if (maker < 0x200 || maker + 0x40 > rom.length) return null;
  let template = -1;
  let script = -1;
  let dx = 0;
  let dy = 0;
  // Reads only straight-line makers, up to their first rts; a kind made elsewhere is not drawn.
  for (let p = maker; p < maker + 0x40; p += 2) {
    const op = word(rom, p);
    if (op === 0x4e75) break;
    if (op === 0x4df9 && template < 0) template = long(rom, p + 2);
    if (op === 0x2b7c && word(rom, p + 6) === 0x20 && script < 0) script = long(rom, p + 2);
    if ((op === 0x066d || op === 0x046d) && (word(rom, p + 4) === 2 || word(rom, p + 4) === 4)) {
      const v = op === 0x066d ? word(rom, p + 2) : -word(rom, p + 2);
      if (word(rom, p + 4) === 2) dx += v;
      else dy += v;
    }
  }
  if (template < 0x200 || template + 0x13 > rom.length) return null;
  // +2 is the object's +6: bit 3 there draws it on the screen's own coordinates (not a thing in the level).
  if (rom[template + 2] & 8) return null;
  // +$11 is the object's +$35 (upside down); none of the things read so far is.
  if (rom[template + 0x11]) return null;
  if (script < 0) script = long(rom, template + 0x0c);
  if (script < 0x200 || script + 3 > rom.length) return null;
  const at = word(rom, script);
  if (at < 0x200 || at + 4 > rom.length) return null;
  const frame = long(rom, at);
  if (frame < 0x200 || frame + 6 > rom.length) return null;
  return {
    frame,
    dx,
    dy,
    attr: word(rom, template + 0x0a) & 0xe000,
    mirrored: rom[template + 5] !== 0,
    facesAladdin: rom[script + 2] === FACE_ALADDIN,
  };
}

/** A frame's tiles as the game sends them to video memory, piece after piece, 32 bytes a tile; empty if the frame does not read. */
export function frameTiles(rom: Uint8Array, frame: number): Uint8Array {
  const pieces = word(rom, frame) + 1;
  if (pieces > 64 || frame + 6 + pieces * 12 > rom.length) return new Uint8Array(0);
  let count = 0;
  for (let k = 0; k < pieces; k++) count += word(rom, frame + 6 + k * 12 + 10);
  if (count > 256) return new Uint8Array(0);
  const out = new Uint8Array(count * 32);
  let to = 0;
  for (let k = 0, p = frame + 6; k < pieces; k++, p += 12) {
    const src = ((rom[p + 9] & 0x7f) << 17) | (rom[p + 7] << 9) | (rom[p + 5] << 1);
    const bytes = word(rom, p + 10) * 32;
    if (src + bytes > rom.length) return new Uint8Array(0);
    out.set(rom.subarray(src, src + bytes), to);
    to += bytes;
  }
  return out;
}

const known = new WeakMap<Uint8Array, Map<number, KindArt | null>>();

/** True when a live object came from block number `block` (it is drawn by the game, not here). */
function awake(ram: Uint8Array, block: number): boolean {
  for (let s = 1, at = SLOTS + SLOT_SIZE; s < SLOT_COUNT; s++, at += SLOT_SIZE)
    if (ram[at] && ram[at + 0x34] && word(ram, at + 0x32) === block) return true;
  return false;
}

/**
 * Adds to `entry` (four numbers a sprite, as the renderer's extraEntry, from the console picture's
 * top-left), after its first `n`, the pieces of every thing waiting within `margin` pixels of the
 * picture rectangle `view` (left, top, right, bottom, from the picture's top-left). `stride` and
 * `rows` are the layout's (bytes a block row, block rows); `cameraX`/`cameraY` the camera words.
 * `bank` puts a frame's tiles in the module's tile bank and gives its first tile there (-1: no
 * room). Returns the new count.
 */
export function placeSleeping(
  rom: Uint8Array,
  ram: Uint8Array,
  stride: number,
  rows: number,
  cameraX: number,
  cameraY: number,
  entry: Int16Array,
  n: number,
  bank: (frame: number) => number,
  view: [number, number, number, number],
  margin = 64,
): number {
  // World block range in view, in layout pixels (the picture's top-left is the camera plus 16).
  const left = cameraX + 16;
  const top = cameraY + 16;
  const c0 = Math.max(0, (left + view[0] - margin) >> 4);
  const c1 = Math.min(stride >> 1, ((left + view[2] + margin) >> 4) + 1);
  const r0 = Math.max(0, (top + view[1] - margin) >> 4);
  const r1 = Math.min(rows, ((top + view[3] + margin) >> 4) + 1);
  const aladdin = word(ram, ALADDIN_X);
  for (let row = r0; row < r1; row++) {
    for (let col = c0; col < c1; col++) {
      const block = word(ram, row * stride + col * 2) >> 1;
      if (WAITING + block > 0xffff) continue;
      const kind = ram[WAITING + block];
      if (!kind) continue;
      let arts = known.get(rom);
      if (!arts) known.set(rom, (arts = new Map()));
      if (!arts.has(kind)) arts.set(kind, kindArt(rom, kind));
      const art = arts.get(kind);
      if (!art || awake(ram, block)) continue;
      // The thing's place in the slots' coordinates, then on the picture (sprite places have 128 added).
      const x = col * 16 - 16 + art.dx;
      const y = row * 16 + 240 + art.dy;
      const mirrored = art.mirrored || (art.facesAladdin && aladdin < x);
      n = placeFrame(rom, ram, art.frame, x, y, mirrored, false, art.attr, bank(art.frame), entry, n, cameraX, cameraY, false);
    }
  }
  return n;
}

/**
 * Adds to `entry` the pieces of the game's live objects that its sprite writer leaves out because
 * they start beyond its range (from 319 pixels right of the picture's left edge, or 128 left of
 * it): a thing just woken in the right margin, drawn by its live frame and place. Returns the new count.
 */
export function placeCulled(
  rom: Uint8Array,
  ram: Uint8Array,
  cameraX: number,
  cameraY: number,
  entry: Int16Array,
  n: number,
  bank: (frame: number) => number,
): number {
  // Bit 0 of $FFF0F2: the game draws no objects this frame.
  if (ram[0xf0f2] & 1) return n;
  for (let s = 1, at = SLOTS + SLOT_SIZE; s < SLOT_COUNT; s++, at += SLOT_SIZE) {
    if (!ram[at] || ram[at + 6] & 8 || ram[at + 7] & 0x20) continue;
    const frame = long(ram, at + 0x14);
    if (frame < 0x200 || frame + 6 > rom.length) continue;
    n = placeFrame(
      rom,
      ram,
      frame,
      word(ram, at + 2),
      word(ram, at + 4),
      ram[at + 9] !== 0,
      ram[at + 0x35] !== 0,
      word(ram, at + 0x1e) & 0xe000,
      -2,
      entry,
      n,
      cameraX,
      cameraY,
      true,
      bank,
    );
  }
  return n;
}

/**
 * One frame's pieces at slot place (x, y), as routine $1ABA0A writes them: mirrored, upside down,
 * colour bits `attr`, tiles from `base` in the bank (-1: none; -2: ask `bank` once a piece is
 * needed). With `culledOnly`, only the pieces that routine leaves out. Returns the new count.
 */
function placeFrame(
  rom: Uint8Array,
  ram: Uint8Array,
  frame: number,
  x: number,
  y: number,
  mirrored: boolean,
  flipped: boolean,
  attr: number,
  base: number,
  entry: Int16Array,
  n: number,
  cameraX: number,
  cameraY: number,
  culledOnly: boolean,
  bank?: (frame: number) => number,
): number {
  if (base === -1) return n;
  const pieces = word(rom, frame) + 1;
  if (pieces > 64 || frame + 6 + pieces * 12 > rom.length) return n;
  const shakeY = word(ram, 0xf080);
  const shakeX = word(ram, 0xf082);
  let tile = 0;
  for (let k = 0, p = frame + 6; k < pieces; k++, p += 12) {
    const shape = word(rom, p);
    if (shape + 10 > rom.length) return n;
    let px = rom[p + 2];
    let py = rom[p + 3];
    if (mirrored) px = (-px - rom[shape + 8]) & 0xff;
    if (flipped) py = (-py - rom[shape + 9]) & 0xff;
    const sx = (px + x - cameraX) & 0xffff;
    const sy = (py + y - cameraY - 0x100) & 0xffff;
    const first = tile;
    tile += word(rom, p + 10);
    if (culledOnly && sx < 0x1bf && sy < 0x15f) continue;
    if (base === -2 && bank) base = bank(frame);
    if (base < 0 || n * 4 + 4 > entry.length) return n;
    const e = n++ << 2;
    entry[e] = (((sx - shakeX) << 16) >> 16) - 128;
    entry[e + 1] = (((sy + shakeY) << 16) >> 16) - 128;
    entry[e + 2] = (rom[shape + 6] & 0x0f) | FROM_BANK;
    entry[e + 3] = attr | (mirrored ? 0x0800 : 0) | (flipped ? 0x1000 : 0) | ((base + first) & 0x7ff);
  }
  return n;
}
