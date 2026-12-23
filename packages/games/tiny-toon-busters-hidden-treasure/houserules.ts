// For the European cartridge.
//
// The game checks itself at start: the routine at $320 adds up the ROM as 16-bit words from $200 to
// the end given in the header ($1A4) and compares the total with the header word at $18E; a
// mismatch turns the screen red and loops at $35C for ever. Each Tweak therefore also sets one word
// of the $FF padding after the last data ($7FDC2-$7FFFF, never read) to take away what its edits add
// to that sum. Each Tweak has its own word, so all can be on together.
//
// The places come from the public Game Genie codes for the European cartridge (almarsguides.com),
// decoded and read here instruction by instruction.

import type { HouseRule } from "../../machine/src/game.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

/**
 * The patch with one more edit at `spare` (an even address holding $FFFF) that takes away what the
 * edits add to the ROM's 16-bit sum of words, so the game's start-up check still passes.
 */
export const balancedWords = balancer(2, 0xffff);

/**
 * Lives (the word at $FFFB08): losing one runs `subq.w #1,$FB08.w` at $2974, and the `bmi` after it
 * is the game over. It becomes `tst.w $FB08.w`, so the count stays and is never below zero there.
 */
export const INFINITE_LIVES = balancedWords(
  "infinite-lives",
  [{ at: 0x2974, expect: bytes("5378 fb08"), put: bytes("4a78 fb08") }],
  0x7fff0,
);

/**
 * Hearts (the word at $FFFB0A, at most the word at $FFFB0C): a hit runs `moveq #-1,d0` at $ABC4, then
 * the shared routine adds d0 to the hearts and stores them. It becomes `moveq #0,d0`, so a hit costs
 * nothing, while a heart picked up still adds one. (The public code `ACZT-BA8E` makes the same
 * change.) Falls and other instant losses are left as they are.
 */
export const NO_HIT_DAMAGE = balancedWords("no-hit-damage", [{ at: 0xabc4, expect: bytes("70ff"), put: bytes("7000") }], 0x7fff2);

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
    id: "hits",
    label: "Hits",
    normal: "Normal",
    changed: "No damage",
    hint: "Hits cost no hearts; falls still cost a life.",
    patch: NO_HIT_DAMAGE,
  },
];
