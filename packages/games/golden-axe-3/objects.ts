import type { Genesis } from "../../machine/src/genesis.ts";
import { u16 } from "../shared/bytes.ts";

// The game updates the counters by replacing art under three fixed sprites.
// Move only this group. Other pieces near the top include dialogue and actors.
export function counters(machine: Genesis, set: Uint8Array, entries: Int16Array, margin: number) {
  set.fill(0);
  if (margin <= 0) return;
  const { vram, reg } = machine.vdp;
  const table = (reg[5] & 126) << 9;
  for (let i = 0; i < 3; i++) {
    const at = table + i * 8;
    const x = 40 + 32 * i;
    if (u16(vram, at + 6) !== 128 + x || u16(vram, at) !== 140 || u16(vram, at + 4) !== 0x831e + 16 * i) return;
  }
  for (let i = 0; i < 3; i++) {
    const at = table + i * 8;
    set[i] = 2;
    entries[4 * i] = 40 + 32 * i - margin;
    entries[4 * i + 1] = 12;
    entries[4 * i + 2] = vram[at + 2];
    entries[4 * i + 3] = u16(vram, at + 4);
  }
}
