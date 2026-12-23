// A cartridge routine can decode a frame without a second console. As in
// fantastic-dizzy/art.ts, only scratch storage is writable. No live bus,
// interrupts, devices or save memory. Stop at the first unmapped access.
import { M68k, type Bus } from "../../machine/src/m68k.ts";
import { u16 } from "./bytes.ts";

export function scratchCpu(rom: Uint8Array) {
  const bytes = new Uint8Array(65536);
  let fault = false;
  const bus: Bus = {
    read8(a) {
      a &= 0xffffff;
      if (a < rom.length) return rom[a];
      if (a >= 0xff0000) return bytes[a & 65535];
      fault = true;
      return 0;
    },
    read16(a) {
      a &= 0xffffff;
      if (a + 1 < rom.length) return u16(rom, a);
      if (a >= 0xff0000) return u16(bytes, a & 65535);
      fault = true;
      return 0;
    },
    write8(a, v) {
      if ((a & 0xffffff) >= 0xff0000) bytes[a & 65535] = v;
      else fault = true;
    },
    write16(a, v) {
      if ((a & 0xffffff) < 0xff0000) fault = true;
      else {
        bytes[a & 65535] = v >> 8;
        bytes[(a + 1) & 65535] = v;
      }
    },
  };
  const cpu = new M68k(bus);
  cpu.s = 1;
  cpu.imask = 7;
  return { cpu, bytes, ok: () => !fault && !cpu.halted };
}
