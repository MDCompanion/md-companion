// A local map of the foreground actually shown. The 64 by 32 plane wraps
// vertically too. Track the row across that wrap as in tools/levels.ts.
import type { Genesis } from "../../machine/src/genesis.ts";
import type { WatchFeed } from "../../machine/src/game.ts";
import { u16 } from "../shared/bytes.ts";
import { LEVEL, playCamera, cameraRange } from "./wideview.ts";

export const WIDTH = 100,
  HEIGHT = 56,
  TRAIL = "taz-trail";
export function watch(m: Genesis, feed: WatchFeed) {
  const seen = new Map<number, number>();
  let level = 0,
    lastX = -1,
    y = 0,
    frame = -1;
  function reset() {
    seen.clear();
    level = 0;
    lastX = -1;
    frame = -1;
    y = 0;
  }
  return {
    reset,
    afterFrame() {
      const x = playCamera(m),
        id = u16(m.ram, LEVEL);
      if (x < 0 || id > 18 || cameraRange(m)[1] === 704) {
        if (level) {
          reset();
          feed.push(TRAIL, { level: "0" });
        }
        return;
      }
      const raw = m.vdp.vsram[0] & 255;
      if (id !== level || m.frame <= frame || Math.abs(x - lastX) > 320) {
        reset();
        level = id;
        y = raw;
      } else y += ((raw - y + 384) & 255) - 128;
      frame = m.frame;
      if (lastX >= 0 && frame % 8) return;
      lastX = x;
      const left = Math.floor(x / 8),
        top = Math.floor(y / 8);
      const v = m.vdp.vram;
      // Ignore the flip bits. Each square describes how much ink is in
      // the tile, including decoration. It says nothing about collision.
      const ink = new Map<number, number>();
      for (let j = Math.ceil(y / 8); j < Math.floor((y + 224) / 8); j++)
        for (let i = Math.ceil(x / 8); i < Math.floor((x + 320) / 8); i++) {
          const tile = u16(v, 0xc000 + 2 * ((j & 31) * 64 + (i & 63))) & 2047;
          let shade = ink.get(tile);
          if (shade === undefined) {
            let n = 0;
            for (let k = 0; k < 32; k++) {
              const b = v[tile * 32 + k];
              if (b & 15) n++;
              if (b >> 4) n++;
            }
            shade = n === 0 ? 1 : n < 32 ? 2 : 3;
            ink.set(tile, shade);
          }
          seen.set(j * 65536 + i, shade);
        }
      const cells = new Uint8Array(WIDTH * HEIGHT);
      for (let j = 0; j < HEIGHT; j++)
        for (let i = 0; i < WIDTH; i++) cells[j * WIDTH + i] = seen.get((top + j - 14) * 65536 + left + i - 30) ?? 0;
      feed.push(TRAIL, { level: String(id) }, cells);
    },
  };
}
