// Theme Park US/Europe. The park painter and the gate's payment routine are
// the sources for these work RAM fields.
import { s16, s32, u16, u32 } from "../shared/bytes.ts";

export const cell = (x: number, y: number) => 0x371c + 4 * (48 * y + x);
export const object = (index: number) => 0x5b24 + 134 * index;
export const camera = (ram: Uint8Array) => ({ x: s16(ram, 0x2204), y: s16(ram, 0x220c) });

// The object pool follows the 48 rows. The company pointer alone also matches
// the world map. Require a gate in the layout pointing back to its own record.
export function inPark(r: Uint8Array): boolean {
  // $271A distinguishes play from selection screens. Even the name
  // screen already has an initialised entrance and the park scroll.
  if (u16(r, 0x26) !== 0 && u16(r, 0x26) !== 0x38) return false;
  return inParkRecord(r);
}
export function inParkRecord(r: Uint8Array): boolean {
  if (u32(r, 0x5b1c) !== 0xffff5b24 || u32(r, 0x2058) !== 0xffffc672 || u32(r, 0x19a) !== 0xffff1d7a) return false;
  const gate = u16(r, cell(24, 42));
  const a = object(gate);
  return gate > 0 && gate <= 203 && r[a + 4] === 20 && r[a + 6] === 24 && r[a + 8] === 42;
}

export function mapReady(r: Uint8Array) {
  return inPark(r) && !u16(r, 0x26) && !u16(r, 0xcda4) && !u16(r, 0x2046);
}
export interface Ride {
  x: number;
  y: number;
  kind: number;
  cost: number;
  entrance: boolean;
}
// Codes seen when placing individual pieces and bending a line in the first park.
// Leave unmeasured ground unmarked. A ride or shop anchor takes precedence.
const paths = new Set([0x55, 0x56, 0x57, 0x58, 0x59, 0x5a, 0x5b, 0x61, 0x62, 0x63, 0x64]);
const queues = new Set([0x79, 0x7a, 0x7b, 0x7c, 0x7d, 0x7e, 0x7f, 0x80, 0x81, 0x82, 0x83]);
function plan(r: Uint8Array) {
  let s = "";
  for (let i = 0; i < 48 * 48; i++) {
    const a = cell(0, 0) + i * 4;
    const index = u16(r, a);
    const kind = index > 0 && index <= 203 ? r[object(index) + 4] : 0;
    const g = r[a + 2];
    if (kind === 20) s += "G";
    else if (kind === 6) s += "E";
    else if (kind === 4 || (g >= 0xa1 && g <= 0xab && g !== 0xa2 && g !== 0xa6)) s += "R";
    else if (kind === 10 || g === 0x9e) s += "S";
    else if (paths.has(g)) s += "P";
    else if (queues.has(g)) s += "Q";
    else s += ".";
  }
  return s;
}
export function park(r: Uint8Array) {
  if (!inPark(r)) return null;
  const rides: Ride[] = [];
  let staff = 0;
  let samples = 0,
    mood = 0;
  for (let i = 1; i <= 203; i++) {
    const a = object(i);
    // $485C4 excludes visitors outside the park before testing their mood.
    if (r[a + 4] === 2 && r[a + 124] !== 255) {
      samples++;
      mood += s16(r, a + 42);
    }
    if (r[a + 4] === 8) staff++;
    if (r[a + 4] === 4) {
      const gate = u16(r, a + 72);
      rides.push({
        x: r[a + 6],
        y: r[a + 8],
        kind: u16(r, a + 118),
        cost: u32(r, a + 56),
        entrance: gate > 0 && gate <= 203 && r[object(gate) + 4] === 6,
      });
    }
  }
  return {
    open: r[0x1d96] === 1,
    cash: s32(r, 0xc67c),
    loan: s32(r, 0xc684),
    value: s32(r, 0x1d98),
    research: s32(r, 0x1c5e),
    pending: s32(r, 0xc680),
    ticket: u16(r, 0x1d9c),
    plan: plan(r),
    canPan: mapReady(r),
    staff,
    admissions: u16(r, 0x1db2),
    visitors: u16(r, 0x1d9e),
    mood: samples ? Math.round(mood / samples) : null,
    rides,
    cursor: camera(r),
  };
}
export type Park = ReturnType<typeof park>;
