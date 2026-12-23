// Dune's map panel: the whole mission map, one square a map square (32 by 32 pixels), with the
// ground's kind, what the player has uncovered, units and buildings on uncovered squares, and the
// camera's view. Pure. Read from one work-RAM snapshot.
//
// Measured on the US cartridge (Atreides mission 1, buttons only):
// - The battlefield is a grid of 64 by 64 squares at $FF7D9C, 4 bytes a square, row by row. A
//   mission uses part of it (mission 1: 32 by 32 from square 16,16); the rest is zero.
// - A square's first word: the ground picture in the low 9 bits, the shroud's edge picture in the
//   high 7. The ground numbers are in runs of 16: $7F open sand, $80 rock, $90 dunes, $A0
//   mountain, $B0 spice, $C0 thick spice; a few lower numbers are variants of those, and numbers
//   from $D0 are things built.
// - Its third byte: $08 uncovered, $10 a unit stands here, $20 a building stands here, and for a
//   building its house in the low 3 bits. Its fourth byte: the unit's or building's number plus 1.
// - Units are records of $8C bytes from $FF1000; the house is the byte at +8.
// - The player's house is the word at $FFC274. The camera is the world pixel of the screen's top
//   left corner, x at $FFE3BE and y at $FFE3C0, counted from the grid's first square; the screen
//   shows 10 by 7 squares (the side panel is drawn over the map).

import { u16 as word } from "../shared/bytes.ts";

export const GRID = 0x7d9c;
export const GRID_SIDE = 64;
export const SQUARE_PIXELS = 32;
export const CAMERA_X = 0xe3be;
export const CAMERA_Y = 0xe3c0;
export const UNITS = 0x1000;
export const UNIT_BYTES = 0x8c;
export const UNIT_HOUSE = 8;
export const PLAYER_HOUSE = 0xc274;
/** The player's house record as a bus address (long). */
export const PLAYER_HOUSE_RECORD = 0xc278;
/** In a house record: the flags word at +4; bit 4 is the radar on. */
export const HOUSE_FLAGS = 4;
export const RADAR_ON = 0x10;

/**
 * True while the game's radar is on: the flag its own routine ($1A7FE) sets when the player's
 * house has an Outpost built (+$E bit 18) and uses no more power than it makes (+$1C <= +$1A),
 * and clears as soon as either fails. Read, not worked out again, so it follows the game.
 */
export function radarOn(ram: Uint8Array): boolean {
  const at = word(ram, PLAYER_HOUSE_RECORD + 2);
  if (ram[PLAYER_HOUSE_RECORD + 1] !== 0xff || at + HOUSE_FLAGS + 2 > ram.length) return false;
  return (word(ram, at + HOUSE_FLAGS) & RADAR_ON) !== 0;
}

export const SEEN = 0x08;
export const HAS_UNIT = 0x10;
export const HAS_BUILDING = 0x20;

/** The kinds of ground, as the characters of `squares`. */
export const KIND = { none: 0, sand: 1, rock: 2, dunes: 3, mountain: 4, spice: 5, thickSpice: 6, built: 7 } as const;

export interface DuneMapView {
  on: boolean;
  /** The mission's part of the grid: its first square and its size in squares. */
  left: number;
  top: number;
  width: number;
  height: number;
  /** One character a square, row by row: the kind of ground (KIND). */
  squares: string;
  /** One character a square: 1 when the player has uncovered it, else 0. */
  seen: string;
  /** One character a square, uncovered squares only: 0 nothing, 1 your unit, 2 another's unit, 3 your building, 4 another's building. */
  marks: string;
  /** The screen's rectangle in squares, counted from the mission's first square. */
  view: { x: number; y: number; width: number; height: number } | null;
}

export const MAP_OFF: DuneMapView = { on: false, left: 0, top: 0, width: 0, height: 0, squares: "", seen: "", marks: "", view: null };

