// Jungle Strike reuses `balanced`.
//
// The game checks itself at start: it adds up the ROM as longs from 0 to $FFFA4 (leaving out
// $18C-$18F) and stops on a red screen unless the total is $FFF7F9CC (the routine at $FFFA4,
// called from $300). Each tweak therefore also changes one long of the vector table's reserved
// part ($C0-$FF, all $FF in the ROM, never read by the processor) by the opposite amount, so the
// total is unchanged. Each tweak has its own long there, so any of them can be on together.
//
// The places come from the public Game Genie and Action Replay codes for this game
// (almarsguides.com) and were read here instruction by instruction.

import type { HouseRule } from "../../machine/src/game.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

/**
 * The patch with one more edit at `spare` (a long holding $FFFFFFFF) that takes away what the
 * edits add to the ROM's sum of longs, so a game that checks that sum still starts.
 */
export const balanced = balancer(4, 0xffffffff);

/** Fuel: `sub.w d0, $FF10AA` at $689C (once every 256 frames in flight) becomes `tst.w`. */
export const INFINITE_FUEL = balanced(
  "infinite-fuel",
  [{ at: 0x689c, expect: bytes("9179 00ff 10aa"), put: bytes("4a79 00ff 10aa") }],
  0xc0,
);

/** Lives: `subq.w #1, $FF10B6` at $6AA4 (a helicopter lost) becomes `tst.w`. */
export const INFINITE_LIVES = balanced(
  "infinite-lives",
  [{ at: 0x6aa4, expect: bytes("5379 00ff 10b6"), put: bytes("4a79 00ff 10b6") }],
  0xc4,
);

/** Armour: each helicopter starts with `move.w #600, $FF1040` at $49CE; 600 becomes 1,200. */
export const MORE_ARMOUR = balanced(
  "more-armour",
  [{ at: 0x49ce, expect: bytes("33fc 0258 00ff 1040"), put: bytes("33fc 04b0 00ff 1040") }],
  0xc8,
);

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
    normal: "Normal (600)",
    changed: "Doubled (1,200)",
    hint: "Each helicopter starts with 1,200 armour instead of 600.",
    patch: MORE_ARMOUR,
  },
];
