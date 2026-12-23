import { u16 } from "../shared/bytes.ts";

// The radar and the game's item pass both consult these 32 slots. The last
// word changes before the act counter, so use the slots for individual marks.
export function sites(ram: Uint8Array) {
  const out = [];
  for (let a = 0x4e00; a < 0x4f00; a += 8) {
    const kind = u16(ram, a),
      x = u16(ram, a + 2),
      y = u16(ram, a + 4),
      state = u16(ram, a + 6);
    if (kind <= 3 && state <= 2 && x < 512 && y < 256) out.push({ kind, x, y, state });
  }
  return out;
}

// The item builder at $E0C6 selects a tile and a palette by type and state.
// Only the slot kinds seen in the first two acts, each a 2 by 2 tile piece.
export function itemPieces(ram: Uint8Array, rom: Uint8Array, camX: number, camY: number) {
  return sites(ram).map((s) => {
    const index = s.state * 12 + s.kind * 2;
    return { x: s.x - camX, y: s.y - camY + 88, attr: u16(rom, 0xe14c + index) | u16(rom, 0xe170 + index) };
  });
}

export function single(r: Uint8Array) {
  return u16(r, 0x3020) === 0xffff && u16(r, 0x3000) !== 0xffff;
}
