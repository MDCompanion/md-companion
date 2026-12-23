// The game checks itself at start: the routine at $292C adds up the ROM as 16-bit words from $200
// to the end ($FFFFF, the header's end address) and compares the total with the header word at
// $18E; when they differ it never leaves that routine. (The public "master code" makes the add a
// branch past the compare.) Each Tweak therefore also changes one spare word of the $FF padding at
// the very end of the ROM ($FEEDC-$FFFFF, inside the sum) by the opposite amount, so the total is
// unchanged. Each Tweak has its own spare word, so all of them can be on together.
//
// The credits field was found from the public RAM notes for this game (TASVideos' game resources
// page) and a memory watch; no Game Genie code is used.

import type { HouseRule } from "../../machine/src/game.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

/** What each spare word of the end padding holds in the ROM. */
const SPARE_HOLDS = 0xffff;

/**
 * The patch with one more edit at `spare` (an even address in the end padding, holding $FFFF) that
 * takes away what the edits add to the ROM's sum of words, so the start-up check still passes.
 */
export const balanced = balancer(2, SPARE_HOLDS);

/**
 * Credits: a house's credits are the long at +$12 of its record (the player's: $FF4D68 as
 * Atreides). Seven places take credits away, each a `sub.l Dn,$12(An)` on a house record: the
 * building tick at $C27A (seen paying for a slab), three more in the same routine (repair, upgrade
 * and the like: $BEEC, $C0A4, $C43E), $F6A8, the upkeep for power at $23C88 and a purchase by the
 * player's house at $28C26. Each becomes `tst.l $12(An)` on the same operand; no instruction after
 * any of them reads the flags the subtraction left. The checks before them ("is there enough?") are
 * untouched, so a thing still cannot be started with fewer credits than one payment.
 */
export const CREDITS_KEPT: RomPatch = balanced(
  "credits-kept",
  [
    { at: 0xbeec, expect: bytes("97ab 0012"), put: bytes("4aab 0012") },
    { at: 0xc0a4, expect: bytes("97ab 0012"), put: bytes("4aab 0012") },
    { at: 0xc27a, expect: bytes("99a8 0012"), put: bytes("4aa8 0012") },
    { at: 0xc43e, expect: bytes("99ab 0012"), put: bytes("4aab 0012") },
    { at: 0xf6a8, expect: bytes("91ab 0012"), put: bytes("4aab 0012") },
    { at: 0x23c88, expect: bytes("91aa 0012"), put: bytes("4aaa 0012") },
    { at: 0x28c26, expect: bytes("91a9 0012"), put: bytes("4aa9 0012") },
  ],
  0xffffe,
);

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "credits",
    label: "Credits",
    normal: "Normal",
    changed: "Infinite",
    hint: "Building, repairs and upkeep do not use up credits.",
    patch: CREDITS_KEPT,
  },
];
