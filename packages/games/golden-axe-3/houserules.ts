// Each Tweak balances the cartridge's 16-bit header checksum using its own spare word ($0117FA,
// $0117FC and $0117FE) in the $FF alignment padding, so all three Tweaks can be enabled together
// cleanly.

import type { HouseRule } from "../../machine/src/game.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

export const balancedWords = balancer(2, 0xffff);

/**
 * Starting continues ($FFC77C): initialised to 4 at game start via `move.b #4,($FFC77C).w` at
 * $0003B6. Raising it to 9 gives nine continues instead of four.
 */
export const NINE_CONTINUES = balancedWords(
  "nine-continues",
  [{ at: 0x0003b6, expect: bytes("11 fc 00 04 c7 7c"), put: bytes("11 fc 00 09 c7 7c") }],
  0x117fa,
);

/**
 * Starting lives ($013C(a0): $FFC8E0 for P1): stored as extra lives (2 = 3 total lives) at game
 * start ($00E420) and on continue ($00E6E8) via `move.b #2,$013C(a0)`. Changing both to 4 gives
 * five lives instead of three.
 */
export const FIVE_LIVES = balancedWords(
  "five-lives",
  [
    { at: 0x00e420, expect: bytes("11 7c 00 02 01 3c"), put: bytes("11 7c 00 04 01 3c") },
    { at: 0x00e6e8, expect: bytes("11 7c 00 02 01 3c"), put: bytes("11 7c 00 04 01 3c") },
  ],
  0x117fc,
);

/**
 * Starting magic pots ($0140(a0): $FFC8E4 for P1): when a player starts or respawns with zero
 * magic pots, $00E47C sets it to 1 via `move.b #1,$0140(a0)`. Changing it to 3 starts each life
 * with three magic pots instead of one.
 */
export const THREE_MAGIC = balancedWords(
  "three-magic",
  [{ at: 0x00e47c, expect: bytes("11 7c 00 01 01 40"), put: bytes("11 7c 00 03 01 40") }],
  0x117fe,
);

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "continues",
    label: "Starting continues",
    normal: "4",
    changed: "9",
    hint: "Start a game with nine continues instead of four.",
    patch: NINE_CONTINUES,
  },
  {
    id: "lives",
    label: "Starting lives",
    normal: "3",
    changed: "5",
    hint: "Start a game or continue with five lives instead of three.",
    patch: FIVE_LIVES,
  },
  {
    id: "magic",
    label: "Starting magic",
    normal: "1 pot",
    changed: "3 pots",
    hint: "Start each life with three magic pots instead of one.",
    patch: THREE_MAGIC,
  },
];
