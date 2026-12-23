// The game checks itself at a cold start: the routine at $34E adds up the ROM as words from $200
// to the end and compares the low 16 bits with the header word at $18E (a mismatch goes to $46C).
// A warm start that finds "TREA" and "SURE" in work RAM skips it. Each Tweak therefore also sets
// one word of the $FF padding at the end of the ROM ($FFF50-$FFFFF, after the last data, never
// read) to take away what its edits add to that sum. Each Tweak has its own word, so both can be on.
//
// The places come from the public Game Genie codes for this game (almarsguides.com), decoded and
// read here instruction by instruction. The codes skip the subtraction with a short branch; here
// the subtraction itself becomes a test of the same word, one whole instruction of the same length,
// so whatever comes next sees "vitality not zero, not below zero", as it would with no damage.
// Players 1 and 2 ($FFA400 and $FFA600) share the code.

import type { HouseRule } from "../../machine/src/game.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

/**
 * The patch with one more edit at `spare` (an even address holding $FFFF) that takes away what the
 * edits add to the ROM's 16-bit sum of words, so the game's start-up check still passes.
 */
export const balancedWords = balancer(2, 0xffff);

/**
 * Vitality ($24 in the player's block):
 * - a hit: `sub.w d4,$24(a4)` at $B520 becomes `tst.w $24(a4)` (the next instruction is a `bra`);
 * - squeezed between obstacles at $F6BE (seen under Pinky Roader): compare instead of taking 20.
 * - falling off the screen: `subi.w #20,$24(a5)` at $1119E (followed by `beq`/`bmi` to the death
 *   at $11124) and at $11556 (followed by `bra` to the fall state) becomes `cmpi.w #0,$24(a5)`.
 */
export const INFINITE_VITALITY = balancedWords(
  "infinite-vitality",
  [
    { at: 0xb520, expect: bytes("996c 0024"), put: bytes("4a6c 0024") },
    { at: 0xf6be, expect: bytes("046d 0014 0024"), put: bytes("0c6d 0000 0024") },
    { at: 0x1119e, expect: bytes("046d 0014 0024"), put: bytes("0c6d 0000 0024") },
    { at: 0x11556, expect: bytes("046d 0014 0024"), put: bytes("0c6d 0000 0024") },
  ],
  0xffff0,
);

/** The starting vitality of each stage: 100 plus 20 per stage cleared among the first four (16 words at $EFC8, by the bits of $FFA208), then 100 to 220 for the later stages (7 words at $EFE8, by $FFA204). */
const START_TABLE = 0xefc8;
const START_WORDS = [100, 120, 120, 140, 120, 140, 140, 160, 120, 140, 140, 160, 140, 160, 160, 180, 100, 120, 140, 160, 180, 200, 220];
const words = (ws: number[]): number[] => ws.flatMap((w) => [w >> 8, w & 0xff]);

/** Every entry of both tables doubled (200 to 440, under the game's cap of 999 at $F14C). */
export const DOUBLE_VITALITY = balancedWords(
  "double-vitality",
  [{ at: START_TABLE, expect: words(START_WORDS), put: words(START_WORDS.map((w) => w * 2)) }],
  0xffff2,
);

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "vitality",
    label: "Vitality",
    normal: "Normal",
    changed: "No damage",
    hint: "Hits, crushes and falls off the screen cost no vitality.",
    patch: INFINITE_VITALITY,
  },
  {
    id: "start-vitality",
    label: "Starting vitality",
    normal: "Normal (100 to 220)",
    changed: "Doubled (200 to 440)",
    hint: "Each stage starts with twice the usual vitality.",
    patch: DOUBLE_VITALITY,
  },
];
