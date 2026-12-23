// BattleTech's structures: the buildings, towers, bunkers, radar sites, gates and lone trees that
// can be shot down, from the game's own table in work RAM, for the map panel.
//
// Read from the game's code: the code
// that takes a hit off a structure (ROM $A960 to $A9F8) and the loops at $9866 and $13FC8.
//   $FF409E  word: how many records the mission has (65 on Comstar, 63 on Alshain)
//   $FF49EA  12 bytes a record:
//     +$0  the block it stands on (row * 100 + column of the 100 by 64 block maps); 0 once it is
//          destroyed (the gate's records on Alshain are cleared too when the Star Captain opens it)
//     +$2, +$4  its foot in world pixels (the bottom middle of its picture)
//     +$6  hit points left (each hit takes the shot's damage off; at 0 or under it is destroyed)
//     +$8  what it leaves behind ($FFFF nothing; pick-ups and objective items otherwise)
//     +$A  its kind. When one is destroyed the game adds 1 to "buildings destroyed" ($FFCA80)
//          unless the kind is $17, $1E or $1F. A kind of $10 or more then calls a routine from a
//          table per mission (long at ROM $AA28 + mission * 4, by the word at $FFCB36; 16 longs,
//          kinds $10 to $1F): the routines that do something count down a mission's objective
//          (kind $16 takes one off the radar sites left at $FF4100 on every mission; $18 to $1B
//          set the four generators' flags on Alshain); the rest are a bare RTS. So a structure
//          is a mission target when its kind's routine is not a bare RTS.
// Which objective a target serves: read from what each kind's routine sets
// when its count reaches 0 (the routines at $B624 to $C4A0 test $FFCB36 themselves and set the
// objective bytes the Mission page reads, status.ts), and checked against where the records stand
// and the public walkthrough's places. Alshain: $11 the radar site (south-east, sets $4EC0), $13
// the aerotech base (east, $4EC1), $12 the mech and tank bays (west, $4EC2), $16 the Star
// Captain's building (north-west, counted on $4100), $18 to $1B the generators ($4EC4), $14 the
// compound (north, $4EC5). Satalice: $11 the launch sites ($4ED0, and the countdown stopped),
// $12 the gathering stations (24 records, $4ED1), $10 and $1C the main plant (counted on $4EBC;
// hit before the stations, the mission is lost). Ridderkerk: $16 the jammers ($4ED4), $15 the
// research centre ($4ED5), $14 the base ($4ED6). Avon: $14 the drop ship plant ($4EDE). Comstar:
// $16 the jammers ($4EE1). Two objectives are things to pick up, left behind by a structure
// (+8): on Avon the four bomb parts (+8 0, 1 or 2, kind $1D), on Comstar the ten gene canisters
// (+8 4, kind $12); +8 5, 8, 9 and $A are the ordinary pick-ups.
// Checked against the game's own picture on Alshain and Comstar: every record's foot is at the bottom middle of a building, tower, bunker, radar
// dish, gate block or lone tree; Alshain's four corner pyramids are kinds $18 to $1B and the
// compound's gate four records of kind $17; Comstar's two radar sites are kind $16.

import { MISSION } from "./status.ts";
import { u16 as word } from "../shared/bytes.ts";

export const STRUCTURE_COUNT = 0x409e;
export const STRUCTURES = 0x49ea;
export const STRUCTURE_BYTES = 12;
/** Room for this many records before the buildings map at $FF5C5C; the missions use about 65. */
export const MAX_STRUCTURES = 200;
/** ROM: one long per mission (by $FFCB36) to 16 longs, the routines of kinds $10 to $1F. */
export const KIND_ROUTINES = 0xaa28;
const RTS = 0x4e75;
/** Kinds the game does not count as buildings when destroyed: the gate, and others ($1F: lone trees on Comstar). */
export const NOT_BUILDINGS = [0x17, 0x1e, 0x1f];

/**
 * For each value of $FFCB36 (0 to 4), the kinds $10 to $1F whose routine is not a bare RTS, bit
 * (kind - $10). Read from the ROM's tables at $AA28 (test/module.test.ts checks it against them),
 * kept here so that the panel needs work RAM only.
 */
