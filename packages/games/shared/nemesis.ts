// The Nemesis packing Sega's own games use for tile art: a word holding the tile count (top bit:
// each row is XORed with the one before), a table of codes for runs of one colour number, then a
// bit stream of those codes. Decoded here to read a font the ROM keeps packed (gamestyle.ts).

/** The tiles packed at `at`, or null when the bytes there are not a Nemesis block of at most `maxTiles`. */
export function unpackNemesis(rom: Uint8Array, at: number, maxTiles = 512): Uint8Array | null {
  if (at < 0 || at + 3 > rom.length) return null;
  const head = (rom[at]! << 8) | rom[at + 1]!;
  const xor = (head & 0x8000) !== 0;
  const tiles = head & 0x7fff;
  if (!tiles || tiles > maxTiles) return null;
  // The code table: a colour number (top bit set), then its codes (run length, code length, code).
  let p = at + 2;
  const table = new Map<number, [colour: number, run: number]>();
  let colour = 0;
  let b = rom[p++]!;
  while (b !== 0xff) {
    if (p >= rom.length || table.size > 256) return null;
    if (b & 0x80) colour = b & 0xf;
    else {
      const length = b & 0xf;
      if (!length || length > 8) return null;
      table.set((length << 8) | rom[p++]!, [colour, ((b >> 4) & 7) + 1]);
    }
    b = rom[p++]!;
  }
  let bit = p * 8;
  const read = (n: number) => {
    let v = 0;
    for (let i = 0; i < n; i++, bit++) v = (v << 1) | ((rom[bit >> 3]! >> (7 - (bit & 7))) & 1);
    return v;
  };
  const out = new Uint8Array(tiles * 32);
  let row = 0,
    nibbles = 0,
    last = 0,
    o = 0;
  while (o < out.length) {
    if (bit >> 3 >= rom.length) return null;
    let code = 0,
      length = 0,
      hit: [number, number] | undefined;
    while (!hit) {
      code = (code << 1) | read(1);
      length++;
      // Six set bits: a run written out in full (three bits of length, four of colour).
      if (length === 6 && code === 0x3f) {
        const run = read(3) + 1;
        hit = [read(4), run];
      } else hit = table.get((length << 8) | code);
      if (!hit && length >= 8) return null;
    }
    if (bit > rom.length * 8) return null;
    for (let i = 0; i < hit[1] && o < out.length; i++) {
      row = ((row << 4) | hit[0]) >>> 0;
      if (++nibbles < 8) continue;
      const v = xor ? (last = (last ^ row) >>> 0) : row;
      out.set([v >>> 24, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff], o);
      o += 4;
      row = 0;
      nibbles = 0;
    }
  }
  return out;
}
