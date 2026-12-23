// The game checks itself at start: the routine at $7E3E0 adds up the ROM as 16-bit words from $200
// to the end ($80000) and compares the total with the header word at $18E; a mismatch turns the
// screen red and loops at $7E410 for ever. (The public "master code" makes that routine return
// early, which leaves some work RAM different; this keeps the sum instead.) Each Tweak therefore
// also sets one word of the $FF padding after the last code ($7E414-$7FFFF, never read) to take
// away what its edits add to that sum. Each Tweak has its own word, so all can be on.
//
// The places come from the public Game Genie codes for this game's revision 1 (almarsguides,
// "Version 1.1"; the list for the first release is 2 bytes off on this dump), decoded and read
// instruction by instruction. Bart's record is at a6.

import type { HouseRule } from "../../machine/src/game.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

/**
 * The patch with one more edit at `spare` (an even address holding $FFFF) that takes away what the
 * edits add to the ROM's 16-bit sum of words, so the game's start-up check still passes.
 */
export const balancedWords = balancer(2, 0xffff);

/**
 * Lives (the byte at $1B6(a6), 3 at a new game): losing one runs `subq.b #1,$1B6(a6)` at $1DCE, and
 * the `beq.w` after it is the game over. It becomes `tst.b $1B6(a6)`, so the count stays and is never
 * zero there. (The game's own cheat flag at $1C2(a6) skips the same subtraction.)
 */
export const INFINITE_LIVES = balancedWords(
  "infinite-lives",
  [{ at: 0x1dce, expect: bytes("532e 01b6"), put: bytes("4a2e 01b6") }],
  0x7fff0,
);

/**
 * Starting level: a new game sets the level word with `move.w #1,$1B8(a6)` at $38C; the immediate
 * becomes 2 to 5. The choices share one spare word: only one of them is on at a time.
 */
export function startAt(level: number): RomPatch {
  return balancedWords(`start-level-${level}`, [{ at: 0x390, expect: bytes("0001"), put: [0, level] }], 0x7fff2);
}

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
    id: "level",
    label: "Starting level",
    normal: "Level 1",
    changed: "Level 2",
    hint: "A new game starts at the level chosen.",
    patch: startAt(2),
    more: [
      { value: "3", label: "Level 3", patch: startAt(3) },
      { value: "4", label: "Level 4", patch: startAt(4) },
      { value: "5", label: "Level 5", patch: startAt(5) },
    ],
  },
];

// Pause and choose an item: $257E arms the return to the glasses, counted
// down by $253C after unpausing. Use the same delay as an item use ($2554).
export const longerSelection: HouseRule = {
  id: "selection",
  label: "Item selection",
  normal: "Normal",
  changed: "Longer",
  hint: "After pause, the chosen item stays selected longer before the glasses return.",
  patch: balancedWords("longer-selection", [{ at: 0x257e, expect: bytes("1d7c 0096 0275"), put: bytes("1d7c 00fa 0275") }], 0x7fff4),
};
