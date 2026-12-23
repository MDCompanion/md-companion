// The HUD builder at $5060 copies five pieces from $5216. Check the
// complete group before moving any of it, keeping the pairs together.
import type { Genesis } from "../../machine/src/genesis.ts";
import { u16 } from "../shared/bytes.ts";

export function moveCounters(m: Genesis, width: number, height: number, set: Uint8Array, out: Int16Array) {
  const { reg, vram } = m.vdp;
  const base = (reg[5] & 126) << 9;
  for (let i = 0; i < 5; i++) {
    const p = base + 8 * i,
      t = 0x5216 + 8 * i;
    if (
      u16(vram, p) !== u16(m.rom, t) ||
      vram[p + 2] !== m.rom[t + 2] ||
      u16(vram, p + 4) !== u16(m.rom, t + 4) ||
      u16(vram, p + 6) !== u16(m.rom, t + 6)
    )
      return;
  }
  const dx = Math.round((16 * width) / 320) - 16;
  const dy = (gap: number) => Math.round((gap * height) / 224) - gap;
  const left = (width - 320) >> 1,
    top = (height - 224) >> 1;
  for (let i = 0; i < 5; i++) {
    const p = base + 8 * i;
    const bottom = i === 2 || i === 3;
    set[i] = 2;
    out[4 * i] = u16(vram, p + 6) - 128 - left + (i < 2 ? dx : width - 320 - dx);
    out[4 * i + 1] = u16(vram, p) - 128 - top + (bottom ? height - 224 - dy(8) : dy(i === 4 ? 16 : 12));
    out[4 * i + 2] = vram[p + 2];
    out[4 * i + 3] = u16(vram, p + 4);
  }
}

// Every piece reaches $33F0 after the game schedules the picture's tile
// transfer. Keep just those it rejects before $3408. $324E ends the list
// that will reach the chip at the next vertical interrupt.
export class Outside {
  private readonly pending = new Int16Array(80 * 4);
  private used = 0;
  private built = -1;
  constructor(m: Genesis) {
    if (u16(m.rom, 0x33f0) !== 0x0c40 || u16(m.rom, 0x3408) !== 0x36c1) return;
    m.onExec(0x31dc, () => {
      this.used = 0;
      this.built = -1;
    });
    m.onExec(0x33f0, ({ cpu }) => {
      const r = cpu.r,
        x = (r[0] << 16) >> 16,
        y = (r[1] << 16) >> 16;
      if ((x >= 96 && x <= 448 && y >= 96 && y <= 352) || this.used >= this.pending.length) return;
      this.pending[this.used++] = x - 128;
      this.pending[this.used++] = y - 128;
      this.pending[this.used++] = r[7] & 15;
      this.pending[this.used++] = r[8] | r[6];
    });
    m.onExec(0x324e, () => {
      this.built = m.frame;
    });
  }
  take(frame: number, out: Int16Array) {
    if (this.built !== frame - 1 || this.built < 0) return 0;
    out.set(this.pending.subarray(0, this.used));
    return this.used / 4;
  }
}
