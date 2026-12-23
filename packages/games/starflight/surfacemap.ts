// Starflight's planet surface map for the companion: the whole planet as the game's own Map shows
// it (the terrain vehicle's Map command), with the ship, the vehicle, the fixed sites and the
// mineral deposits. Pure: reads work RAM and the ROM, so it runs in the game page
// (pagecompanion.ts) and in Node's tests.
//
// How the game draws its Map (ROM revision 01; test/surfacemap.test.ts checks it on the game):
//   - A planet's ground is two levels of blocks. Work RAM holds one byte per 32 by 32 cells (a
//     16 by 16 grid at $8B26 for a planet of 512 by 512 cells; the row length is 1 << the word at
//     $9430). Each byte names a 64-byte block in the ROM table at $6D180: 8 by 8 kinds of ground,
//     one per 4 by 4 cells. The terrain routine $3014 does exactly this lookup; with D7 non-zero it
//     returns the kind, with D7 zero it goes on to the close-up view's tiles ($6F600).
//   - The Map (the zoomed-out view, $82EB = 1) draws one 8 by 8 tile per 4 by 4 cells: the
//     name-table entry is the kind plus $600 (ROM $2EE0), palette line 0, no flips. So the whole
//     planet is a picture of 128 by 128 tiles, one per kind: 1,024 pixels each way, a quarter of
//     the world's 4,096.
//   - Tiles $600 to $6BF (VRAM $C000) come straight from the ROM, 192 tiles, by the byte at $B7CA:
//     0 the set at $7E7D6, 1 the set at $9AD84, anything else the set at $9C3E4 (loader $A690).
//   - The colours are palette line 0 as the game keeps it in work RAM at $8020 (copied whole to
//     CRAM by $3170); it changes with the hour of the planet's day.
//   - The ship's place is the word pair at $85DA (its 32 by 32 sprite's top-left, world pixels);
//     the vehicle's is the view origin ($8AA6) plus its sprite place ($85B8, 1/64 pixel, 128 =
//     the edge), times 4 in the zoomed-out view (as the game's own latitude sum, ROM $AF8E).
//   - The fixed sites are the list sites.ts reads; the deposits the list minerals.ts reads.
// Every address that differs between builds is read out of the game's own code after checking the code
// is what this revision's table says; another build gets no map (the panel shows its grid).

import { encodeArtMap } from "../shared/artmap.ts";
import type { ArtMapPicture } from "../shared/artmap.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { addressesOf, ramAddress, romAddress } from "./addresses.ts";
import { mapOf } from "./core/ram/map-rev01.ts";
import { DEPOSIT_RECORD, SurfaceDeposits } from "./minerals.ts";
import { SITE_RECORD, SurfaceSites } from "./sites.ts";
import { u16 as word } from "../shared/bytes.ts";

/** The key the picture is kept under in the game's companion storage (the panel page reads it). */
export const SURFACE_MAP_NAME = "surfacemap.bin";
/** World pixels per tile of the map (4 cells of 8). */
export const MAP_BLOCK = 32;

// Revision 01 addresses of code and work RAM (moved to revision 00 by addresses.ts's lists).
const TERRAIN_ROUTINE = 0x003014;
const TILE_LOADER = 0x00a690;
const ZOOM_TILE = 0x002eda;
const PALETTE_COPY = 0x003170;
/** The vehicle's sprite place (1/64 pixel), the ship's world place, the heading, the zoomed-out flag, the landing cell. */
const VEHICLE_X = 0x85b8;
const VEHICLE_Y = 0x85ba;
const SHIP_X = 0x85da;
const SHIP_Y = 0x85dc;
const HEADING = 0x85c6;
const ZOOMED = 0x82eb;
const LANDING_X = 0x939a;
const LANDING_Y = 0x939c;
const SURFACE = 4;
/**
 * Revision 01 work RAM the vehicle's scanner (ROM $66AC) and its dig (ROM $93DC) read: the ore grid
 * and the dig grid (one byte per 256-pixel square), the ore patterns (one byte per 32-pixel cell, 64
 * a pattern), the squares' mask and row shift, the vehicle's kit, and the planet's four elements.
 */
