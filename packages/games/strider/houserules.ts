// The game checks itself at power-on: the routine at $320 adds up the ROM as words from $200 to the
// end given in the header ($1A4) and compares the low 16 bits with the header word at $18E; a
// mismatch fills the palette red and loops at $3E4 for ever. Each Tweak therefore also sets one word
// of the $FF padding at the end of the ROM ($FE89C-$FFFFF, after the last data, never read) so that
// the sum is unchanged. Each Tweak has its own word, so all can be on.
//
// The places were found from the public Game Genie list for this game (almarsguides.com), then read
// here instruction by instruction. Every change is the immediate of a `move` the game already
// makes, so no branch or instruction length changes.

import type { HouseRule } from "../../machine/src/game.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

/**
 * The patch with one more edit at `spare` (an even address in the end padding, holding $FFFF) that
 * takes away what the edits add to the ROM's 16-bit sum of words, so the power-on check still passes.
 */
export const balancedWords = balancer(2, 0xffff);

/**
 * A longer life bar: the routine at $11F2 that sets up the bar for a new life stores its length
 * (the byte at $FFFC27, 3) and fills the five slots $FFFC3E-$FFFC42 ($81 full, $00 absent). The
 * length becomes 5 and the last two slots are filled too. Five is the game's own most (the
 * bar-extending pickup stops at 5, `cmpi.b #5` at $12E70).
 */
export const LONG_LIFE_BAR = balancedWords(
  "long-life-bar",
  [
    { at: 0x11f8, expect: bytes("0003"), put: bytes("0005") },
    { at: 0x1210, expect: bytes("0000"), put: bytes("0081") },
    { at: 0x1216, expect: bytes("0000"), put: bytes("0081") },
  ],
  0xffff0,
);

/**
 * More time per phase: each phase sets the timer word at $FFE110 (frames; 5,400 is the 1:30 shown)
 * at $286F6, or 7,200 (2:00) at $26C98 and $26CB4 for two later phases. Each value is doubled.
 */
export const MORE_TIME = balancedWords(
  "more-time",
  [
    { at: 0x286f8, expect: bytes("1518"), put: bytes("2a30") },
    { at: 0x26c9a, expect: bytes("1c20"), put: bytes("3840") },
    { at: 0x26cb6, expect: bytes("1c20"), put: bytes("3840") },
  ],
  0xffff2,
);

/**
 * Starting stage: a new game clears the stage byte ($FFFC0A, `move.b #0` at $296A) and then the
 * phase byte ($FFFC26); the stage's immediate becomes 1 to 4 (the second to the fifth stage).
 * The choices share one spare word: only one of them is on at a time.
 */
export function startAt(stage: number): RomPatch {
  return balancedWords(`start-stage-${stage + 1}`, [{ at: 0x296c, expect: bytes("0000"), put: [0, stage] }], 0xffff4);
}

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "life",
    label: "Life bar",
    normal: "Normal",
    changed: "Longer",
    hint: "Each life starts with five bars instead of three.",
    patch: LONG_LIFE_BAR,
  },
  { id: "time", label: "Time", normal: "Normal", changed: "Doubled", hint: "Each phase gives twice the time.", patch: MORE_TIME },
  {
    id: "stage",
    label: "Starting stage",
    normal: "Stage 1",
    changed: "Stage 2",
    hint: "A new game starts at the stage chosen.",
    patch: startAt(1),
    more: [
      { value: "3", label: "Stage 3", patch: startAt(2) },
      { value: "4", label: "Stage 4", patch: startAt(3) },
      { value: "5", label: "Stage 5", patch: startAt(4) },
    ],
  },
];
