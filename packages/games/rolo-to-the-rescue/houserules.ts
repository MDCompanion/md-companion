// The game checks itself at start: the routine at $7FFB0 (called from $300) adds up the ROM as
// longs from 0 to $7FFAF, leaving out $18C-$18F, and stops on a red screen unless the total is
// $32EA75C6. (The public "master code" skips that call.) Each Tweak therefore also changes one
// long of the vector table's reserved part ($C0-$FF, vectors 48 to 63, never taken by a 68000; each
// holds $00001076 here) by the opposite amount, so the total is unchanged. Each Tweak has its own
// long there, so all of them can be on together.
//
// The places come from the public Game Genie codes for this game (almarsguides.com), decoded and
// read here instruction by instruction. Each change is one whole instruction: a subtraction made a
// test of the same byte, a conditional branch made unconditional, or a different starting number.

import type { HouseRule } from "../../machine/src/game.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

/** What each reserved vector at $C0-$FF holds in the ROM. */
const SPARE_HOLDS = 0x00001076;

/**
 * The patch with one more edit at `spare` (a reserved vector holding $00001076) that takes away
 * what the edits add to the ROM's sum of longs, so the start-up check still passes.
 */
export const balanced = balancer(4, SPARE_HOLDS);

/** Lives ($FFC51D): `subq.b #1,$FFC51D` at $7834 becomes `tst.b`; the `bpl` after it still sees "not below zero". */
export const INFINITE_LIVES = balanced(
  "infinite-lives",
  [{ at: 0x7834, expect: bytes("5339 ffff c51d"), put: bytes("4a39 ffff c51d") }],
  0xc0,
);

/**
 * Hits: the routine at $9534 takes a touch ($FFC517 set) as a hit only when Rolo is not already
 * flashing (`tst.b $FFC511` then `bne.w` at $95A8 past the hit). The `bne.w` becomes `bra.w`, so a
 * touch is never a hit. Other dangers that do not go through this touch check are left as they are.
 */
export const INVINCIBLE = balanced("invincible", [{ at: 0x95a8, expect: bytes("6600 001c"), put: bytes("6000 001c") }], 0xc4);

/** Starting lives: `move.b #3,$FFC51D` at $634E (a new game) starts with 9. */
export const MORE_LIVES = balanced(
  "more-lives",
  [{ at: 0x634e, expect: bytes("13fc 0003 ffff c51d"), put: bytes("13fc 0009 ffff c51d") }],
  0xc8,
);

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "lives",
    label: "Lives",
    normal: "Normal",
    changed: "Infinite",
    hint: "You keep all your lives when you die.",
    patch: INFINITE_LIVES,
  },
  {
    id: "invincible",
    label: "Hits",
    normal: "Normal",
    changed: "No damage",
    hint: "Touching enemies does not hurt Rolo.",
    patch: INVINCIBLE,
  },
  { id: "start-lives", label: "Starting lives", normal: "3", changed: "9", hint: "A new game starts with 9 lives.", patch: MORE_LIVES },
];
