// The game does not check its ROM: with one padding byte changed ($7FFF0) it reached play with work
// RAM equal to the original's on every frame (2,400 frames, buttons only). So no Tweak needs a
// balancing word.
//
// The places were found from the public Game Genie list for this game (almarsguides.com), decoded
// and read here instruction by instruction. Where a code is a `bra.s` over the second word of an
// instruction, the same place is patched here as whole instructions instead. Work RAM is reached
// through a5 = $200, so `$D25A(a5)` is $FFD45A.

import type { HouseRule } from "../../machine/src/game.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { bytes } from "../shared/relocate.ts";

/**
 * Lives (the word at $FFD45A, 3 at the start): losing one calls a subtraction and stores its
 * answer with `move.w d0,$D25A(a5)` at $4131A; the `bgt` two instructions on tests that store's
 * flags (lives left: play on; none: the continue screen). That becomes `tst.w $D25A(a5)` (same
 * length, same flags for the value tested): the count stays and is above zero, so play goes on.
 */
export const INFINITE_LIVES: RomPatch = {
  id: "infinite-lives",
  edits: [{ at: 0x4131a, expect: bytes("3b40 d25a"), put: bytes("4a6d d25a") }],
};

/**
 * Invincibility after a hit (the timer word at $FFD4CA, counted down every other frame): a hit
 * sets it to 300 for the knock-back ($415A6), and when that ends `move.w #120,$16(a3)` at $415B4
 * (a3 = $FFD4B4) leaves 120, about 4 seconds; a second place, $32E0E, also sets 120. Both become
 * 300, about 10 seconds.
 */
export const LONGER_INVINCIBILITY: RomPatch = {
  id: "longer-invincibility",
  edits: [
    { at: 0x415b6, expect: bytes("0078"), put: bytes("012c") },
    { at: 0x32e10, expect: bytes("0078"), put: bytes("012c") },
  ],
};

/**
 * The game's own debug keys on the pause screen: the pause routine tests the flag byte $FFCFFC
 * (never set in play) with `beq.w` at $5700A past them; that branch becomes two `nop`s. Paused,
 * A refills health, B gives invincibility, and C shows Taz's position and the level number, which
 * Left and Right change; Start then goes to the start of that level.
 */
export const DEBUG_KEYS: RomPatch = { id: "debug-keys", edits: [{ at: 0x5700a, expect: bytes("6700 00c8"), put: bytes("4e71 4e71") }] };

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "lives",
    label: "Lives",
    normal: "Normal",
    changed: "Infinite",
    hint: "Losing a life leaves the count as it was.",
    patch: INFINITE_LIVES,
  },
  {
    id: "invincible",
    label: "Safe after a hit",
    normal: "Normal",
    changed: "Longer",
    hint: "After a hit Taz is safe for about 10 seconds instead of 4.",
    patch: LONGER_INVINCIBILITY,
  },
  {
    id: "debug",
    label: "Debug keys",
    normal: "Off",
    changed: "On",
    hint: "Paused: A refills health, B gives invincibility, C then Left or Right picks a level, Start goes there.",
    patch: DEBUG_KEYS,
  },
];