const ground = (ram: Uint8Array, i: number) => ((ram[GRID + i * 4] & 1) << 8) | ram[GRID + i * 4 + 1];

/** The kind a ground number names by itself, or -1 for a variant that takes its neighbours' kind. */
export function kindOfGround(id: number): number {
  if (id === 0) return KIND.none;
  if (id === 0x7f) return KIND.sand;
  if (id >= 0x80 && id < 0xd0) return KIND.rock + ((id - 0x80) >> 4);
  if (id >= 0xd0) return KIND.built;
  return -1;
}

/** The mission's part of the grid: the smallest rectangle holding every square that is not empty. */
export function missionBounds(ram: Uint8Array): { left: number; top: number; width: number; height: number } | null {
  let left = GRID_SIDE,
    top = GRID_SIDE,
    right = -1,
    bottom = -1;
  for (let i = 0; i < GRID_SIDE * GRID_SIDE; i++) {
    if (ground(ram, i) === 0) continue;
    const x = i % GRID_SIDE,
      y = (i - x) / GRID_SIDE;
    if (x < left) left = x;
    if (x > right) right = x;
    if (y < top) top = y;
    if (y > bottom) bottom = y;
  }
  return right < 0 ? null : { left, top, width: right - left + 1, height: bottom - top + 1 };
}

/** The map in this snapshot; off when the grid is empty or too small to be a mission. */
export function readMap(ram: Uint8Array): DuneMapView {
  const b = missionBounds(ram);
  if (!b || b.width < 8 || b.height < 8) return MAP_OFF;
  const count = b.width * b.height;
  const kinds = new Int8Array(count);
  const seen = new Array<string>(count);
  const marks = new Array<string>(count);
  const mine = word(ram, PLAYER_HOUSE);
  for (let y = 0; y < b.height; y++) {
    for (let x = 0; x < b.width; x++) {
      const i = (b.top + y) * GRID_SIDE + b.left + x;
      const flags = ram[GRID + i * 4 + 2];
      const at = y * b.width + x;
      kinds[at] = flags & HAS_BUILDING ? KIND.built : kindOfGround(ground(ram, i));
      const uncovered = (flags & SEEN) !== 0;
      seen[at] = uncovered ? "1" : "0";
      let mark = 0;
      if (uncovered && flags & HAS_BUILDING) mark = (flags & 7) === mine ? 3 : 4;
      else if (uncovered && flags & HAS_UNIT) {
        const number = ram[GRID + i * 4 + 3] - 1;
        mark = number >= 0 && ram[UNITS + number * UNIT_BYTES + UNIT_HOUSE] === mine ? 1 : 2;
      }
      marks[at] = String(mark);
    }
  }
  // A variant takes the kind most of the squares round it have (sand when none is known).
  const out = new Array<string>(count);
  for (let at = 0; at < count; at++) {
    let kind = kinds[at];
    if (kind < 0) {
      const votes = new Uint8Array(8);
      const x = at % b.width,
        y = (at - x) / b.width;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx,
            ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= b.width || ny >= b.height) continue;
          const k = kinds[ny * b.width + nx];
          if (k >= KIND.sand && k <= KIND.thickSpice) votes[k]++;
        }
      }
      kind = KIND.sand;
      for (let k = KIND.rock; k <= KIND.thickSpice; k++) if (votes[k] > votes[kind]) kind = k;
    }
    out[at] = String(kind);
  }
  const camX = word(ram, CAMERA_X) / SQUARE_PIXELS - b.left;
  const camY = word(ram, CAMERA_Y) / SQUARE_PIXELS - b.top;
  const inside = camX > -10 && camY > -7 && camX < b.width && camY < b.height;
  return {
    on: true,
    ...b,
    squares: out.join(""),
    seen: seen.join(""),
    marks: marks.join(""),
    view: inside ? { x: camX, y: camY, width: 320 / SQUARE_PIXELS, height: 224 / SQUARE_PIXELS } : null,
  };
}
