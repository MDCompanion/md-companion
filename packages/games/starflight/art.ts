// The game's own pictures for the panels, read from the cartridge: the planets and the star (64 by
// 64 globes, with their sixteen colour sets), the starport, our ship, the starport's door emblems and
// the Science officer's sensor pictures of other ships; and which globe each planet of each star
// wears. Pure, no browser. The page companion packs them into one small file in the page's storage
// (ART_NAME) and the panels paint from it (companion/screen/pictures.ts); nothing of it is kept in
// the repository. Addresses are revision 01's, moved for revision 00 by addresses.ts.

import { headerRevision, romAddress } from "./addresses.ts";
import { findStarTable } from "./core/index.ts";

export const ART_NAME = "pictures.bin";
const ART_VERSION = 2;

const GLOBES = 0x0dde84;
const GLOBE_BYTES = 0x800;
const GLOBE_COUNT = 7;
/** The globe of the starport. */
export const STARPORT_SHAPE = 6;
const GLOBE_COLOURS = 0x0e1684;
const SENSOR_SHIPS = 0x0ecb04;
const SENSOR_COUNT = 24;
/** The sensor window's colours (the game builds them from several places; read on its own sensor screen). */
const SENSOR_INK = [
  -1, 0x2222cc, 0xcccccc, 0x000000, 0xcc0000, 0xcccc00, 0xcc8800, 0x222222, 0x4422cc, 0x4466cc, 0x4488cc, 0xaaaaaa, 0x444444, 0x666666,
  0x888888, 0xcccccc,
];
const OWN_SHIP = 0x07b42e;
const OWN_FRAMES = 5;
const STARPORT_COLOURS = 0x0136a2;
/** Each door's emblem: its left and right halves, and how far apart the game draws them. */
const EMBLEMS: readonly [string, number, number, number][] = [
  ["operations", 0x0880c2, 0x088182, 13],
  ["personnel", 0x0883c2, 0x088482, 10],
  ["shipyard", 0x088242, 0x088302, 14],
  ["trade", 0x088542, 0x088602, 15],
];
/** The other ships from above, three pictures (up, up and right, right) to a race; the last set is a ship not identified yet. */
const ALIENS = 0x0e70e4;
export const ALIEN_SETS = 15;
const ALIEN_FRAMES = 3;
const ALIEN_COLOURS = 0x0ecae4;
/** The things on a surface, by their kind: ruins, a pyramid, an artefact, a lost piece of gear. */
const SITES = 0x09ab84;
const SITE_COLOURS = 0x005616;
const PLANET_KINDS = 0x074da4;
const KIND_RECORDS = 0x0749f2;
const KIND_RECORD = 15;
const ORBITS = 8;

/** A planet's globe: its shape (1 to 6) and its colour set (0 to 15). */
export type Globe = [shape: number, colour: number];

interface ArtHeader {
  version: number;
  /** Width, height and where the colour numbers start. */
  pictures: Record<string, [width: number, height: number, at: number]>;
  /** Sixteen colours as 0xRRGGBB, or -1 for see-through. */
  palettes: Record<string, number[]>;
  /** By the star's place "x,y": the globes of its planets, in the order of the game's own table (record 1 up). */
  systems: Record<string, Globe[]>;
}

export interface Art extends ArtHeader {
  pixels: Uint8Array;
}

