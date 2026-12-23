// Spoilers: the route from Paseo to Shure as segments the pilot follows, after RPGClassics' walkthrough
// (shrines.rpgclassics.com/genesis/ps2/walkthroughs/part01.shtml). Cells are 16 pixels: cell = pixel >> 4.

import { readFileSync } from "node:fs";

export interface ScriptEvent {
  at: number;
  hold: number;
  buttons: string;
}

export interface Segment {
  /** The step's number, counted from the start of the route. */
  step: number;
  map: number;
  /** Cells walked in order. The last one may be a door: stepping on it loads `to`. */
  cells: [number, number][];
  /** The map the last cell loads. Any other map change stops the run. Absent: the segment stays on `map`. */
  to?: number;
  /** Walk the cells back and forth, fighting what comes, until the leader has this level. */
  untilLevel?: number;
  /** Walk the cells back and forth until this many battles were won. */
  untilBattles?: number;
  /** A member low on hit points sends the party home to rest first (only in front of Paseo). */
  rest?: boolean;
  /** The last cell is a hospital door: C heals, B leaves, and the segment ends once every member is full. */
  hospital?: boolean;
  /** Play these button events from power-on, frame by frame, up to frame `until`, instead of walking. */
  script?: { events: ScriptEvent[]; until: number };
}

/** A member under this share of their greatest hit points sends the pilot to the hospital (1: any hurt member). */
export const REST_SHARE = 1;

/** Map numbers (the public disassembly's map ids). */
export const FIELD = 0x00;
export const PASEO = 0x04;
export const ARIMA = 0x05;
export const SHURE_GROUND = 0x17;

/** Paseo, from its entrance on the field to the hospital and back out. Used to heal (it charges a little money). */
export const REST: Segment[] = [
  { step: 0, map: FIELD, cells: [[73, 57]], to: PASEO },
  {
    step: 0,
    map: PASEO,
    cells: [
      [15, 22],
      [15, 21],
    ],
    hospital: true,
  },
  {
    step: 0,
    map: PASEO,
    cells: [
      [2, 9],
      [0, 9],
    ],
    to: FIELD,
  },
];

export const TUBE = 0x0d;

/** The committed button script from power-on; at frame 6767 the party stands on the field outside Paseo. */
const opening = JSON.parse(readFileSync(new URL("../scripts/field.script.json", import.meta.url), "utf8")) as { events: ScriptEvent[] };

export const SEGMENTS: Segment[] = [
  { step: 1, map: FIELD, cells: [], script: { events: opening.events, until: 6767 } },
  {
    step: 2,
    map: FIELD,
    cells: [
      [70, 59],
      [76, 59],
    ],
    untilLevel: 5,
    rest: true,
  },
  { step: 3, map: FIELD, cells: [[73, 52]], to: TUBE },
  { step: 4, map: TUBE, cells: [[9, 5]], to: FIELD },
  { step: 5, map: FIELD, cells: [[89, 51]], to: ARIMA },
  {
    step: 5,
    map: ARIMA,
    cells: [
      [21, 6],
      [21, 5],
    ],
    hospital: true,
  },
  {
    step: 5,
    map: ARIMA,
    cells: [
      [2, 9],
      [0, 9],
    ],
    to: FIELD,
  },
  { step: 6, map: FIELD, cells: [[131, 25]], to: SHURE_GROUND },
  { step: 7, map: SHURE_GROUND, cells: [[49, 37]] },
];