export const ORE = { grid: 0x380a, patterns: 0x3c0a, dig: 0x3fca, mask: 0x9426, shift: 0x9430, kit: 0x9a2c, elements: 0x9580 };

/**
 * Where the scanner shows ore over the whole planet, as the game works it out (ROM $66AC): one number
 * per 32-pixel cell, (cell row x cells a side + cell column) x 64 + dig chance x 4 + element slot.
 * The dig chance (0-15) is the square's dig-grid high nibble: a dig works when it beats random 0-15
 * (ROM $942C). The element slot (0-3, into ORE.elements) comes from the square in the dig grid's top
 * row of the same column: the dig looks it up with the amount (0-63) left where the y was (ROM $9458).
 */
export function oreCells(ram: Uint8Array): number[] {
  const mask = word(ram, ORE.mask),
    shift = word(ram, ORE.shift),
    side = mask + 1,
    cells = side * 8;
  if (side < 2 || side > 32 || side !== 1 << shift) return [];
  // Without kit bit 7 the scanner shows only pattern values above 4 (ROM $6706).
  const least = ram[ORE.kit] & 0x80 ? 1 : 5;
  const out: number[] = [];
  for (let sy = 0; sy < side; sy++)
    for (let sx = 0; sx < side; sx++) {
      const rich = ram[ORE.grid + (sy << shift) + sx] >> 4;
      if (!rich) continue;
      const chance = ram[ORE.dig + (sy << shift) + sx] >> 4,
        slot = (ram[ORE.dig + sx] >> 4) & 3;
      for (let c = 0; c < 64; c++)
        if (ram[ORE.patterns + (rich - 1) * 64 + c] >= least)
          out.push(((sy * 8 + (c >> 3)) * cells + sx * 8 + (c & 7)) * 64 + chance * 4 + slot);
    }
  return out;
}

/** The terrain routine's first instructions; null where an operand is read (or differs between builds). */
const ROUTINE: (number | null)[] = [
  0x31c0,
  null,
  0x31c1,
  null,
  0x2f08,
  0x4280,
  0x4281,
  0x3005,
  0xea48,
  0x3206,
  0xea49,
  0x31c2,
  null,
  0x3438,
  null,
  0xe568,
  0x3438,
  null,
  0xd041,
  0x0680,
  0xffff,
  null,
  0x2040,
  0x4240,
  0x1010,
  0xed48,
  0x3205,
  0xe449,
  0x0241,
  0x0007,
  0xe749,
  0xd041,
  0x3206,
  0xe449,
  0x0241,
  0x0007,
  0xd041,
  0x41f9,
  null,
  null,
  0x1030,
  0x0000,
  0x4a07,
  0x6700,
  0x000c,
  0x1e00,
];
/** The loader of the terrain tiles: by the set's byte, one of three ROM sources to VRAM $C000. */
const LOADER: (number | null)[] = [
  0x4a38,
  null,
  0x6700,
  0x001c,
  0x0c38,
  0x0001,
  null,
  0x6700,
  0x000a,
  0x203c,
  null,
  null,
  0x600e,
  0x203c,
  null,
  null,
  0x6006,
  0x203c,
  null,
  null,
  0x323c,
  0xc000,
  0x343c,
  null,
  0x4ef8,
  0x2982,
];
/** The zoomed-out draw: the kind (from the routine, D7 = 1) plus the first tile. */
const ZOOM: (number | null)[] = [0x4eb9, 0x0000, null, 0x0647, null];
/** The palette copy to CRAM: from work RAM. */
const PALETTE: (number | null)[] = [0x40e7, 0x46fc, 0x2700, 0x41f8, null, 0x23fc, 0xc000, 0x0000];

