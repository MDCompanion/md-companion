// The game checks itself at start: the routine at $FD07C (called from $302) adds up the ROM as
// longs from 0 to $FD07B, leaving out the long at $18C, and draws a red screen for ever unless
// the total is $8F33608C (the same routine as Desert Strike's). Each Tweak therefore also changes
// one long of the vector table's reserved part ($C0-$FF, all zero in this ROM, never read by the
// processor) by the opposite amount, so the total is unchanged. Each Tweak has its own long there,
// so both can be on together.
//
// The places come from the public Game Genie codes for this game (almarsguides' Rings of Power
// Game Genie page), decoded against the verified ROM and read instruction by instruction; the
// changes below are our own, one whole instruction each.

import type { HouseRule } from "../../machine/src/game.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

/**
 * The patch with one more edit at `spare` (a long of the reserved vectors, holding 0) that takes
 * away what the edits add to the ROM's sum of longs, so the start-up check still passes.
 */
export const balanced = balancer(4, 0);

/**
 * Food and water: walking takes them in the routine at $24F44 (food the word $FFC364, water
 * $FFC366, 2,000 each at the start, at most 30,000). Each is "new = old - amount", held between 1
 * and 30,000; the ordinary case is `sub.w -8(a6),d0` at $24F74 (water: `-6(a6)` at $24FAE), made
 * `tst.w` of the same operand, so the value written back is the old one. A second routine ($30346)
 * takes 100 of each at once with `sub.w #100,d0` ($30376, $303B0); its amount becomes 0. The
 * clamps before them are untouched, and buying food and water (at $2C18A) still adds.
 */
export const FOOD_WATER_KEPT: RomPatch = balanced(
  "food-water-kept",
  [
    { at: 0x24f74, expect: bytes("906e fff8"), put: bytes("4a6e fff8") },
    { at: 0x24fae, expect: bytes("906e fffa"), put: bytes("4a6e fffa") },
    { at: 0x30376, expect: bytes("907c 0064"), put: bytes("907c 0000") },
    { at: 0x303b0, expect: bytes("907c 0064"), put: bytes("907c 0000") },
  ],
  0xc0,
);

/**
 * The Map and the Sextant: a new game sets the item byte $FFC340 with `move.b #1,$FFC340` at
 * $2CE3A; the value becomes $C1 (bits 7 and 6 added: the Map and the Sextant, as the public code
 * describes). Only a new game is changed; a saved game keeps what it had.
 */
export const START_MAP_SEXTANT: RomPatch = balanced(
  "start-map-sextant",
  [{ at: 0x2ce3a, expect: bytes("13fc 0001 00ff c340"), put: bytes("13fc 00c1 00ff c340") }],
  0xc4,
);

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "food-water",
    label: "Food and water",
    normal: "Normal",
    changed: "Infinite",
    hint: "Walking uses no food or water. Buying still adds.",
    patch: FOOD_WATER_KEPT,
  },
  {
    id: "map-sextant",
    label: "Map and Sextant",
    normal: "Found in play",
    changed: "From the start",
    hint: "A new game starts with the Map and the Sextant.",
    patch: START_MAP_SEXTANT,
  },
];
