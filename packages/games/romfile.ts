// The cartridge image inside a ROM file, whatever the file's layout.
//
// Most files are plain images: the cartridge's bytes in order, the header at $100. Some older
// copying devices wrote "SMD" files instead: a 512-byte header of their own, then the image in
// blocks of 16 KB, each holding first the odd bytes and then the even bytes of its 16 KB of the
// cartridge. Such a file is turned back into the plain image in memory when it is read; the file
// itself is never rewritten.

const SMD_HEADER = 0x200;
const SMD_BLOCK = 0x4000;

function saysSega(rom: Uint8Array, at: number): boolean {
  return rom.length >= at + 4 && rom[at] === 0x53 && rom[at + 1] === 0x45 && rom[at + 2] === 0x47 && rom[at + 3] === 0x41;
}

/**
 * True for an interleaved SMD file: a 512-byte header (byte 8 $AA, byte 9 $BB), whole 16 KB blocks
 * after it, no "SEGA" at $100 as it stands and "SEGA" at $100 once the first block is put back.
 */
export function isInterleavedSmd(file: Uint8Array): boolean {
  if (file.length < SMD_HEADER + SMD_BLOCK || (file.length - SMD_HEADER) % SMD_BLOCK !== 0) return false;
  if (file[8] !== 0xaa || file[9] !== 0xbb || saysSega(file, 0x100)) return false;
  // $100 is even: in the first block's second half (the even bytes), at $2000 + $80.
  const even = SMD_HEADER + SMD_BLOCK / 2 + 0x80;
  const odd = SMD_HEADER + 0x80;
  return file[even] === 0x53 && file[odd] === 0x45 && file[even + 1] === 0x47 && file[odd + 1] === 0x41;
}

/** The plain image of an interleaved SMD file (a new array; the input is not changed). */
export function deinterleaveSmd(file: Uint8Array): Uint8Array {
  const blocks = (file.length - SMD_HEADER) / SMD_BLOCK;
  const out = new Uint8Array(blocks * SMD_BLOCK);
  const half = SMD_BLOCK / 2;
  for (let b = 0; b < blocks; b++) {
    const src = SMD_HEADER + b * SMD_BLOCK;
    const dst = b * SMD_BLOCK;
    for (let i = 0; i < half; i++) {
      out[dst + 2 * i + 1] = file[src + i];
      out[dst + 2 * i] = file[src + half + i];
    }
  }
  return out;
}

/** The cartridge image held in a ROM file: the file itself when it is plain, else its plain image. */
export function cartridgeImage(file: Uint8Array): Uint8Array {
  return isInterleavedSmd(file) ? deinterleaveSmd(file) : file;
}