/** Where this ROM keeps what the map needs, read from its code; null when the code is not as expected. */
export interface SurfaceCode {
  /** Work RAM: the block grid, the word holding its row shift, the tile set's byte, the palette, the cell masks, the location. */
  grid: number;
  shiftAt: number;
  setAt: number;
  palette: number;
  maskX: number;
  maskY: number;
  location: number;
  placeLanded: number;
  fineX: number;
  fineY: number;
  /** ROM: the 64-byte blocks of kinds, and the three tile sets (byte 0, 1, any other). */
  table: number;
  sets: [number, number, number];
  /** Tiles in a set, and the tile number of kind 0. */
  tiles: number;
  firstTile: number;
}

/** Work RAM addresses of the ship, the vehicle and the rest, for this revision. */
interface Spots {
  vehicleX: number;
  vehicleY: number;
  shipX: number;
  shipY: number;
  heading: number;
  zoomed: number;
  landingX: number;
  landingY: number;
}

function matches(rom: Uint8Array, at: number, pattern: (number | null)[]): ((i: number) => number) | null {
  if (at < 0) return null;
  const word = (i: number) => (at + i * 2 + 1 < rom.length ? (rom[at + i * 2] << 8) | rom[at + i * 2 + 1] : -1);
  return pattern.every((w, i) => w === null || word(i) === w) ? word : null;
}

const known = new WeakMap<Uint8Array, SurfaceCode | null>();

/** What the map needs, read from this ROM's code (remembered per ROM); null for a build that does not match. */
export function surfaceCode(rom: Uint8Array): SurfaceCode | null {
  if (known.has(rom)) return known.get(rom)!;
  const a = addressesOf(rom);
  const r = a.revision;
  const routine = matches(rom, romAddress(r, TERRAIN_ROUTINE), ROUTINE);
  const loader = matches(rom, romAddress(r, TILE_LOADER), LOADER);
  const zoom = matches(rom, romAddress(r, ZOOM_TILE), ZOOM);
  const palette = matches(rom, romAddress(r, PALETTE_COPY), PALETTE);
  let code: SurfaceCode | null = null;
  if (routine && loader && zoom && palette && loader(1) === loader(6)) {
    const long = (w: (i: number) => number, i: number) => ((w(i) << 16) | w(i + 1)) >>> 0;
    const firstTile = zoom(4);
    const tiles = (loader(23) * 2) / 32;
    // The tiles go to VRAM $C000: the zoomed-out view's first tile must be the first of them.
    if (firstTile === 0xc000 / 32 && tiles > 0 && tiles <= 256) {
      code = {
        grid: routine(21),
        shiftAt: routine(14),
        setAt: loader(1),
        palette: palette(4),
        maskX: a.ram.MASK_X,
        maskY: a.ram.MASK_Y,
        location: a.ram.LOCATION_CLASS,
        placeLanded: ramAddress(r, 0xba46),
        fineX: a.ram.FINE_X,
        fineY: a.ram.FINE_Y,
        table: long(routine, 38),
        sets: [long(loader, 18), long(loader, 14), long(loader, 10)],
        tiles,
        firstTile,
      };
      const ends = [code.table + 256 * 64, ...code.sets.map((s) => s + tiles * 32)];
      if (code.placeLanded < 0 || ends.some((e) => e > rom.length)) code = null;
    }
  }
  known.set(rom, code);
  return code;
}

function spotsOf(rom: Uint8Array): Spots {
  const r = addressesOf(rom).revision;
  return {
    vehicleX: ramAddress(r, VEHICLE_X),
    vehicleY: ramAddress(r, VEHICLE_Y),
    shipX: ramAddress(r, SHIP_X),
    shipY: ramAddress(r, SHIP_Y),
    heading: ramAddress(r, HEADING),
    zoomed: ramAddress(r, ZOOMED),
    landingX: ramAddress(r, LANDING_X),
    landingY: ramAddress(r, LANDING_Y),
  };
}

