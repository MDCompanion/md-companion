// One patch for each of the six builds (builds.ts): every patch names the bytes it expects, so any
// other ROM is left as it is. The addresses below are the US build's.
//
// The places were found on the running game (the instruction that writes the value, caught while
// stepping) and read instruction by instruction; the routines are the ones the public disassembly
// (github.com/tylerphotos/beyondoasis-disasm) names Player_Update and the four spirits' updates.
//
// The game checks itself at start: the code at $34E adds up the ROM as 16-bit words from $200 to
// the end the header gives ($1A4: $2FFFFF) and compares the total with the header word at $18E; a
// changed copy stays on one colour for ever (seen with `npm run tweakcheck`). Each Tweak therefore
// also sets one word of the $FF padding at the end of the ROM ($2FDD91 to the end, after the last
// data; $2FEAEB in the build that holds the most) to take away what its edits add to that sum. Each has its own word, so all can be on together.

import type { HouseRule } from "../../machine/src/game.ts";
import { patchFits } from "../../machine/src/patch.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";
import { BUILDS } from "./builds.ts";
import type { Build } from "./builds.ts";

/** The patch with one more edit at `spare` (an even address holding $FFFF) that keeps the ROM's sum of words. */
export const balancedWords = balancer(2, 0xffff);

/**
 * Health (Ali's record +$8A, $FF1A72). A hit on Ali works out the damage in d0 (at least 1, at most
 * the health left), then `move.w $8A(a6),d1` / `sub.w d0,d1` at $5884 / `move.w d1,$8A(a6)`. The
 * subtraction becomes `nop`: the hit lands, Ali flinches, and the health written back is the same.
 */
const noDamage = (b: Build) =>
  balancedWords("no-damage", [{ at: b.hit, expect: bytes("9240 3d41 008a"), put: bytes("4e71 3d41 008a") }], 0x2ffff0);
export const NO_DAMAGE = noDamage(BUILDS[0]);

/**
 * Spirit points (Ali's record +$8E, $FF1A76). While a spirit is out its update counts a timer down
 * (its own +$8E, 45 ticks) and at each end takes one point: `move.w $8E(a5),d0` / `beq` (none left:
 * the spirit goes) / `subq.w #1,d0` / `move.w d0,$8E(a5)`. One copy in each spirit's update, in the
 * game's order: water $11B80, fire $12582, shadow $12F60, plant $138AE. Each `subq` becomes `nop`.
 * What a spirit's powers cost is left as it is.
 */
const spiritStays = (b: Build) =>
  balancedWords(
    "spirit-stays",
    b.drains.map((at) => ({ at, expect: bytes("5340 3b40 008e"), put: bytes("4e71 3b40 008e") })),
    0x2ffff2,
  );
export const SPIRIT_STAYS = spiritStays(BUILDS[0]);

/** The patch of whichever build the ROM is. */
const fitting = (patch: (b: Build) => RomPatch) => {
  const patches = BUILDS.map(patch);
  return (rom: Uint8Array) => patches.find((p) => patchFits(rom, p)) ?? null;
};

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "health",
    label: "Health",
    normal: "Normal",
    changed: "No damage",
    hint: "A hit still lands but takes no health.",
    patch: NO_DAMAGE,
    patchFor: fitting(noDamage),
  },
  {
    id: "spirit-points",
    label: "Spirit points",
    normal: "Normal",
    changed: "No drain",
    hint: "A summoned spirit no longer drains spirit points. Its powers still cost them.",
    patch: SPIRIT_STAYS,
    patchFor: fitting(spiritStays),
  },
];
