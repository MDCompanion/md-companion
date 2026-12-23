// A Strike level as one still picture in the game's own art, for the second-screen map: the
// terrain from the ROM's level tables (level.ts) with the structures the game's records hold
// (objects.ts) stamped over it, drawn with the tiles and the palette the ROM holds for the level.
// Pure.
//
// A level is far larger than a screen (Desert Strike's first is 6,144 by 3,072 pixels), so the
// picture is made small: each 8 by 8 tile becomes 2 by 2 pixels, each the colour most of that
// quarter of the tile has (never a blend: every pixel is one of the level's own 64 colours). It
// is packed in the shared picture format (shared/artmap.ts, "AMAP"): 8 by 8 pixel pieces, each
// covering 4 by 4 tiles of the level, the same pieces kept once.
//
// The tiles come from the ROM, not from video memory (the game loads a set of tiles only while
// something near needs it): a piece of the level names its tile set (level.ts setBase), the set's
// record holds its tiles packed (level.ts setTiles), and a cell's entry less the set's place
// is the tile in the set.

import { encodeArtMap } from "../shared/artmap.ts";
import type { ArtMapPicture } from "../shared/artmap.ts";
import { placements, readPiece, setTiles } from "./level.ts";
import type { StrikeFacts } from "./level.ts";
import type { Structure } from "./objects.ts";
import { u16 as word, u32 as long } from "../shared/bytes.ts";

/** Pixels of the picture a tile of the level: 2 (a quarter of the game's scale). */
export const ART_CELL = 2;
/** Tiles of the level a piece of the picture. */
const PER_PIECE = 8 / ART_CELL;

export interface LevelArt {
  /** Changes when the picture does: the campaign and what stands. */
  key: string;
  /** The picture's size in its own pixels, and how many world pixels one of them covers. */
  width: number;
  height: number;
  scale: number;
  /** The picture, packed (shared/artmap.ts decodeArtMap). */
  bytes: Uint8Array;
  ms: number;
}

/** The level's 64 colours as the game loads them (words of the video chip's palette), or null where the facts do not give them. */
export function levelPalette(rom: Uint8Array, facts: StrikeFacts, header: number, ram: Uint8Array): Uint16Array | null {
  let full = -1;
  let first = -1;
  if (facts.palette !== undefined) full = long(rom, header + facts.palette);
  else if (facts.paletteLists) {
    const index = word(ram, facts.paletteLists.index);
    if (index > 15) return null;
    full = long(rom, facts.paletteLists.full + index * 4);
    first = long(rom, facts.paletteLists.first + index * 4);
    if (first < 0x200 || first + 32 > rom.length) return null;
  }
  if (full < 0x200 || full + 128 > rom.length) return null;
  const cram = new Uint16Array(64);
  for (let i = 0; i < 64; i++) cram[i] = word(rom, (first >= 0 && i < 16 ? first : full) + i * 2);
  return cram;
}

/** The picture's key: the campaign and each standing structure's placement (a destroyed one has another). */
export function artKey(campaign: number, structures: Structure[]): string {
  // A short sum of the placements: the key travels with every view.
  let sum = 0;
  let n = 0;
  for (const s of structures) {
    if (!s.present) continue;
    sum = (Math.imul(sum, 31) + s.placement) | 0;
    n++;
  }
  return `${campaign}:${n}:${(sum >>> 0).toString(36)}`;
}

/**
 * Makes the picture of the campaign's level (0 and up) with these structures on it, or null when
 * the tables do not read. `ram` gives the list of tile sets (which are loaded does not matter).
 */