/** Tiles a side of the map (128 for a planet of 512 cells), or 0 when no surface's ground is in memory. */
export function mapSide(code: SurfaceCode, ram: Uint8Array): number {
  if (ram[code.location + 1] !== SURFACE) return 0; // low byte only (addresses.ts)
  const mx = word(ram, code.maskX),
    my = word(ram, code.maskY),
    shift = word(ram, code.shiftAt);
  // The planet is square and wraps; a power of two in cells, at most 1,024; the grid row as long as the side.
  if (mx !== my || mx < 31 || mx > 1023 || (mx & (mx + 1)) !== 0 || shift < 1 || shift > 5 || 1 << shift !== (mx + 1) >> 5) return 0;
  return (mx + 1) >> 2;
}

/** The kind of ground of map tile (tx, ty): the game's own lookup (the terrain routine with D7 non-zero). */
export function groundKind(code: SurfaceCode, rom: Uint8Array, ram: Uint8Array, tx: number, ty: number): number {
  const mask = word(ram, code.maskX),
    shift = word(ram, code.shiftAt);
  const x = (tx << 2) & mask,
    y = (ty << 2) & mask;
  const block = ram[(code.grid + ((y >> 5) << shift) + (x >> 5)) & 0xffff];
  return rom[code.table + block * 64 + ((y >> 2) & 7) * 8 + ((x >> 2) & 7)];
}

function hash(bytes: Uint8Array, from: number, length: number, h = 0x811c9dc5): number {
  for (let i = 0; i < length; i++) h = Math.imul(h ^ bytes[(from + i) & 0xffff], 0x01000193);
  return h >>> 0;
}

/** Names the map in memory now (planet, ground, tile set, colours): a new name means a new picture. Null off a surface. */
export function surfaceMapKey(code: SurfaceCode, ram: Uint8Array): string | null {
  const side = mapSide(code, ram);
  if (!side) return null;
  const blocks = (side >> 3) * (side >> 3);
  const ground = hash(ram, code.grid, blocks);
  const colours = hash(ram, code.palette, 32);
  return `${word(ram, code.placeLanded)}:${ram[code.setAt]}:${ground.toString(16)}:${colours.toString(16)}`;
}

/** The planet and ground part of a key (no colours): the same planet at another hour. */
export const surfacePlanet = (key: string): string => key.split(":").slice(0, 3).join(":");

/** The sum of the colour levels of palette line 0: higher in daylight than at night or mid-fade. */
export function surfaceBrightness(code: SurfaceCode, ram: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < 16; i++) {
    const c = word(ram, code.palette + i * 2);
    sum += ((c >> 1) & 7) + ((c >> 5) & 7) + ((c >> 9) & 7);
  }
  return sum;
}

/** The whole planet as the game's Map draws it, as a picture for the shared art-map canvas (artmap.ts). Null off a surface. */
export function surfacePicture(code: SurfaceCode, rom: Uint8Array, ram: Uint8Array): ArtMapPicture | null {
  const key = surfaceMapKey(code, ram);
  const side = mapSide(code, ram);
  if (!key || !side) return null;
  const set = ram[code.setAt];
  const source = code.sets[set === 0 ? 0 : set === 1 ? 1 : 2];
  // The set's tiles as palette indices (line 0), one byte a pixel.
  const tiles = new Uint8Array(code.tiles * 64);
  for (let t = 0; t < code.tiles; t++) {
    for (let i = 0; i < 32; i++) {
      const b = rom[source + t * 32 + i];
      tiles[t * 64 + i * 2] = b >> 4;
      tiles[t * 64 + i * 2 + 1] = b & 15;
    }
  }
  const grid = new Uint16Array(side * side);
  for (let ty = 0; ty < side; ty++) {
    for (let tx = 0; tx < side; tx++) {
      const kind = groundKind(code, rom, ram, tx, ty);
      grid[ty * side + tx] = kind < code.tiles ? kind : 0;
    }
  }
  const cram = new Uint16Array(64);
  for (let i = 0; i < 64; i++) cram[i] = word(ram, (code.palette + i * 2) & 0xffff) & 0x0eee;
  return {
    key,
    width: side * 8,
    height: side * 8,
    cellsX: side,
    cellsY: side,
    cram,
    tiles,
    tileCount: code.tiles,
    grid,
    shadowHighlight: false,
  };
}

