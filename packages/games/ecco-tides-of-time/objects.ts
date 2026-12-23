// Ecco: The Tides of Time's objects: the fish, enemies, crystals, shells and other dolphins the
// game keeps in work RAM, read so that the wide view can draw the far ones in the margins. The
// reading itself is shared with Ecco the Dolphin (shared/eccoobjects.ts); this file holds this
// game's addresses. Pure.
//
// The public disassembly (Cokie1/Ecco-The-Dolphin-Tides-Of-Time-Dissasembly-.IDB) names the list
// heads at $FFCFB4 to $FFCFD0, the records from $FFB134 in steps of $80 and the sprite table at
// $FFA200. The rest was read from the game's own routines:
//   The object loop is the routine at ROM $965F0 (it ends at $96CC6). It first runs every
//   object's own routine (the long at +$C), then draws two lists: the one at $FFCFB8 (ROM $969F8
//   to $96B5E) and the one at $FFCFBC (ROM $96B76 to $96C90). The other heads hold things this
//   loop does not draw.
//   A record ($80 bytes): +0 a long, the next record; +$C its routine; +$10 a word of flags (0
//   when the record is free; bit 14 it has a picture; bit 13 it can blink; bit 4 the loop found
//   it off the picture); +$24 x and +$28 y in the level, longs of 16.16 pixels (the loop uses
//   their high words); +$44 and +$48 half its width and height, the same; +$68 a pointer to its
//   animation (a long, the sprite set, then a word, which animation); +$6C a word, the frame;
//   +$7B not 0 while it blinks (it is then drawn only while the word at $FFA7CA is not 0).
//   The camera the loop uses (the level pixel at the console picture's top-left) is the words at
//   $FFAD9C and $FFAD9E. For each object with a picture the loop first steps its animation
//   (ROM $8F470), then has x and y on the picture in d4 and d5 and half the size in d3 and d6
//   (ROM $96A20 for the first list, $96B9E for the second), draws it when its middle is within
//   half its size of the picture and leaves it out otherwise.
//   Drawing is the routine at ROM $23B4 (its twin is at $20E0), handed the address of 14 bytes
//   (the loop fills them at $FFA58E): a word of flags (the loop copies the word at $FFA582: 0 in
//   the sea levels, $8000, in front of the planes, in the sky and the later levels), x, y, the
//   sprite set, the animation and the frame. A set of sort 0 has its tiles in the ROM (the game
//   sends them to video memory as it draws; readers at ROM $215C and $2402, the pieces at $222E
//   and $233C); any other first byte is a set whose tiles are loaded already (reader ROM $2042);
//   no set is a small picture from the table the long at $FFA564 points at (reader ROM $DC4).
//   Bits 11 and 12 of the flags mirror a frame; the object loop never sets them.
//   The main loop waits for the vertical blank at ROM $286E (until the word at $FFA528 is 0).
//   The game makes an object only when the camera nears its place and frees it again a little
//   outside the picture, so the margins can show only what the game has made.

import type { EccoObjectFacts, Watched, Seen } from "../shared/eccoobjects.ts";
import { ObjectWatch as SharedWatch, framePieces, place } from "../shared/eccoobjects.ts";
import { s8, s16 as signedWord, u16 as word, u32 as long } from "../shared/bytes.ts";

export type { Piece, Seen } from "../shared/eccoobjects.ts";
export { TILE_BANK, framePieces, placeSeen } from "../shared/eccoobjects.ts";

