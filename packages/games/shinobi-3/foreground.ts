import type { Genesis } from "../../machine/src/genesis.ts";
import { u16 } from "../shared/bytes.ts";
import { playCamera } from "./wideview.ts";

// Only full plane A tiles below the window. Their ink shows scenery
// as well as platforms, not collision. Read the chip's scroll so the
// picture still lines up on frames when the chip trails the camera.
export function foreground(m: Genesis) {
  const x = playCamera(m);
  if (x < 0 || m.ram[0x37a6] !== 0 || m.ram[0x37a8] > 2) return;
  const v = m.vdp.vram,
    y = m.vdp.vsram[0] & 511;
  const left = Math.ceil(x / 8),
    top = Math.ceil((y + 24) / 8);
  const cells = [left * 8 - x, top * 8 - y];
  const shades = new Map<number, number>();
  for (let j = top; j < top + 24; j++)
    for (let i = left; i < left + 39; i++) {
      const tile = u16(v, 0xc000 + 2 * ((j & 63) * 64 + (i & 63))) & 2047;
      let shade = shades.get(tile);
      if (shade === undefined) {
        let n = 0;
        for (let k = 0; k < 32; k++) {
          const b = v[tile * 32 + k];
          if (b & 15) n++;
          if (b >> 4) n++;
        }
        shade = n === 0 ? 0 : n < 32 ? 1 : 2;
        shades.set(tile, shade);
      }
      cells.push(shade);
    }
  return cells;
}
