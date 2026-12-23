// Star table parser. The table is located by its shape, not by a fixed offset, so the same
// code works on both ROM revisions (REV01: $07419E, REV00: $074004; 270 records in each).
//
// Record: u16 x, u16 y, u16 class (big-endian). x and y are galaxy-map coordinates, the same units as
// the HUD coordinate box. Class values 10-15 select the star's colour on the in-game starmap. The
// in-game starmap shows every star from the start of a new game. Nothing after the last star record is
// read: what follows in the ROM is other map data.

export interface Star {
  index: number;
  x: number;
  y: number;
  /**
   * Raw class value from the ROM (10-15). It selects the colour on the starmap and is the star's
   * spectral class: 10 = M, 11 = K, 12 = G, 13 = F, 14 = A, 15 = B or O.
   */
  starClass: number;
}

export interface StarTable {
  offset: number;
  count: number;
  stars: Star[];
}

const RECORD = 6;
const MIN_RUN = 100;

function valid(rom: Uint8Array, o: number): boolean {
  if (o + RECORD > rom.length) return false;
  if (rom[o] !== 0 || rom[o + 2] !== 0 || rom[o + 4] !== 0) return false; // all three words are below 256
  const x = rom[o + 1],
    y = rom[o + 3],
    c = rom[o + 5];
  return x >= 1 && x <= 250 && y >= 1 && y <= 220 && c >= 10 && c <= 15;
}

export function findStarTable(rom: Uint8Array): StarTable | null {
  for (let o = 0x200; o + RECORD * MIN_RUN <= rom.length; o += 2) {
    if (!valid(rom, o)) continue;
    let n = 1;
    while (valid(rom, o + n * RECORD)) n++;
    if (n >= MIN_RUN) {
      const stars: Star[] = [];
      for (let i = 0; i < n; i++) {
        const r = o + i * RECORD;
        stars.push({ index: i, x: rom[r + 1], y: rom[r + 3], starClass: rom[r + 5] });
      }
      return { offset: o, count: n, stars };
    }
    o += (n - 1) * RECORD; // a short run cannot contain the start of a long one at the same alignment
  }
  return null;
}