/** A thing on the map, at its middle in world pixels (0 to 4,095 on a planet of 512 cells). */
export interface MapSpot {
  x: number;
  y: number;
}

/** What the panels need to draw the surface map; the picture itself is in storage under SURFACE_MAP_NAME. */
export interface SurfaceMapView {
  /** The picture's key (surfaceMapKey): the panel shows the kept picture only when its key is this one. */
  key: string;
  /** World pixels a side (the picture is a quarter of it). */
  world: number;
  ship: MapSpot | null;
  /** The vehicle, with its heading in degrees (0 north, 90 east). */
  vehicle: (MapSpot & { heading: number }) | null;
  /** The planet's fixed sites (the game's own list): kind 1 to 4 picks the picture the game uses (ruins, a pyramid, two things to pick up); `says` when there is a message to read or a thing to take. */
  sites: (MapSpot & { kind: number; says: boolean })[];
  /** The mineral deposits the game holds now (made as the vehicle drives, gone when mined). */
  deposits: MapSpot[];
  /** Where the scanner shows ore (oreCells), and the planet's four elements the slots name; empty off revision 01. */
  ore: number[];
  elements: number[];
  /** Per cent of the vehicle's tank one square of the game's map has taken on this drive; null until 5% has been used. */
  burn: number | null;
}

/** The map as seen by the panels, made from work RAM. Null off a surface or on another build. */
export class SurfaceMapper {
  readonly code: SurfaceCode | null;
  private readonly rom: Uint8Array;
  private readonly spots: Spots;
  private readonly sites: SurfaceSites | null;
  private readonly deposits: SurfaceDeposits | null;
  /** The ore addresses are checked on revision 01 only. */
  private readonly ore: boolean;
  /** The key of the picture last made, and the key seen at the last delivery (a picture is made once a key holds for two). */
  private made = "";
  /** How bright the colours of the picture made were (surfaceBrightness). */
  private madeBright = -1;
  private seen = "";
  /** The view after the last delivery, and its JSON (for the companion's version). */
  view: SurfaceMapView | null = null;
  json = "null";

  /** This drive: where the vehicle was last seen and its fuel, the squares crossed and the fuel used. */
  private drive: { x: number; y: number; fuel: number; squares: number; used: number } | null = null;

  constructor(rom: Uint8Array) {
    this.rom = rom;
    this.code = surfaceCode(rom);
    this.spots = spotsOf(rom);
    this.ore = addressesOf(rom).revision === "01";
    // sites.ts and minerals.ts read their lists' places from the ROM and the records from work RAM:
    // given a stand-in with the ROM and the delivered RAM, no machine is made here.
    this.sites = this.code ? new SurfaceSites({ rom } as unknown as Genesis) : null;
    this.deposits = this.code ? new SurfaceDeposits({ rom } as unknown as Genesis) : null;
  }

  /**
   * One delivery of work RAM. Returns the picture's bytes (encodeArtMap) when a new one was made, to
   * keep under SURFACE_MAP_NAME; else null. The picture is made once per planet, and again only when its colours grow brighter
   * (a few milliseconds); the view every time (a few dozen records).
   */
  update(ram: Uint8Array): Uint8Array | null {
    const code = this.code;
    const key = code ? surfaceMapKey(code, ram) : null;
    if (!code || !key) {
      this.view = null;
      this.json = "null";
      this.seen = "";
      this.drive = null;
      return null;
    }
    let bytes: Uint8Array | null = null;
    // While the colours fade the key changes at every delivery: wait for it to hold. The game fades
    // the whole palette with its day and night (a step every 44 frames); the map keeps the brightest
    // colours seen on a planet, so it does not pulse with them.
    const bright = surfaceBrightness(code, ram);
    const newPlanet = !this.made || surfacePlanet(this.made) !== surfacePlanet(key);
    if (key !== this.made && key === this.seen && (newPlanet || bright > this.madeBright)) {
      const pic = surfacePicture(code, this.rom, ram);
      if (pic) {
        bytes = encodeArtMap(pic);
        this.made = key;
        this.madeBright = bright;
      }
    }
    this.seen = key;
    // While the colours fade (landing, each hour of the day) the last picture of this planet stays
    // on show; dropping the view would make the panel swap between the picture and its grid.
    this.view = this.made && surfacePlanet(this.made) === surfacePlanet(key) ? this.read(code, ram, this.made) : null;
    this.json = JSON.stringify(this.view);
    return bytes;
  }

