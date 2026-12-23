// The Map panel's "Full layout" (off by default): the whole 16 by 16 area the party is in, from the
// game's own data, with the squares this party has walked marked apart. Pure (no Node, no browser);
// reads work RAM and the ROM, never writes either.
//
// It stands beside the automap (panels.ts) and never feeds it: the automap's own cells, which the
// ways, Tap to walk, the world map and the notes use, stay masked as the Automap setting says.
//
// Measured on the running game, buttons only:
// - The ROM holds the 60 areas' squares plain, 256 bytes each from $9514E in the order of the area
//   numbers; work RAM's copy ($FFF422) is swapped on the same frame as the area, x and y.
// - The game's own Auto-Map record is one table of all 60 areas, 32 bytes each from $FFF642 (the
//   marking routine is ROM $FB5A). It is saved at an inn and cleared by "Initialize Game".
// Which squares are marked as walked is walks.ts.

import { SIDES, SIZE, areaOf, onMap, sideOf } from "./panels.ts";
import type { AutomapView } from "./panels.ts";
import { isSector, placeKind } from "./places.ts";
import type { Walks } from "./walks.ts";

const SQUARES = SIZE * SIZE;
const X = 0xf3a4;
const Y = 0xf3a6;
const FACING = 0xf3b4;
const WALLS = 0xf422;
const AREAS = 60;
const ROM_LAYOUTS = 0x9514e;
/**
 * Squares of work RAM's copy that must be the ROM's for the area before it is believed. An event
 * may change a few; no two areas in the ROM share more than 115.
 */
const ENOUGH = 200;

export const LAYOUT_UNKNOWN = "The layout of this area is not known.";

/** The setting "Full layout": off as the original game, or on. */
export function layoutOn(value: unknown): boolean {
  return value === true || value === "on";
}

/** True when work RAM holds the squares of the area it names, checked against the ROM's own table. */
export function layoutChecked(ram: Uint8Array, rom: Uint8Array | null): boolean {
  const area = areaOf(ram);
  const at = ROM_LAYOUTS + area * SQUARES;
  if (!rom || area >= AREAS || rom.length < at + SQUARES || !onMap(ram)) return false;
  let same = 0;
  for (let i = 0; i < SQUARES; i++) if (ram[WALLS + i] === rom[at + i]) same++;
  return same >= ENOUGH;
}

export interface LayoutView {
  /** The setting. */
  on: boolean;
  /** Why no layout is drawn, in a few words; "" when it is, or when there is no game to draw. */
  why: string;
  /** What the player must know of the record of walked squares; "" when all is well. */
  record: string;
  /** 256 numbers as AutomapView's, -1 for a square walled in on every side and never walked; empty when there is no layout. */
  cells: number[];
  /** 256 characters, "1" where this party has walked. */
  visited: string;
  party: AutomapView["party"];
  outdoor: boolean;
}

export const LAYOUT_OFF: LayoutView = { on: false, why: "", record: "", cells: [], visited: "", party: null, outdoor: false };

/** The whole area the party is in. */
export function layoutView(on: boolean, ram: Uint8Array | null, rom: Uint8Array | null, visits: Walks): LayoutView {
  if (!on) return LAYOUT_OFF;
  if (!ram || !onMap(ram)) return { ...LAYOUT_OFF, on };
  const area = areaOf(ram);
  // The elemental planes hold pictures of their ground, not walls: nothing here says how they lie.
  if (placeKind(area) === "plane" || !layoutChecked(ram, rom)) return { ...LAYOUT_OFF, on, why: LAYOUT_UNKNOWN };
  const outdoor = isSector(area);
  const visited = visits.visited(ram);
  const cells = Array.from(ram.subarray(WALLS, WALLS + SQUARES), (cell, i) =>
    !outdoor && visited[i] !== "1" && SIDES.every((s) => sideOf(cell, s) & 1) ? -1 : cell,
  );
  const facing = String.fromCharCode(ram[FACING]) as NonNullable<AutomapView["party"]>["facing"];
  return { on, why: "", record: visits.notice(ram), cells, visited, party: { x: ram[X], y: ram[Y], facing }, outdoor };
}
