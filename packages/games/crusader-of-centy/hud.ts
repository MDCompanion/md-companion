// The leading run of high priority sprites at the top of the scrolling field.
// Check both icons, the counters and every health segment together. Leave other
// arrangements alone, including menus and incomplete sprite lists during a fade.
import type { Genesis } from "../../machine/src/genesis.ts";
import { u16 } from "../shared/bytes.ts";

export function placeHud(m: Genesis, flags: Uint8Array, entries: Int16Array, width: number, height: number) {
  const dx = (width - 320) >> 1,
    dy = (height - 224) >> 1;
  if (dx < 0 || dy < 0 || !(dx || dy)) return;
  const { vram: v, reg } = m.vdp;
  const table = (reg[5] & 126) << 9;
  const at = (i: number) => table + i * 8;
  const matches = (i: number, x: number, y: number, size: number, tile: number) => {
    const a = at(i);
    return (u16(v, a) & 511) === 128 + y && (u16(v, a + 6) & 511) === 128 + x && v[a + 2] === size && u16(v, a + 4) === tile;
  };
  if ((v[table + 3] & 127) !== 1 || !matches(1, 16, 8, 5, 0x80f0) || !matches(2, 32, 16, 4, 0x8082)) return;
  const end = v[at(1) + 3] & 127;
  if (end < 5 || end > 14 || !matches(end - 1, 120, 8, 5, 0x80ec) || !matches(end, 144, 16, 12, 0x8088)) return;
  for (let i = end; i >= 3; i--) {
    const a = at(i);
    if ((v[a + 3] & 127) !== i - 1) return;
    if (i >= end - 1) continue;
    const size = v[a + 2],
      tile = u16(v, a + 4);
    if (size & 3 || tile < 0x8080 || tile >= 0x8100 || !matches(i, 16 + 32 * (i - 3), 28, size, tile)) return;
  }
  for (let i = 1; i <= end; i++) {
    const a = at(i);
    flags[i] = 2;
    entries[i * 4] = (u16(v, a + 6) & 511) - 128 + (i >= end - 1 ? dx + 128 : -dx);
    entries[i * 4 + 1] = (u16(v, a) & 511) - 128 - dy;
    entries[i * 4 + 2] = v[a + 2];
    entries[i * 4 + 3] = u16(v, a + 4);
  }
}
