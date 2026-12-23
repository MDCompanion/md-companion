// Each Tweak balances the cartridge's 16-bit header checksum using its own spare word in the
// trailing $FF padding ($7FFFA-$7FFFF), so all three Tweaks can be enabled together cleanly.

import type { HouseRule } from "../../machine/src/game.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

export const balancedWords = balancer(2, 0xffff);

/**
 * Starting continues ($FF07E8): initialised to 3 at game start via `move.b #3,($FF07E8).l` at
 * $C524. Raising it to 9 gives nine continues instead of three.
 */
export const NINE_CONTINUES = balancedWords(
  "nine-continues",
  [{ at: 0xc524, expect: bytes("13 fc 00 03 00 ff 07 e8"), put: bytes("13 fc 00 09 00 ff 07 e8") }],
  0x7fffa,
);

/**
 * Starting lives ($8C(a0): $FF0880 for P1, $FF0924 for P2): set to 3 at P1 start ($036A), P2
 * start ($0396), and on continue ($A66C) via `move.b #3,$8C(a0)`. All three become 5.
 */
export const FIVE_LIVES = balancedWords(
  "five-lives",
  [
    { at: 0x036a, expect: bytes("11 7c 00 03 00 8c"), put: bytes("11 7c 00 05 00 8c") },
    { at: 0x0396, expect: bytes("11 7c 00 03 00 8c"), put: bytes("11 7c 00 05 00 8c") },
    { at: 0xa66c, expect: bytes("11 7c 00 03 00 8c"), put: bytes("11 7c 00 05 00 8c") },
  ],
  0x7fffc,
);

/**
 * Starting life bars ($4A(a0): $FF083E for P1): the player init helper at $1032 adds 3 to the
 * Options life-meter setting (`addq.b #3,d0` at $103E) on game start and continue. Changing it to
 * `addq.b #5,d0` begins with the full five life bars by default.
 */
export const FIVE_BARS = balancedWords("five-bars", [{ at: 0x103e, expect: bytes("56 00"), put: bytes("5a 00") }], 0x7fffe);

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "continues",
    label: "Starting continues",
    normal: "3",
    changed: "9",
    hint: "Start Normal mode with nine continues instead of three.",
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
    id: "life-bars",
    label: "Starting life bars",
    normal: "3",
    changed: "5",
    hint: "Start a game or continue with five life bars instead of three.",
    patch: FIVE_BARS,
  },
];