  private read(code: SurfaceCode, ram: Uint8Array, key: string): SurfaceMapView {
    const s = this.spots;
    const world = mapSide(code, ram) * MAP_BLOCK;
    const mask = world - 1;
    const signed = (v: number) => (v << 16) >> 16;
    const at = (x: number, y: number): MapSpot => ({ x: x & mask, y: y & mask });
    // The ship: its sprite's top-left; before the vehicle first leaves it the landing cell (map of 128 by 64).
    const sx = word(ram, s.shipX),
      sy = word(ram, s.shipY);
    const ship =
      sx || sy ? at(sx + 16, sy + 16) : at(word(ram, s.landingX) * (world / 128) + 16, word(ram, s.landingY) * (world / 64) + 16);
    // The vehicle: its 16 by 16 sprite's middle; in the zoomed-out view the screen counts 4 world pixels a pixel.
    const scale = ram[s.zoomed] === 1 ? 4 : 1;
    const vx = word(ram, code.fineX) + ((word(ram, s.vehicleX) >> 6) - 128 + 8) * scale;
    const vy = word(ram, code.fineY) + ((word(ram, s.vehicleY) >> 6) - 128 + 8) * scale;
    const vehicle = { ...at(signed(vx), signed(vy)), heading: Math.round(((word(ram, s.heading) & 127) * 360) / 128) };
    const sites: (MapSpot & { kind: number; says: boolean })[] = [];
    const list = this.sites;
    if (list && list.found) {
      for (let i = 0; i < list.count; i++) {
        const rec = list.table + i * SITE_RECORD;
        const kind = word(ram, rec + 4);
        if (kind) sites.push({ ...at(word(ram, rec) + 8, word(ram, rec + 2) + 8), kind, says: kind > 2 || word(ram, rec + 10) !== 0 });
      }
    }
    const deposits: MapSpot[] = [];
    const dep = this.deposits;
    if (dep && dep.found) {
      for (let i = 0; i < dep.count; i++) {
        const rec = dep.table + i * DEPOSIT_RECORD;
        if (word(ram, rec + 10)) deposits.push(at(word(ram, rec) + 8, word(ram, rec + 2) + 8));
      }
    }
    const ore = this.ore ? oreCells(ram) : [];
    const elements = ore.length ? [...ram.subarray(ORE.elements, ORE.elements + 4)] : [];
    return { key, world, ship, vehicle, sites, deposits, ore, elements, burn: this.burned(ram, vehicle, mask) };
  }

  /** Adds this delivery to the drive. A full tank again, or a jump across the planet, starts a new one. */
  private burned(ram: Uint8Array, at: MapSpot, mask: number): number | null {
    const address = mapOf(this.rom).fields.vehicleFuel.addr & 0xffff,
      fuel = Number.parseInt(word(ram, address).toString(16), 10) / 10;
    const d = this.drive;
    const apart = (a: number, b: number) => Math.min((a - b) & mask, (b - a) & mask);
    const moved = d ? Math.hypot(apart(at.x, d.x), apart(at.y, d.y)) : 0;
    if (!d || !(fuel <= d.fuel) || moved > 128) this.drive = { x: at.x, y: at.y, fuel, squares: 0, used: 0 };
    else this.drive = { x: at.x, y: at.y, fuel, squares: d.squares + moved / 32, used: d.used + d.fuel - fuel };
    const { squares, used } = this.drive;
    return used >= 5 && squares >= 1 ? Math.round((used / squares) * 10) / 10 : null;
  }
}
