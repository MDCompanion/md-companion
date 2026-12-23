// Neither verified release (US or Europe) verifies its header ROM checksum at boot (the retail
// Europe cartridge itself ships with a mismatched header sum), so no checksum-balancing edit is
// needed.

import type { HouseRule } from "../../machine/src/game.ts";
import { patchFits, type RomPatch } from "../../machine/src/patch.ts";
import { bytes } from "../shared/relocate.ts";

function pick(us: RomPatch, eu: RomPatch): (rom: Uint8Array) => RomPatch | null {
  return (rom) => (patchFits(rom, us) ? us : patchFits(rom, eu) ? eu : null);
}

/**
 * Starting lives (the word at $FFAAC6): initialized to 3 on a new game and on a continue
 * (`move.w #$0003,($FFAAC6).w` at $05BC/$06AE US, $05BA/$06A6 Europe). Both become 9 (the game's
 * own cap).
 */
export const NINE_LIVES_US: RomPatch = {
  id: "nine-lives",
  edits: [
    { at: 0x05bc, expect: bytes("31 fc 00 03 aa c6"), put: bytes("31 fc 00 09 aa c6") },
    { at: 0x06ae, expect: bytes("31 fc 00 03 aa c6"), put: bytes("31 fc 00 09 aa c6") },
  ],
};

export const NINE_LIVES_EU: RomPatch = {
  id: "nine-lives",
  edits: [
    { at: 0x05ba, expect: bytes("31 fc 00 03 aa c6"), put: bytes("31 fc 00 09 aa c6") },
    { at: 0x06a6, expect: bytes("31 fc 00 03 aa c6"), put: bytes("31 fc 00 09 aa c6") },
  ],
};

/**
 * Stage timer at half speed: the stage clock ticks down once every frame-rate frames (60 in US,
 * 50 in Europe) at `cmp.w ($FFABB2).w,d0` ($60B6 US) and `cmp.w ($FFABB0).w,d0` ($6026 Europe).
 * Replacing that compare with `cmpi.w #120,d0` (US) or `cmpi.w #100,d0` (Europe) doubles the time
 * per second on the stage clock without affecting any other timer.
 */
export const SLOW_TIMER_US: RomPatch = {
  id: "slow-timer",
  edits: [{ at: 0x60b6, expect: bytes("b0 78 ab b2"), put: bytes("0c 40 00 78") }],
};

export const SLOW_TIMER_EU: RomPatch = {
  id: "slow-timer",
  edits: [{ at: 0x6026, expect: bytes("b0 78 ab b0"), put: bytes("0c 40 00 64") }],
};

/**
 * Food restores full health: food pickups normally add 2 to energy (`addq.w #2,($FFAAC8).w` at
 * $1F56 US, $1F48 Europe) before clamping at 6. Changing the add to 6 refills the full 6-segment
 * energy bar.
 */
export const FULL_FOOD_US: RomPatch = {
  id: "full-food",
  edits: [{ at: 0x1f56, expect: bytes("54 78 aa c8"), put: bytes("5c 78 aa c8") }],
};

export const FULL_FOOD_EU: RomPatch = {
  id: "full-food",
  edits: [{ at: 0x1f48, expect: bytes("54 78 aa c8"), put: bytes("5c 78 aa c8") }],
};

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "lives",
    label: "Starting lives",
    normal: "3",
    changed: "9",
    hint: "Start a new game or continue with nine lives instead of three.",
    patch: NINE_LIVES_US,
    patchFor: pick(NINE_LIVES_US, NINE_LIVES_EU),
  },
  {
    id: "timer",
    label: "Stage timer",
    normal: "Normal",
    changed: "Half speed",
    hint: "The stage clock runs at half speed.",
    patch: SLOW_TIMER_US,
    patchFor: pick(SLOW_TIMER_US, SLOW_TIMER_EU),
  },
  {
    id: "food",
    label: "Food healing",
    normal: "+2",
    changed: "Full",
    hint: "Every food pickup restores all six energy segments instead of two.",
    patch: FULL_FOOD_US,
    patchFor: pick(FULL_FOOD_US, FULL_FOOD_EU),
  },
];