export function buildLevelArt(
  rom: Uint8Array,
  facts: StrikeFacts,
  campaign: number,
  ram: Uint8Array,
  structures: Structure[],
  clock: () => number = () => Date.now(),
): LevelArt | null {
  const started = clock();
  if (!facts.sets || campaign < 0 || campaign >= facts.campaigns) return null;
  const header = long(rom, facts.levelList + campaign * 4);
  if (header < 0x200 || header + 0x66 > rom.length) return null;
  const places = placements(rom, facts, header);
  const cram = levelPalette(rom, facts, header, ram);
  const sets = long(ram, facts.sets.list);
  if (!places || !cram || sets < 0x200 || sets >= rom.length) return null;
  const { width, height } = places;
  if (width % PER_PIECE || height % PER_PIECE) return null;
  // The level at the picture's scale: one palette index a pixel (line * 16 + colour; 0 for none).
  const pw = width * ART_CELL;
  const ph = height * ART_CELL;
  const px = new Uint8Array(pw * ph);

  const tilesOf = new Map<number, Uint16Array>();
  const quarters = new Map<number, Uint8Array>();
  /** The four colours (0 to 15, 0 for see-through) of a tile's quarters, top left first, flips applied. */
  const quartersOf = (set: number, entry: number): Uint8Array => {
    const tile = entry & 0x7ff;
    const key = set * 8192 + (entry & 0x1fff);
    let q = quarters.get(key);
    if (q) return q;
    let tiles = tilesOf.get(set);
    if (!tiles) tilesOf.set(set, (tiles = setTiles(rom, long(rom, set + 0x1a))));
    q = new Uint8Array(ART_CELL * ART_CELL);
    if ((tile + 1) * 16 <= tiles.length) {
      const span = 8 / ART_CELL;
      const counts = new Uint8Array(16);
      for (let qy = 0; qy < ART_CELL; qy++) {
        for (let qx = 0; qx < ART_CELL; qx++) {
          counts.fill(0);
          for (let y = qy * span; y < (qy + 1) * span; y++) {
            // A tile's row is two words, eight colours of four bits, the leftmost highest.
            const row = (tiles[tile * 16 + y * 2] << 16) | tiles[tile * 16 + y * 2 + 1];
            for (let x = qx * span; x < (qx + 1) * span; x++) counts[(row >>> ((7 - x) * 4)) & 15]++;
          }
          // The colour most of the quarter has; see-through only when most of it is.
          let best = 0;
          for (let c = 1; c < 16; c++) if (counts[c] > counts[best]) best = c;
          const fx = entry & 0x800 ? ART_CELL - 1 - qx : qx;
          const fy = entry & 0x1000 ? ART_CELL - 1 - qy : qy;
          q[fy * ART_CELL + fx] = best;
        }
      }
    }
    quarters.set(key, q);
    return q;
  };
  /** Puts one cell of a piece on the picture; a see-through quarter leaves what is there. */
  const put = (set: number, entry: number, cx: number, cy: number) => {
    const q = quartersOf(set, entry);
    const line = ((entry >> 13) & 3) << 4;
    for (let y = 0; y < ART_CELL; y++) {
      const at = (cy * ART_CELL + y) * pw + cx * ART_CELL;
      for (let x = 0; x < ART_CELL; x++) if (q[y * ART_CELL + x]) px[at + x] = line | q[y * ART_CELL + x];
    }
  };
  /** A piece (terrain or structure) at cell (x0, y0): the game's copy loops, with the tile counted from its set's start and `attribute` (a structure's palette line) added. */
  const piece = (header: number, x0: number, y0: number, terrain: boolean, attribute = 0) => {
    const p = readPiece(rom, header);
    if (!p) return;
    const at = sets + word(rom, header + 4);
    if (at + 4 > rom.length) return;
    const set = long(rom, at);
    if (set < 0x200 || set + 0x1e > rom.length) return;
    for (let y = 0; y < p.height; y++) {
      const cy = y0 + y;
      if (cy < 0 || cy >= height) continue;
      for (let x = 0; x < p.width; x++) {
        const cx = x0 + x;
        if (cx < 0 || cx >= width) continue;
        const c = p.cell(x, y);
        if (p.bytes) {
          // A byte 0 leaves what is there in a structure. In the terrain it is the game's plain
          // entry (Desert Strike: $34, the first tile of the land's set, which is the sand).
          if (c === 0) {
            if (terrain && (rom[set] & 2) === 0 && facts.byteZero >= facts.sets!.fixed)
              put(set, facts.byteZero - facts.sets!.fixed, cx, cy);
            continue;
          }
        } else if (c === 0 && !terrain) continue;
        put(set, (c + p.add + attribute) & 0xffff, cx, cy);
      }
    }
  };
  for (const [p, x0, y0] of places.list) piece(p, x0, y0, true);
  for (const s of structures) if (s.present) piece(s.piece, s.cellX, s.cellY, false, s.attribute);

  const cellsX = pw >> 3;
  const cellsY = ph >> 3;
  const grid = new Uint16Array(cellsX * cellsY);
  let tiles = new Uint8Array(256 * 64);
  let tileCount = 0;
  const seen = new Map<string, number>();
  const one = new Uint8Array(64);
  for (let cy = 0; cy < cellsY; cy++) {
    for (let cx = 0; cx < cellsX; cx++) {
      for (let y = 0; y < 8; y++) one.set(px.subarray((cy * 8 + y) * pw + cx * 8, (cy * 8 + y) * pw + cx * 8 + 8), y * 8);
      const key = String.fromCharCode(...one);
      let index = seen.get(key);
      if (index === undefined) {
        if (tileCount >= 0xffff) return null;
        index = tileCount++;
        if (index * 64 >= tiles.length) {
          const grown = new Uint8Array(tiles.length * 2);
          grown.set(tiles);
          tiles = grown;
        }
        tiles.set(one, index * 64);
        seen.set(key, index);
      }
      grid[cy * cellsX + cx] = index;
    }
  }
  const key = artKey(campaign, structures);
  const picture: ArtMapPicture = {
    key,
    width: pw,
    height: ph,
    cellsX,
    cellsY,
    cram,
    tiles: tiles.subarray(0, tileCount * 64),
    tileCount,
    grid,
    shadowHighlight: false,
  };
  const bytes = encodeArtMap(picture);
  return { key, width: pw, height: ph, scale: 8 / ART_CELL, bytes, ms: clock() - started };
}
