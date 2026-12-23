// Unpacks "Kosinski" data, the byte-run packing many Mega Drive games keep their level layouts in.
// Pure. Written from the format's public description (Sega Retro, "Kosinski compression"): a 16-bit
// little-endian word of flags, read from its lowest bit and refilled as soon as it is used up, says
// for each step whether a plain byte, a short copy or a long copy of earlier output follows.

/** The unpacked bytes at `at`, or null when the data runs off the ROM or past `most` bytes. */
export function unpackKosinski(rom: Uint8Array, at: number, most = 0x10000): Uint8Array | null {
  const out = new Uint8Array(most);
  let size = 0;
  let flags = 0;
  let left = 0;
  const refill = () => {
    flags = rom[at]! | (rom[at + 1]! << 8);
    at += 2;
    left = 16;
  };
  const bit = (): number => {
    const b = flags & 1;
    flags >>= 1;
    if (--left === 0) refill();
    return b;
  };
  refill();
  while (at < rom.length) {
    if (bit()) {
      if (size >= most) return null;
      out[size++] = rom[at++]!;
      continue;
    }
    let count: number;
    let back: number;
    if (bit()) {
      const low = rom[at++]!;
      const high = rom[at++]!;
      back = 0x2000 - (((high & 0xf8) << 5) | low);
      count = (high & 7) + 2;
      if (count === 2) {
        const more = rom[at++]!;
        if (more === 0) return out.slice(0, size);
        if (more === 1) continue;
        count = more + 1;
      }
    } else {
      count = ((bit() << 1) | bit()) + 2;
      back = 0x100 - rom[at++]!;
    }
    if (back > size || size + count > most) return null;
    for (; count > 0; count--, size++) out[size] = out[size - back]!;
  }
  return null;
}
