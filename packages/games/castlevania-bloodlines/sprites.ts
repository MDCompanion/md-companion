// The game itself sends things well outside the picture to the chip. Its two list
// walks accept object centres in [-120,439] and [-150,409] ($31EF4, $32096).
// But both writers mask each piece's x to nine bits. Catch x before the mask.
// Only a piece outside the console can need correcting. Keep the original order,
// size, flips, palette and animation, including effects and things leaving on the left.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { Vdp } from "../../machine/src/vdp.ts";

const BUFFER = 0xeeb0;
const word = (v: Uint8Array, a: number) => v[a] * 256 + v[a + 1];

// All three callbacks depend on this exact list layout. A cartridge with a
// different writer could put ordinary on-screen pieces in either margin.
export function hasSpriteLayout(rom: Uint8Array): boolean {
  return (
    word(rom, 0x31f24) === 0x23e9 &&
    word(rom, 0x31f26) === 0xfff8 &&
    word(rom, 0x31f2a) === BUFFER &&
    [0x31ff4, 0x32188].every((at) => word(rom, at) === 0x0240 && word(rom, at + 2) === 0x01ff)
  );
}

export class WrappedSprites {
  private readonly x = new Int16Array(80);
  constructor(machine: Genesis) {
    if (!hasSpriteLayout(machine.rom)) return;
    const beforeMask = (m: Genesis) => {
      const reg = m.cpu.r;
      const index = ((reg[9] & 0xffff) - BUFFER) >> 3;
      if (index >= 0 && index < 80) this.x[index] = (reg[0] << 16) >> 16;
    };
    machine.onExec(0x31ff4, beforeMask);
    machine.onExec(0x32188, beforeMask);
    // The backwards list copies its last entry into slot zero ($31F24).
    machine.onExec(0x31f24, (m) => {
      const last = ((m.cpu.r[9] & 0xffff) - BUFFER - 8) >> 3;
      this.x[0] = this.x[last] ?? 0;
    });
  }
  reset(): void {
    this.x.fill(0);
  }

  place(vdp: Vdp, set: Uint8Array, entry: Int16Array): void {
    set.fill(0);
    const table = (vdp.reg[5] & 126) << 9;
    for (let i = 0; i < 80; i++) {
      const raw = this.x[i];
      if (raw >= 0 && raw < 512) continue;
      const at = table + i * 8,
        v = vdp.vram;
      // The upload occurs between frames. Only accept the slot if its wrapped
      // coordinate reached the chip (x zero can be nudged to one at $32006).
      const shown = word(v, at + 6);
      if (shown !== (raw & 511) && !((raw & 511) === 0 && shown === 1)) continue;
      set[i] = 1;
      entry[i * 4] = raw - 128;
      entry[i * 4 + 1] = (word(v, at) & 511) - 128;
      entry[i * 4 + 2] = v[at + 2];
      entry[i * 4 + 3] = word(v, at + 4);
    }
  }
}
