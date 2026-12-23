// The game checks itself at power-on: the routine at $320 adds up the ROM as words from $200 to the
// end given in the header ($1A4) and compares the low 16 bits with the header word at $18E; a
// mismatch turns the screen red and loops at $356 for ever. Each Tweak therefore also sets one word
// of the zero padding at the end of the ROM ($FFF4A-$FFFFE, after the last sound data, never read)
// to take away what its edits add to that sum. Each Tweak has its own word, so all can be on.
//
// The places were found from the public cheat lists for this game (the almarsguides Game Genie
// page and the Action Replay RAM addresses), then read instruction by instruction. The public
// infinite-health code rewrites a compare into an `ori.b` on whatever a0 points at; here each
// change is one whole instruction of the same length: the subtraction becomes a test of the same
// register, so what follows sees the value unchanged and the carry clear.

import type { HouseRule } from "../../machine/src/game.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

/**
 * The patch with one more edit at `spare` (an even address holding $0000) that takes away what the
 * edits add to the ROM's 16-bit sum of words, so the game's power-on check still passes.
 */
export const balancedWords = balancer(2, 0);

/**
 * Health (the word at $FF9C10, 80 when full): the damage routine at $11F3E scales the hit by the
 * difficulty, then `sub.w d0,d1` at $11F6E takes it from the health in d1; that becomes
 * `tst.w d1`, so the clamp and the two stores after it write the health back as it was. The only
 * subtraction from that word in the ROM; falls into pits were not checked.
 */
export const INFINITE_HEALTH = balancedWords("infinite-health", [{ at: 0x11f6e, expect: bytes("9240"), put: bytes("4a41") }], 0xffff0);

/**
 * Lives (the BCD byte at $FFFB2F, shown as REST): losing one runs `sbcd d0,d1` at $12C60 with
 * d0 = 1, and a borrow there is the game over; that becomes `tst.b d1` (carry clear, so the
 * `bcs` is not taken and the same count is stored back).
 */
export const INFINITE_LIVES = balancedWords("infinite-lives", [{ at: 0x12c60, expect: bytes("8300"), put: bytes("4a01") }], 0xffff2);

/**
 * Jewels (the BCD byte at $FFFB0E; $FFFB0F is the copy the status display last drew): the three
 * places that take them, each `sbcd` from a copy in a data register, become `tst.b` of that register:
 * $1B7B6 (a sub-weapon throw, button C: seen), $148E2 (takes 1 or 2) and $177C2 (a shared
 * subtraction, whose `bcc` then skips its clamp to zero); the last two were read, not reached.
 */
export const INFINITE_JEWELS = balancedWords(
  "infinite-jewels",
  [
    { at: 0x148e2, expect: bytes("8903"), put: bytes("4a04") },
    { at: 0x1b7b6, expect: bytes("8501"), put: bytes("4a02") },
    { at: 0x177c2, expect: bytes("8300"), put: bytes("4a01") },
  ],
  0xffff4,
);

export const HOUSE_RULES: HouseRule[] = [
  { id: "health", label: "Health", normal: "Normal", changed: "No damage", hint: "Hits cost no health.", patch: INFINITE_HEALTH },
  {
    id: "lives",
    label: "Lives",
    normal: "Normal",
    changed: "Infinite",
    hint: "Losing a life leaves the count as it was.",
    patch: INFINITE_LIVES,
  },
  {
    id: "jewels",
    label: "Jewels",
    normal: "Normal",
    changed: "Infinite",
    hint: "Throwing a sub-weapon costs no jewels.",
    patch: INFINITE_JEWELS,
  },
];

// The scene before 1-1 normally runs only on a fresh start. Take the same branch
// as the game's own skip at $C3E2, straight to the cleanup at $C402.
export const SHORT_OPENING: HouseRule = {
  id: "opening",
  label: "Stage 1 intro",
  normal: "Show",
  changed: "Skip",
  hint: "Skip the scene after the first stage map on a new game.",
  patch: balancedWords("short-opening", [{ at: 0xc3e2, expect: bytes("6600001e"), put: bytes("6000001e") }], 0xffff6),
};
