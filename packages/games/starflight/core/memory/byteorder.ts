// Return addresses on the 68000 stack: a real one points just past a call instruction in the ROM.

import { u16 } from "../../../shared/bytes.ts";

/** True if `addr` is the address immediately after a 68000 call instruction in the ROM. */
export function followsCall(rom: Uint8Array, addr: number): boolean {
  if (addr & 1 || addr < 0x206 || addr > rom.length) return false;
  const w2 = u16(rom, addr - 2);
  if ((w2 & 0xff00) === 0x6100 && (w2 & 0xff) !== 0 && (w2 & 0xff) !== 0xff) return true; // bsr.s
  if (w2 >= 0x4e90 && w2 <= 0x4e97) return true; // jsr (An)
  const w4 = u16(rom, addr - 4);
  if (w4 === 0x6100 || w4 === 0x4eb8 || w4 === 0x4eba || (w4 >= 0x4ea8 && w4 <= 0x4eaf)) return true;
  return u16(rom, addr - 6) === 0x4eb9; // jsr abs.l
}
