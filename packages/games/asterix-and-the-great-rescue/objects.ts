import { s16, u16 } from "../shared/bytes.ts";

// The object builder at $2DA0 (Europe $2D42) skips records with a clear
// visibility word before uploading their art. Read the same frame even then.
// Keep the pixels private so the game's shared tile slots can be reused.
export function pieces(
  rom: Uint8Array,
  ram: Uint8Array,
  delta: number,
  cameraX: number,
  cameraY: number,
  margin: number,
  dest: Int16Array,
  tiles: Uint8Array,
  farOnly = true,
): number {
  let used = 0;
  let bytes = 0;
  const eu = delta !== 0;
  for (let a = 0xacb8 + delta; a < (eu ? 0xc7b6 : 0xc938); a += 0xc0) {
    const kind = s16(ram, a);
    if (kind < 0) break;
    const frame = u16(ram, a + 0x4a);
    if (!kind || (farOnly && u16(ram, a + 0x3a)) || frame === 0xffff) continue;
    const x = s16(ram, a + 4) - cameraX - 112;
    const y = s16(ram, a + 8) - cameraY - 112;
    const flip = frame >= 0x8000;
    const id = frame & 0x7fff;
    const second = id >= 0x154;
    const table = (second ? 0x34b7a : 0x32c22) - (eu ? 0x260 : 0);
    const index = (id - (second ? 0x154 : 0)) * 2;
    if (index >= u16(rom, table)) continue;
    const start = table + s16(rom, table + index);
    const count = u16(rom, start) + 1;
    if (count > 80 || start < table || start + 2 + count * 8 > rom.length) continue;
    let source = (second ? 0x12ca48 : 0xf4788) - (eu ? 0xc2e : 0) + u16(rom, start + 6) * 32;
    for (let i = 0, p = start + 2; i < count; i++, p += 8) {
      const size = rom[p + 2];
      if (size > 15) break;
      const width = ((size >> 2) + 1) * 8;
      const height = ((size & 3) + 1) * 8;
      const dx = s16(rom, p + 6);
      // Mirrored pieces pivot on the first tile, not its left edge.
      const left = x + (flip ? 8 - width - dx : dx);
      const top = y + s16(rom, p);
      const end = source + (width * height) / 2;
      if (end > rom.length) break;
      if (!farOnly || (left < 320 + margin && left + width > -margin && (left < 0 || left + width > 320))) {
        if (bytes + end - source > tiles.length || used * 4 >= dest.length) return used;
        tiles.set(rom.subarray(source, end), bytes);
        const attr = (rom[p + 3] << 8) | (flip ? 0x800 : 0) | (bytes >> 5);
        dest.set([left, top, size, attr], 4 * used++);
        bytes += end - source;
      }
      source = end;
    }
  }
  return used;
}
