// Where the 68000 is waiting: the return addresses on its stack. Pure.
//
// The game is ordinary machine code made of loops that call one another (main loop, exploring,
// battle, menus, the text box), and nearly every frame ends with the processor inside the
// routine that waits for the next picture. The return addresses below that wait say which loops
// are running, outermost first. A value on the stack counts as a return address only when it
// points just after a call instruction in the ROM, so saved registers and data are not mistaken
// for one (an interrupt's saved address is not one either, which is what we want).

import { u16 as rw } from "../shared/bytes.ts";

/** The stack's bottom: the ROM header's first long is 0, so the first push lands at $FFFFFC. */
export const STACK_BOTTOM = 0x10000;
/** How far up from the bottom the game's stack is ever read (it never gets near this deep). */
const STACK_DEPTH = 0x300;

const TRAP_5 = 0x4e45;

/** True if `addr` is the address just after a 68000 call instruction in the ROM. */
export function followsCall(rom: Uint8Array, addr: number): boolean {
  if (addr & 1 || addr < 0x206 || addr > rom.length) return false;
  const w2 = rw(rom, addr - 2);
  if ((w2 & 0xff00) === 0x6100 && (w2 & 0xff) !== 0 && (w2 & 0xff) !== 0xff) return true; // bsr.s
  if (w2 >= 0x4e90 && w2 <= 0x4e97) return true; // jsr (An)
  const w4 = rw(rom, addr - 4);
  if (w4 === 0x6100 || w4 === 0x4eb8 || w4 === 0x4eba || (w4 >= 0x4ea8 && w4 <= 0x4eaf)) return true; // bsr.w, jsr abs.w, jsr d16(pc), jsr d16(An)
  // The game's scripts ask for text with "trap #5" followed by a word (the message number); the
  // trap's handler moves the saved address past that word, so it then looks like this.
  if (w4 === TRAP_5) return true;
  return rw(rom, addr - 6) === 0x4eb9; // jsr abs.l
}

/**
 * The return addresses on the stack, outermost call first. `sp` is the stack pointer (any of
 * its 32 bits forms); work RAM is the 64 KB at $FF0000.
 */
export function stackChain(ram: Uint8Array, rom: Uint8Array, sp: number, max = 24): number[] {
  const top = sp & 0xffff;
  const chain: number[] = [];
  if (top < STACK_BOTTOM - STACK_DEPTH || top & 1) return chain;
  for (let at = STACK_BOTTOM - 4; at >= top && chain.length < max; at -= 2) {
    const v = ((ram[at] << 24) | (ram[at + 1] << 16) | (ram[at + 2] << 8) | ram[at + 3]) >>> 0;
    if (followsCall(rom, v)) {
      chain.push(v);
      at -= 2; // a return address is four bytes: the next one cannot overlap it
    }
  }
  return chain;
}

export const chainText = (chain: number[]) => chain.map((v) => v.toString(16).toUpperCase().padStart(6, "0")).join(">");
