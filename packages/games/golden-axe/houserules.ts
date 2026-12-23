// Both World Rev 00 and Rev 01 verify their ROM checksum at boot ($AF0-$B2C in Rev 00, $BEE
// compare in Rev 01): a 16-bit word sum from $200 to the end of the cartridge, compared with
// $18E. Each Tweak balances the sum using its own spare word in the trailing $FF padding
// ($7FD00-$7FFFF in Rev 00, $7FEC0-$7FFFF in Rev 01), so all Tweaks can be enabled together.

import type { HouseRule } from "../../machine/src/game.ts";
import { patchFits, type RomPatch } from "../../machine/src/patch.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

export const balancedWords = balancer(2, 0xffff);

function pick(r0: RomPatch, r1: RomPatch): (rom: Uint8Array) => RomPatch | null {
  return (rom) => (patchFits(rom, r0) ? r0 : patchFits(rom, r1) ? r1 : null);
}

/**
 * Starting continues ($FFFE34): initialised to 4 credits before starting 1P Arcade (one credit is
 * spent on entry, leaving 3 continues) via `moveq #4,d0` at $3990 and $399E in Rev 00 ($3B1E and
 * $3B2C in Rev 01). Raising both to `moveq #10,d0` leaves 9 continues in play.
 */
export const NINE_CONTINUES_R0 = balancedWords(
  "nine-continues",
  [
    { at: 0x3990, expect: bytes("70 04"), put: bytes("70 0a") },
    { at: 0x399e, expect: bytes("70 04"), put: bytes("70 0a") },
  ],
  0x7fff0,
);
export const NINE_CONTINUES_R1 = balancedWords(
  "nine-continues",
  [
    { at: 0x3b1e, expect: bytes("70 04"), put: bytes("70 0a") },
    { at: 0x3b2c, expect: bytes("70 04"), put: bytes("70 0a") },
  ],
  0x7fff0,
);

/**
 * Starting lives ($FFFE7C): set to 3 at game start ($40B0 in Rev 00, $4258 in Rev 01) and on
 * continue ($21E6 in Rev 00, $232C in Rev 01) via `move.w #$0300,($FFFE7C).w`. Both become 5.
 */
export const FIVE_LIVES_R0 = balancedWords(
  "five-lives",
  [
    { at: 0x40b0, expect: bytes("31 fc 03 00 fe 7c"), put: bytes("31 fc 05 00 fe 7c") },
    { at: 0x21e6, expect: bytes("31 fc 03 00 fe 7c"), put: bytes("31 fc 05 00 fe 7c") },
  ],
  0x7fff2,
);
export const FIVE_LIVES_R1 = balancedWords(
  "five-lives",
  [
    { at: 0x4258, expect: bytes("31 fc 03 00 fe 7c"), put: bytes("31 fc 05 00 fe 7c") },
    { at: 0x232c, expect: bytes("31 fc 03 00 fe 7c"), put: bytes("31 fc 05 00 fe 7c") },
  ],
  0x7fff2,
);

/**
 * Starting magic pots ($FFFE80): initialised to 1 at game start via `move.w #$0100,($FFFE80).w`
 * ($40B6 in Rev 00, $425E in Rev 01). Raising it to 3 starts Stage 1 with three magic pots.
 */
export const THREE_POTS_R0 = balancedWords(
  "three-pots",
  [{ at: 0x40b6, expect: bytes("31 fc 01 00 fe 80"), put: bytes("31 fc 03 00 fe 80") }],
  0x7fff4,
);
export const THREE_POTS_R1 = balancedWords(
  "three-pots",
  [{ at: 0x425e, expect: bytes("31 fc 01 00 fe 80"), put: bytes("31 fc 03 00 fe 80") }],
  0x7fff4,
);

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "continues",
    label: "Starting continues",
    normal: "3",
    changed: "9",
    hint: "Start Arcade mode with nine continues instead of three.",
    patch: NINE_CONTINUES_R0,
    patchFor: pick(NINE_CONTINUES_R0, NINE_CONTINUES_R1),
  },
  {
    id: "lives",
    label: "Starting lives",
    normal: "3",
    changed: "5",
    hint: "Start a game or continue with five lives instead of three.",
    patch: FIVE_LIVES_R0,
    patchFor: pick(FIVE_LIVES_R0, FIVE_LIVES_R1),
  },
  {
    id: "magic-pots",
    label: "Starting magic pots",
    normal: "1",
    changed: "3",
    hint: "Begin Stage 1 with three magic pots instead of one.",
    patch: THREE_POTS_R0,
    patchFor: pick(THREE_POTS_R0, THREE_POTS_R1),
  },
];
