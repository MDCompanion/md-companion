// Both verified releases (World revision 00 and revision 01) check their ROM checksum at start
// ($032A-$034A): a 16-bit word sum from $0200 to $7FFFF, compared with $018E. Both revisions share
// identical 68000 code at every patch site and identical $FF trailing padding ($7FF0E-$7FFFF).
// Each Tweak sets its own spare word in that padding to keep the sum unchanged, so all three can
// be enabled together.

import type { HouseRule } from "../../machine/src/game.ts";
import { patchFits, type RomPatch } from "../../machine/src/patch.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

export const balancedWords = balancer(2, 0xffff);

function single(patch: RomPatch): (rom: Uint8Array) => RomPatch | null {
  return (rom) => (patchFits(rom, patch) ? patch : null);
}

/**
 * Starting lives (P1 at $FFFF20, P2 at $FFFF23): initialized to 3 at game start ($11A06) and
 * computed from the Options setting ($FFCA) as `setting * 2 + 1` at $017B2 (`addq.w #1,d0`) and
 * on continue ($05684, `addq.w #1,d0`). Patching all three sites gives 7 lives instead of 3 on
 * the default setting (and adds 4 lives to any other Options choice).
 */
export const SEVEN_LIVES: RomPatch = balancedWords(
  "seven-lives",
  [
    { at: 0x017b2, expect: bytes("52 40"), put: bytes("5a 40") },
    { at: 0x05684, expect: bytes("52 40"), put: bytes("5a 40") },
    {
      at: 0x11a06,
      expect: bytes("11 fc 00 03 ff 20 11 fc 00 03 ff 23"),
      put: bytes("11 fc 00 07 ff 20 11 fc 00 07 ff 23"),
    },
  ],
  0x7fff0,
);

/**
 * Starting continues (P1 at $FFFF1A, P2 at $FFFF1C): initialized to 3 at boot ($1199E) and on a
 * new game ($017A2, `moveq #3,d0`). Both become 9.
 */
export const NINE_CONTINUES: RomPatch = balancedWords(
  "nine-continues",
  [
    { at: 0x017a2, expect: bytes("70 03"), put: bytes("70 09") },
    {
      at: 0x1199e,
      expect: bytes("31 fc 00 03 ff 1a 31 fc 00 03 ff 1c"),
      put: bytes("31 fc 00 09 ff 1a 31 fc 00 09 ff 1c"),
    },
  ],
  0x7fff2,
);

/**
 * Police special calls (P1 at $FFFF21, P2 at $FFFF24): refilled on every round start and every
 * respawn in Rounds 1-7 at $01F0E (`addq.b #1,d7`), while Round 8 still clears specials. Changing
 * it to `addq.b #3,d7` grants 3 police calls per life instead of 1.
 */
export const THREE_SPECIALS: RomPatch = balancedWords(
  "three-specials",
  [{ at: 0x01f0e, expect: bytes("52 07"), put: bytes("56 07") }],
  0x7fff4,
);

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "lives",
    label: "Starting lives",
    normal: "3",
    changed: "7",
    hint: "Start and continue with seven lives instead of three (adds four lives to the Options setting).",
    patch: SEVEN_LIVES,
    patchFor: single(SEVEN_LIVES),
  },
  {
    id: "continues",
    label: "Starting continues",
    normal: "3",
    changed: "9",
    hint: "Start a game with nine continues instead of three.",
    patch: NINE_CONTINUES,
    patchFor: single(NINE_CONTINUES),
  },
  {
    id: "specials",
    label: "Police special calls",
    normal: "1 per life",
    changed: "3 per life",
    hint: "Begin each round and each new life with three police special calls instead of one (Rounds 1-7).",
    patch: THREE_SPECIALS,
    patchFor: single(THREE_SPECIALS),
  },
];
