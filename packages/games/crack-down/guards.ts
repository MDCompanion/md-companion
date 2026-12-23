import { u16, u32 } from "../shared/bytes.ts";

// The normal actor path at $80B4 first checks for a special drawing
// mode in $B900. $81AC resolves a frame through four tables. The tile
// numbers are relative to the graphics bank currently in video memory.
export function guards(r: Uint8Array, rom: Uint8Array) {
  const last = u16(r, 0xe158),
    out: { i: number; x: number; y: number; attr: number; type: number; dormant: boolean }[] = [];
  if (last >= (0x4e00 - 0x3040) / 32) return out;
  for (let i = 0; i <= last; i++) {
    const p = 0x3040 + i * 32;
    const flags = r[p],
      type = r[p + 1],
      pose = r[p + 3],
      frame = r[p + 5];
    // Dormant records (bit 15) can resume in their saved pose. Vacant
    // or removed records (bit 14), and special builders, have no preview.
    if (flags & 64 || u16(r, 0xb900 + 2 * i) & 0xc000 || ![2, 3, 4, 5, 6, 7, 13].includes(type)) continue;
    const x = u16(r, p + 6),
      y = u16(r, p + 8),
      palette = u16(r, p + 10);
    if (x >= 512 || y >= 256 || palette > 3) continue;
    // Restrict the reader to the pose range seen on the route.
    if (pose > 26) continue;
    const j = type * 4;
    const counts = u32(rom, 0x252ae + j);
    if (!counts || counts + pose >= rom.length || frame >= rom[counts + pose]) continue;
    let step = frame;
    for (let k = 0; k < pose; k++) step += rom[counts + k];
    const pattern = u16(rom, u32(rom, 0x253d2 + j) + 2 * step);
    const shape = (pattern >> 8) & 15;
    if (shape !== 5) continue;
    const tile = u16(rom, u32(rom, 0x24e4c + j) + 2 * (pattern & 255));
    const bank = u16(rom, 0x75300 + type * 2);
    let n = 0;
    while (n < 8 && u16(r, 0xeb20 + 2 * n) && u16(r, 0xeb20 + 2 * n) !== bank) n++;
    if (n === 8 || !bank || u16(r, 0xeb20 + 2 * n) !== bank) continue;
    const attr = (tile + u16(r, 0xeb00 + 2 * n)) | ((pattern & 0x3000) >> 1) | (palette << 13);
    out.push({ i, x, y, attr, type, dormant: !!(flags & 128) });
  }
  return out;
}