/** Reads every picture, or null for a cartridge whose addresses are not known. */
export function readArt(rom: Uint8Array): Art | null {
  const revision = headerRevision(rom);
  if (!revision) return null;
  const at = (address: number) => romAddress(revision, address);
  const word = (a: number) => (rom[a] << 8) | rom[a + 1];
  const pictures: ArtHeader["pictures"] = {};
  const parts: Uint8Array[] = [];
  let size = 0;
  const add = (name: string, width: number, height: number, pixels: Uint8Array) => {
    pictures[name] = [width, height, size];
    parts.push(pixels);
    size += pixels.length;
  };
  /** Draws tiles laid column by column, as a sprite's are. */
  const tiles = (from: number, columns: number, rows: number, out: Uint8Array, width: number, x0: number, y0: number) => {
    for (let t = 0; t < columns * rows; t++) {
      const tx = x0 + Math.floor(t / rows) * 8,
        ty = y0 + (t % rows) * 8;
      for (let y = 0; y < 8; y++)
        for (let x = 0; x < 8; x++) {
          const b = rom[from + t * 32 + y * 4 + (x >> 1)];
          const colour = x & 1 ? b & 15 : b >> 4;
          if (colour) out[(ty + y) * width + tx + x] = colour;
        }
    }
  };
  for (let g = 0; g < GLOBE_COUNT; g++) {
    const out = new Uint8Array(64 * 64);
    for (let quarter = 0; quarter < 4; quarter++)
      tiles(at(GLOBES) + g * GLOBE_BYTES + quarter * 512, 4, 4, out, 64, (quarter & 1) * 32, (quarter >> 1) * 32);
    add(`globe${g}`, 64, 64, out);
  }
  for (let i = 0; i < SENSOR_COUNT; i++) {
    const out = new Uint8Array(64 * 32);
    tiles(at(SENSOR_SHIPS) + i * 1024, 8, 4, out, 64, 0, 0);
    add(`sensor${i}`, 64, 32, out);
  }
  for (let i = 0; i < OWN_FRAMES; i++) {
    const out = new Uint8Array(32 * 32);
    tiles(at(OWN_SHIP) + i * 512, 4, 4, out, 32, 0, 0);
    add(`ship${i}`, 32, 32, out);
  }
  for (let i = 0; i < ALIEN_SETS * ALIEN_FRAMES; i++) {
    const out = new Uint8Array(32 * 32);
    tiles(at(ALIENS) + i * 512, 4, 4, out, 32, 0, 0);
    add(`alien${Math.floor(i / ALIEN_FRAMES)}-${i % ALIEN_FRAMES}`, 32, 32, out);
  }
  for (let i = 0; i < 4; i++) {
    const out = new Uint8Array(16 * 16);
    tiles(at(SITES) + i * 128, 2, 2, out, 16, 0, 0);
    add(`site${i + 1}`, 16, 16, out);
  }
  for (const [id, left, right, apart] of EMBLEMS) {
    const width = 16 + apart,
      out = new Uint8Array(width * 24);
    tiles(at(left), 2, 3, out, width, 0, 0);
    tiles(at(right), 2, 3, out, width, apart, 0);
    add(id, width, 24, out);
  }

  const colours = (from: number) =>
    Array.from({ length: 16 }, (_, i) => {
      if (!i) return -1;
      const c = word(from + i * 2);
      const level = (shift: number) => ((c >> shift) & 7) * 34;
      return (level(1) << 16) | (level(5) << 8) | level(9);
    });
  // The game sets colours 1 to 3 of these two apart from the rest.
  const alien = colours(at(ALIEN_COLOURS)),
    site = colours(at(SITE_COLOURS));
  alien.splice(1, 3, 0xaa0000, 0xcc2200, 0x000000);
  site.splice(1, 3, 0x2222cc, 0xcccccc, 0x222222);
  const palettes: ArtHeader["palettes"] = {
    alien,
    site,
    sensor: SENSOR_INK,
    starport: colours(at(STARPORT_COLOURS)),
  };
  for (let c = 0; c < 16; c++) palettes[`globe${c}`] = colours(at(GLOBE_COLOURS) + c * 32);

  const systems: ArtHeader["systems"] = {};
  findStarTable(rom)?.stars.forEach((star) => {
    const planets: Globe[] = [];
    for (let orbit = 0; orbit < ORBITS; orbit++) {
      const kind = rom[at(PLANET_KINDS) + star.index * ORBITS + orbit];
      if (kind) planets.push([rom[at(KIND_RECORDS) + kind * KIND_RECORD], rom[at(KIND_RECORDS) + kind * KIND_RECORD + 1]]);
    }
    systems[`${star.x},${star.y}`] = planets;
  });

  const pixels = new Uint8Array(size);
  let pos = 0;
  for (const p of parts) {
    pixels.set(p, pos);
    pos += p.length;
  }
  return { version: ART_VERSION, pictures, palettes, systems, pixels };
}

/** One file: the header's length (4 bytes), the header as JSON, then a byte a pixel. */
export function packArt({ pixels, ...header }: Art): Uint8Array {
  const head = new TextEncoder().encode(JSON.stringify(header));
  const out = new Uint8Array(4 + head.length + pixels.length);
  new DataView(out.buffer).setUint32(0, head.length);
  out.set(head, 4);
  out.set(pixels, 4 + head.length);
  return out;
}

/** A packed file read back, or null when it is not one this version wrote. */
export function unpackArt(bytes: Uint8Array): Art | null {
  try {
    const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0);
    const header = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + length))) as ArtHeader;
    return header.version === ART_VERSION ? { ...header, pixels: bytes.subarray(4 + length) } : null;
  } catch {
    return null;
  }
}