/** The two lists the game draws, in the order it draws them. */
export const LIST_FIRST = 0xcfb8;
export const LIST_SECOND = 0xcfbc;
/** Words: the level pixel at the console picture's top-left, as the object loop uses it. */
export const CAMERA_X = 0xad9c;
export const CAMERA_Y = 0xad9e;
/** Word: the flags the loop hands the draw routine with every object. */
export const DRAW_FLAGS = 0xa582;
/** Word: not 0 on the frames a blinking object is shown. */
export const BLINK_ON = 0xa7ca;
/** The game's sprite list in work RAM (sent to the chip at the blank). */
export const SPRITE_LIST = 0xa200;
/** Long: the level's table of small pictures. */
export const SMALL_PICTURES = 0xa564;
export const RECORD_BYTES = 0x80;
export const RECORD_FLAGS = 0x10;
export const RECORD_X = 0x24;
export const RECORD_Y = 0x28;

export const FACTS: EccoObjectFacts = {
  loopStart: 0x965f0,
  loopEnd: 0x96cc6,
  placed: [0x96a20, 0x96b9e],
  xRegister: 4,
  yRegister: 5,
  waitFrom: 0x286e,
  waitTo: 0x2874,
  expect: [
    [0x965f0, 0x4e56],
    [0x96cc6, 0x4e5e],
    [0x96a20, 0x08aa],
    [0x96b9e, 0x3003],
    [0x286e, 0x4a78],
    [0x23b4, 0x206f],
  ],
  // The first of two bytes after the flags that differ from one sort of object to another.
  kind: 0x12,
  animation: 0x68,
  frame: 0x6c,
  half: (ram, at) => [signedWord(ram, at + 0x44), signedWord(ram, at + 0x48)],
  hidden: (ram, at) => (ram[at + RECORD_FLAGS] & 0x20) !== 0 && ram[at + 0x7b] !== 0 && word(ram, BLINK_ON) === 0,
  noSprites: (ram) => word(ram, SPRITE_LIST) === 0,
  flags: (ram) => word(ram, DRAW_FLAGS),
  animationMask: 0xff,
  loaded: (sort) => sort !== 0,
  loadedCounted: true,
  smallPictures: SMALL_PICTURES,
};

// Identify each routine by its first bounds test, including when the game
// steps the animation and we read the result at a later instruction.
type SeparateObject = Seen & { routine: number };

// The other drawing routines run both inside and after the common loop. Collect up to
// the wait for the blank, when the game has finished the entire sprite list.
export class ObjectWatch extends SharedWatch {
  private pending: SeparateObject[] = [];
  private current: SeparateObject[] = [];
  private readonly source: Watched;

