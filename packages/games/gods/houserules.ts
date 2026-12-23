// The game does not check its ROM: a changed byte still reaches play. The places come from the public
// Game Genie codes for this game (almarsguides.com), decoded and read here instruction by
// instruction. The codes skip a subtraction with a short branch; here the subtraction becomes a
// test of the same word, one whole instruction of the same length, so the branch after it sees "not
// below zero", as it would with nothing lost.

import type { HouseRule } from "../../machine/src/game.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { bytes } from "../shared/relocate.ts";

/**
 * Energy: the bar (the word at $FFEF3C, 24 when full; the hero dies when it falls below zero) runs
 * down one step at a time towards the word at $FFEF3E, which hits lower. The step down,
 * `subq.w #1,$EF3C.w` at $3E0E, becomes `tst.w $EF3C.w`, so the bar never falls, while a step up
 * (healing) still works.
 */
export const INFINITE_ENERGY: RomPatch = {
  id: "infinite-energy",
  edits: [{ at: 0x3e0e, expect: bytes("5378 ef3c"), put: bytes("4a78 ef3c") }],
};

/**
 * Lives (the word at $FFF1CC, 2 spare at the start): losing one runs `subq.w #1,$F1CC.w` at $2C8A,
 * and the `bpl` after it carries on; it becomes `tst.w $F1CC.w`.
 */
export const INFINITE_LIVES: RomPatch = {
  id: "infinite-lives",
  edits: [{ at: 0x2c8a, expect: bytes("5378 f1cc"), put: bytes("4a78 f1cc") }],
};

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "energy",
    label: "Energy",
    normal: "Normal",
    changed: "Infinite",
    hint: "The energy bar never runs down.",
    patch: INFINITE_ENERGY,
  },
  {
    id: "lives",
    label: "Lives",
    normal: "Normal",
    changed: "Infinite",
    hint: "You keep all your lives when you die.",
    patch: INFINITE_LIVES,
  },
];
