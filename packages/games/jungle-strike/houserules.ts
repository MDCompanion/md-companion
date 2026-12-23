// Built as Desert Strike's (../desert-strike/houserules.ts).
//
// The game checks itself at start the same way: it adds up the ROM as longs from 0 to $1FF2DC
// (leaving out $18C-$18F) and stops unless the total is $6DB96E6F (the routine at $1FF2DC). Each
// tweak also changes its own long of the vector table's reserved part ($C0-$FF, all $FF, never
// read by the processor) by the opposite amount (`balanced`).
//
// Places found here from the RAM words of the public Action Replay list (almarsguides, cited) and
// read instruction by instruction.

import type { HouseRule } from "../../machine/src/game.ts";
import { balanced } from "../desert-strike/houserules.ts";
import { bytes } from "../shared/relocate.ts";

/** Fuel: `sub.w d0, $FF10C6` at $3C62C becomes `tst.w`. */
export const INFINITE_FUEL = balanced(
  "infinite-fuel",
  [{ at: 0x3c62c, expect: bytes("9179 00ff 10c6"), put: bytes("4a79 00ff 10c6") }],
  0xc0,
);

/** Lives: `subq.w #1, $FF10CE` at $3C7A0 (a helicopter lost) becomes `tst.w`. */
export const INFINITE_LIVES = balanced(
  "infinite-lives",
  [{ at: 0x3c7a0, expect: bytes("5379 00ff 10ce"), put: bytes("4a79 00ff 10ce") }],
  0xc4,
);

/**
 * Armour: an object takes its armour from word +4 of its type record (`move.w 4(a3), $2C(a4)` at
 * $40FCA); the helicopter's record is at $18C816, armour 1,000, which becomes 2,000. A helicopter
 * after a lost one takes its armour from its record in the level's things table instead
 * (`move.w $C(a2),$2C(a1)` at $41378), which holds what the first one had as the campaign began,
 * so the tweak shows from the next campaign start, not in a flight already under way.
 */
export const MORE_ARMOUR = balanced("more-armour", [{ at: 0x18c818, expect: bytes("0000 03e8"), put: bytes("0000 07d0") }], 0xc8);

export const HOUSE_RULES: HouseRule[] = [
  { id: "fuel", label: "Fuel", normal: "Normal", changed: "Infinite", hint: "The helicopter uses no fuel.", patch: INFINITE_FUEL },
  {
    id: "lives",
    label: "Lives",
    normal: "Normal",
    changed: "Infinite",
    hint: "Losing a helicopter does not cost a life.",
    patch: INFINITE_LIVES,
  },
  {
    id: "armour",
    label: "Armour",
    normal: "Normal (1,000)",
    changed: "Doubled (2,000)",
    hint: "The helicopter starts with 2,000 armour instead of 1,000, from the next campaign started.",
    patch: MORE_ARMOUR,
  },
];