export const TARGET_KINDS = [0x1f7f, 0x1f7e, 0x1f7e, 0x1f7e, 0x1f72];

/**
 * Per value of $FFCB36, the objective (its line in the Missions panel, from 1) that a target of
 * each kind serves.
 */
export const OBJECTIVE_OF_KIND: Record<number, number>[] = [
  { 0x11: 1, 0x12: 2, 0x10: 3, 0x1c: 3 },
  { 0x11: 1, 0x13: 2, 0x12: 3, 0x16: 4, 0x18: 5, 0x19: 5, 0x1a: 5, 0x1b: 5, 0x14: 6 },
  { 0x14: 3 },
  { 0x16: 1, 0x15: 2, 0x14: 3 },
  { 0x16: 1 },
];
/** Per value of $FFCB36, what a structure leaves behind (+8) that an objective needs, and that objective: Avon's bomb parts, Comstar's gene canisters. */
export const OBJECTIVE_OF_LEFT: Record<number, number>[] = [{}, {}, { 0: 1, 1: 1, 2: 1 }, {}, { 4: 2 }];
/** What a structure leaves behind (+8) for an objective, in our words. */
export const LEFT_NAMES: Record<number, string> = { 0: "bomb part", 1: "bomb part", 2: "bomb part", 4: "gene canister" };

export interface Structure {
  /** Its foot in world pixels. */
  x: number;
  y: number;
  kind: number;
  hp: number;
  /** False once destroyed (the record's block is 0). */
  standing: boolean;
  /** A mission target: its kind's routine counts down an objective. */
  target: boolean;
  /** Counted as a building when destroyed. */
  building: boolean;
  /** What it leaves behind (+8; $FFFF nothing). */
  left: number;
  /** The objective it serves (its line in the Missions panel, from 1), or 0: a target's, or one that leaves an objective's item behind. */
  objective: number;
}

/** True when `kind` is a target on mission `mission` ($FFCB36). */
export function isTarget(kind: number, mission: number): boolean {
  return (
    kind >= 0x10 && kind <= 0x1f && mission >= 0 && mission < TARGET_KINDS.length && ((TARGET_KINDS[mission] >> (kind - 0x10)) & 1) === 1
  );
}

/** The same masks read from the ROM's routine tables (for the test; the panel uses TARGET_KINDS). */
export function targetKindsFromRom(rom: Uint8Array, mission: number): number {
  const long = (at: number) => ((rom[at] << 24) | (rom[at + 1] << 16) | (rom[at + 2] << 8) | rom[at + 3]) >>> 0;
  const table = long(KIND_ROUTINES + mission * 4);
  let mask = 0;
  for (let k = 0; k < 16; k++) {
    const routine = long(table + k * 4);
    if (routine + 1 < rom.length && word(rom, routine) !== RTS) mask |= 1 << k;
  }
  return mask;
}

/** Every record of the mission's table, standing or destroyed; none when the count is not sane. */
export function readStructures(ram: Uint8Array): Structure[] {
  const n = word(ram, STRUCTURE_COUNT);
  if (n === 0 || n > MAX_STRUCTURES) return [];
  const mission = word(ram, MISSION);
  const out: Structure[] = [];
  for (let i = 0; i < n; i++) {
    const at = STRUCTURES + i * STRUCTURE_BYTES;
    const kind = word(ram, at + 10);
    const left = word(ram, at + 8);
    const target = isTarget(kind, mission);
    out.push({
      x: word(ram, at + 2),
      y: word(ram, at + 4),
      kind,
      hp: word(ram, at + 6),
      standing: word(ram, at) !== 0,
      target,
      building: !NOT_BUILDINGS.includes(kind),
      left,
      objective: (target ? OBJECTIVE_OF_KIND[mission]?.[kind] : undefined) ?? OBJECTIVE_OF_LEFT[mission]?.[left] ?? 0,
    });
  }
  return out;
}
