// Move complete sprite pieces without changing the chip's table. Positions in
// spriteEntry are relative to the console picture. The renderer adds the crop.
import { u16 } from "./bytes.ts";
import type { MapSource, WideRenderer } from "../../wideview/render.ts";
import type { Genesis } from "../../machine/src/genesis.ts";

export function movePiece(map: MapSource, index: number, x: number, y: number, size: number, attr: number): void {
  const p = index * 4;
  map.spriteSet[index] = 2;
  map.spriteEntry[p] = x;
  map.spriteEntry[p + 1] = y;
  map.spriteEntry[p + 2] = size;
  map.spriteEntry[p + 3] = attr;
}

// Both Ecco games lead their list with two 32 x 8 pieces per meter, right
// half first. The second row can be absent. Keep the game's choice of side.
export function eccoMeters(machine: Genesis, map: MapSource, r: WideRenderer): void {
  const { reg, vram } = machine.vdp;
  const base = (reg[5] & 0x7e) << 9;
  for (let i = 0, n = 0; n < 4; n++) {
    const at = base + i * 8;
    const attr = u16(vram, at + 4);
    const size = vram[at + 2];
    const x = (u16(vram, at + 6) & 511) - 128,
      y = (u16(vram, at) & 511) - 128;
    const tile = attr & 0x7ff;
    if (size !== 12 || !(attr & 0x8000) || (tile & 0x7f3) !== 0x400 || (y !== 10 && y !== 20)) break;
    const half = (tile & 4) === 0 ? 32 : 0;
    const start = x - half;
    const dest =
      start < 160 ? Math.round((start * r.outWidth) / 320) : r.outWidth - 64 - Math.round(((320 - start - 64) * r.outWidth) / 320);
    movePiece(map, i, dest + half - r.left, Math.round((y * r.outHeight) / 224) - r.top, size, attr);
    i = vram[at + 3] & 127;
    if (i === 0) break;
  }
}
