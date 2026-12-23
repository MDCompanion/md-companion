// Soft landing. How the game lands a ship (revision 01, read from its code and watched on the
// running game): a descent starts at altitude $9FB with a speed of 1 ($FF9364, $FF9366). Every
// game frame the speed is added to the altitude ($74E6); gravity takes the planet's step from the
// speed every few frames ($A6DE), and holding A adds 2 while there is fuel ($808C). When the
// altitude goes below 0 the ship is on the ground: the altitude becomes 0 and the speed turns
// upward ($74F4). If it is then 24 or more ($74FE, `cmpi.w #$18,(a0)`), the ship bounces: the speed
// loses 24 and the game deals 20 damage ($35F6: shields, then armour, then the ship's systems; a
// damage level of $1C0 ends the game, "destroyed crashing on a planet"). Under 24 the speed is
// cleared and the ship is down. With no buttons at all a ship bounces until slow enough, taking
// 20 damage each time.
//
// The Tweak turns the `blt.w` after that compare into `bra.w`, so every touchdown takes the "slow
// enough" path: the ship stops where it touches, with no bounce and no damage. Nothing else
// changes: holding A still slows the ship or lifts it back to orbit, gravity is the same, and a
// world whose gravity the game warns will crush the hull ($74A0) still does.
//
// Both revisions add up their own ROM at power-on, skipping the header's sum at $18C, and on a
// wrong total stop on a blank screen: revision 00 at $F3CCC (longs $000000-$0F3CCB, total
// $5ADAAAA8), revision 01 at $FFFB0 (longs $000000-$0FFFAF, total $EE496DD1). The patch therefore
// takes the change back out of `subi.w #$18,(a0)` just after the check (the bounce the new branch
// always skips), so the sum is unchanged and the code that runs is the same.

import type { HouseRule } from "../../machine/src/game.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";
import { REV01, addressesOf } from "./addresses.ts";

/** `cmpi.w #$18,(a0)` then `blt.w` (+$18), and the same with `bra.w`. */
const SPEED_CHECK = bytes("0c50 0018 6d00 0018");
const ALWAYS_SLOW = bytes("0c50 0018 6000 0018");
/** The sum of longs is kept by the skipped `subi.w #$18,(a0)` after the check. */
const balancedBySubi = balancer(4, 0x04500018);

function softLanding(at: number): RomPatch {
  return balancedBySubi("soft-landing", [{ at, expect: SPEED_CHECK, put: ALWAYS_SLOW }], at + 8);
}

/** Revision 01's patch (the address the player falls back on). */
export const SOFT_LANDING: RomPatch = softLanding(REV01.rom.LANDING_SPEED_CHECK);

/** The patch at the place this ROM's revision has the check ($74FE in revision 01, $74C0 in 00). */
export function softLandingFor(rom: Uint8Array): RomPatch {
  return softLanding(addressesOf(rom).rom.LANDING_SPEED_CHECK);
}

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "landing",
    label: "Landing",
    normal: "Normal",
    changed: "Safe",
    hint: "Safe: touch down safely at any speed. Holding A still slows the ship or returns to orbit; crushing gravity still crushes.",
    patch: SOFT_LANDING,
    patchFor: softLandingFor,
  },
];
