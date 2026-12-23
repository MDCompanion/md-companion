// No routine reads the header sum, and the Tweak check boots the patched game.
//
// Health is the long at player record +$B6. One routine takes it away,
// $52BE, called for each player every frame: d5 holds what the clock takes, +$C0 what hits since
// the last frame took, and `add.w d5,d2` / `ext.l d2` / `sub.l d2,$B6(a0)` at $53AE takes both;
// the `bgt` after it calls $5452 (the player dies) when nothing is left. The subtraction becomes
// `tst.l $B6(a0)`, so the `bgt` still sees the health as it is. The one other place that takes
// health, `subq.l #1,$B6(a0)` at $69D2 (every eighth frame while the flag at $FFE875 is set),
// becomes two `nop`s. Food and other gains still add.

import type { HouseRule } from "../../machine/src/game.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { bytes } from "../shared/relocate.ts";

export const HEALTH_STAYS: RomPatch = {
  id: "health-stays",
  edits: [
    { at: 0x53ae, expect: bytes("95a8 00b6"), put: bytes("4aa8 00b6") },
    { at: 0x69d2, expect: bytes("53a8 00b6"), put: bytes("4e71 4e71") },
  ],
};

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "health",
    label: "Health",
    normal: "Normal",
    changed: "Infinite",
    hint: "Neither the clock nor a hit takes health away. Food still adds it.",
    patch: HEALTH_STAYS,
  },
];
