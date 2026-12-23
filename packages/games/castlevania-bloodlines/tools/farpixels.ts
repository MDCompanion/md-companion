import type { Genesis } from "../../../machine/src/genesis.ts";
import type { wideView } from "../wideview.ts";

const word = (r: Uint8Array, a: number) => r[a] * 256 + r[a + 1];

// Count non-transparent sprite pixels actually painted in their own palette
// beyond the console, independent of the renderer's sprite composition.
export function farPixels(m: Genesis, rules: ReturnType<typeof wideView>) {
  const { reg, vram: v, cram } = m.vdp;
  const table = (reg[5] & 126) << 9;
  const renderer = m.renderer!;
  let i = 0,
    left = 0,
    right = 0,
    wrapped = 0;
  for (let j = 0; j < 80; j++) {
    const at = table + i * 8,
      attr = word(v, at + 4),
      link = v[at + 3] & 127;
    const x = rules.spriteSet[i] ? rules.spriteEntry[i * 4] : word(v, at + 6) - 128;
    const y = (word(v, at) & 511) - 128;
    const w = 8 * (1 + ((v[at + 2] >> 2) & 3)),
      height = 8 * (1 + (v[at + 2] & 3));
    if (x >= 320 || x + w <= 0) {
      for (let dx = 0; dx < w; dx++) {
        const col = renderer.left + x + dx;
        if (col < 0 || col >= renderer.outWidth) continue;
        for (let dy = 0; dy < height; dy++) {
          if (y + dy < 32 || y + dy >= 224) continue;
          const sx = attr & 0x800 ? w - 1 - dx : dx,
            sy = attr & 0x1000 ? height - 1 - dy : dy;
          const tile = (attr + (sx >> 3) * (height / 8) + (sy >> 3)) & 2047;
          const pair = v[32 * tile + 4 * (sy & 7) + ((sx & 7) >> 1)];
          const colour = sx & 1 ? pair & 15 : pair >> 4;
          if (!colour) continue;
          const bgr = cram[((attr >> 9) & 48) + colour];
          const rgb = ((bgr >> 1) & 7) * 34 + ((bgr >> 5) & 7) * 34 * 256 + ((bgr >> 9) & 7) * 34 * 65536;
          if (rgb && (renderer.pixels[(y + dy) * renderer.outWidth + col] & 0xffffff) === rgb) {
            if (x < 0) left++;
            else right++;
            if (rules.spriteSet[i]) wrapped++;
          }
        }
      }
    }
    if (!link) break;
    i = link;
  }
  return { left, right, wrapped };
}