  constructor(machine: Watched) {
    super(machine, FACTS);
    this.source = machine;
    if (!this.known) return;
    const { ram, rom, cpu } = machine;
    const reg = (i: number) => (cpu.r[i] << 16) >> 16;
    const hook = (pc: number, opcode: number, fn: () => void) => {
      if (word(rom, pc) === opcode) machine.onExec(pc, fn);
    };
    const inside = (x: number, y: number, pad: number) => x > -pad && x < 320 + pad && y > -pad && y < 224 + pad;
    const add = (routine: number, at: number, x: number, y: number, near: boolean, set: number, anim: number, frame: number) => {
      if (this.pending.length >= 256) return;
      const pieces = framePieces(FACTS, rom, ram, set, anim, frame, word(ram, DRAW_FLAGS));
      // Secret Cave's particle has no object kind.
      const kind = routine === 0xc9c0c ? 0 : ram[at + FACTS.kind];
      if (pieces.length) this.pending.push({ routine, at, kind, x, y, near, hidden: false, pieces });
    };
    const animated = (routine: number, at: number, x: number, y: number, near: boolean, pointer: number, frame: number) => {
      const ptr = place(rom, ram, long(ram, pointer), 6);
      if (ptr) add(routine, at, x, y, near, long(ptr[0], ptr[1]), word(ptr[0], ptr[1] + 4), frame);
    };
    // Skylands and Gateway ($C977A) clamp the animation to at least frame four.
    hook(0xc9790, 0x0c41, () => {
      const at = cpu.r[9] & 0xffff,
        x = reg(1),
        y = reg(2);
      animated(0xc9790, at, x, y, inside(x, y, 64), at + 0x68, Math.max(4, signedWord(ram, at + 0x6c)));
    });
    // Secret Cave has its own parallax calculation and a shorter record.
    hook(0xc9c0c, 0x0c45, () => {
      const at = cpu.r[10] & 0xffff,
        x = reg(5),
        y = reg(3);
      // a4 advances by $14 per particle ($C9C66). a2 holds the shared animation.
      animated(0xc9c0c, cpu.r[12] & 0xffff, x, y, inside(x, y, 64), at + 8, ram[at + 0x16]);
    });
    // Fish City ($97732-$97790) flips the small picture according to the sign of d3.
    hook(0x97732, 0x0c45, () => {
      const at = cpu.r[10] & 0xffff,
        x = reg(5),
        y = ((word(ram, at + RECORD_Y) - word(ram, CAMERA_Y)) << 16) >> 16;
      const frame = word(ram, at + 0x6c);
      add(0x97732, at, x, y, inside(x, y, 9), 0, 0, cpu.r[3] > 0 ? frame | 0x800 : cpu.r[3] < 0 ? frame & ~0x800 : frame);
    });
    // Gravitorbox steps the animation only after both bounds tests pass. Use the
    // held frame outside and the newly stepped frame inside.
    hook(0xb6742, 0x3003, () => {
      const at = cpu.r[10] & 0xffff,
        x = reg(3),
        y = ((word(ram, at + RECORD_Y) - word(ram, CAMERA_Y)) << 16) >> 16;
      const w = reg(4),
        h = signedWord(ram, at + 0x48);
      if (x < -w || x > 320 + w || y < -h || y > 224 + h) animated(0xb6742, at, x, y, false, at + 0x68, word(ram, at + 0x6c));
    });
    hook(0xb678e, 0x3038, () => {
      const at = cpu.r[10] & 0xffff;
      animated(0xb6742, at, reg(3), reg(4), true, at + 0x68, word(ram, at + 0x6c));
    });
    hook(0x9edba, 0x0c41, () => {
      const at = cpu.r[8] & 0xffff,
        x = reg(1),
        y = reg(2);
      add(0x9edba, at, x, y, inside(x, y, 32), 0x1e54e8, word(ram, at + 0x6e), word(ram, at + 0x6c));
    });
    // On falling from Tube of Medusa ($C4816), four particles and two halves.
    // Only the game starts new particles. Keep existing offsets until it does.
    const halves = (near: boolean) => {
      const at = cpu.r[10] & 0xffff;
      const x = reg(5),
        y = reg(6),
        gap = ram[at + 0x7a] * 4;
      for (let i = at + 0x5c; i < at + 0x68; i += 3) {
        if (near || ram[i + 2]) add(0xc4840, i, x + s8(ram, i), y + s8(ram, i + 1), near, 0x1dfcbc, 3, ram[i + 2]);
      }
      add(0xc4840, at, x, y + gap, near, 0x1e1e14, 1, 0);
      add(0xc4840, at, x, y - gap, near, 0x1e1e14, 2, 0);
    };
    hook(0xc4840, 0x0c45, () => {
      if (!inside(reg(5), reg(6), 64)) halves(false);
    });
    hook(0xc4904, 0x3038, () => halves(true));
  }

  /** Objects drawn outside the shared loop, paired with the upcoming picture. */
  get otherObjects(): readonly SeparateObject[] {
    return this.current;
  }

  override beforeFrame(): Seen[] {
    const common = super.beforeFrame();
    const { cpu, ram } = this.source;
    if (cpu.pc >= FACTS.waitFrom && cpu.pc < FACTS.waitTo) {
      this.current = this.pending;
      this.pending = [];
    }
    if (FACTS.noSprites(ram)) this.current = [];
    return this.current.length ? common.concat(this.current) : common;
  }

  override reset(): void {
    super.reset();
    this.pending = [];
    this.current = [];
  }
}
