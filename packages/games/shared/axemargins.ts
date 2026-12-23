// Counts the pixels of the chip's sprites, between lines `yStart` and `yEnd`, that the wide picture
// shows in the right colour outside the console's screen, including the visible part of a piece
// crossing the edge.
import type { Genesis } from "../../machine/src/genesis.ts";
import { wideRenderer } from "../../wideview/render.ts";
import { s16, u16 } from "./bytes.ts";
export function marginPixels(g: Genesis, yStart: number, yEnd: number): number {
  const { reg, vram, cram } = g.vdp;
  const renderer = wideRenderer(g)!;
  const { pixels, levels, left, outWidth } = renderer;
  const bytes = new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength);
  const table = (reg[5] & 126) << 9;
  let matched = 0,
    index = 0;
  for (let i = 0; i < 80 && index < 80; i++) {
    const at = table + index * 8;
    const x = s16(vram, at + 6) - 128,
      y = (u16(vram, at) & 1023) - 128;
    const size = vram[at + 2],
      attr = u16(vram, at + 4);
    const width = 8 * (1 + ((size >> 2) & 3)),
      height = 8 * (1 + (size & 3));
    if (x < 0 || x + width > 320) {
      for (let col = 0; col < width; col++) {
        const sx = x + (attr & 2048 ? width - 1 - col : col);
        if ((sx >= 0 && sx < 320) || sx + left < 0 || sx + left >= outWidth) continue;
        for (let row = 0; row < height; row++) {
          const sy = y + (attr & 4096 ? height - 1 - row : row);
          if (sy < yStart || sy >= yEnd) continue;
          const tile = (attr + (col >> 3) * (height >> 3) + (row >> 3)) & 2047;
          const pair = vram[tile * 32 + (row & 7) * 4 + ((col & 7) >> 1)];
          const c = col & 1 ? pair & 15 : pair >> 4;
          const colour = cram[((attr >> 9) & 48) + c];
          if (!c || !colour) continue;
          const dst = 4 * (sy * outWidth + left + sx);
          if (
            bytes[dst] === levels[(colour >> 1) & 7] &&
            bytes[dst + 1] === levels[(colour >> 5) & 7] &&
            bytes[dst + 2] === levels[(colour >> 9) & 7]
          )
            matched++;
        }
      }
    }
    index = vram[at + 3] & 127;
    if (!index) break;
  }
  return matched;
}
