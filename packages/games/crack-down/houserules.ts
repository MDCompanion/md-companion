// The game does not check its ROM: with a byte changed in the vector table and another in the
// lives code it still reached play, and no routine reads the header's sum at $18E.
// So no long needs balancing here (unlike Desert Strike's Tweaks).
//
// The places come from the public Game Genie codes for this game (almarsguides.com), decoded and
// read here instruction by instruction. The codes themselves are not used as they stand: three of
// them jump into the middle of an instruction or point the hit check at an odd address. Each change
// here is instead one whole instruction, a subtraction made a test (`subq` becomes `tst` on the
// same place, so the flags the next instruction reads still say "not below zero") or a conditional
// branch made unconditional. Both players are covered.

import type { HouseRule } from "../../machine/src/game.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { bytes } from "../shared/relocate.ts";

/** Lives: `subq.w #1,$FFE050` at $D6E4 (player 1 lost) and `subq.w #1,$FFE060` at $D82C (player 2) become `tst.w`. */
export const INFINITE_LIVES: RomPatch = {
  id: "infinite-lives",
  edits: [
    { at: 0xd6e4, expect: bytes("5379 00ff e050"), put: bytes("4a79 00ff e050") },
    { at: 0xd82c, expect: bytes("5379 00ff e060"), put: bytes("4a79 00ff e060") },
  ],
};

/** Credits: `subq.w #1,$FFE160` at $DB60 (a continue taken) becomes `tst.w`. */
export const INFINITE_CREDITS: RomPatch = {
  id: "infinite-credits",
  edits: [{ at: 0xdb60, expect: bytes("5379 00ff e160"), put: bytes("4a79 00ff e160") }],
};

/**
 * Hits: the routine at $6A08 asks, per player, whether anything touched them (`bsr $6B6A`) and
 * goes on to the next player when nothing did (`beq` at $6A16 for player 1, at $6A56 for player
 * 2). The `beq` becomes `bra`, so a touch is never taken as a hit.
 */
export const INVINCIBLE: RomPatch = {
  id: "invincible",
  edits: [
    { at: 0x6a16, expect: bytes("6700 0034"), put: bytes("6000 0034") },
    { at: 0x6a56, expect: bytes("6700 0036"), put: bytes("6000 0036") },
  ],
};

/** Ammunition: `subq.w #1,(a2)` at $2852A (a2 at the firing player's count, $FFE056 to $FFE068) becomes `tst.w (a2)`. */
export const INFINITE_AMMO: RomPatch = {
  id: "infinite-ammo",
  edits: [{ at: 0x2852a, expect: bytes("5352"), put: bytes("4a52") }],
};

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
    id: "credits",
    label: "Credits",
    normal: "Normal",
    changed: "Infinite",
    hint: "Continuing does not use a credit.",
    patch: INFINITE_CREDITS,
  },
  {
    id: "invincible",
    label: "Hits",
    normal: "Normal",
    changed: "No damage",
    hint: "Enemies and their shots do not hurt the players.",
    patch: INVINCIBLE,
  },
  {
    id: "ammo",
    label: "Ammunition",
    normal: "Normal",
    changed: "Infinite",
    hint: "Firing does not use ammunition.",
    patch: INFINITE_AMMO,
  },
];
