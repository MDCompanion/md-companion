// Ecco's record is at $FFB610: air the word at +$26 ($FFB636, full
// $380), health the word at +$24 ($FFB634, full $38).
//
// The game checks itself at start: the code at $306 adds up the ROM as 16-bit words from $200 to the
// end the header gives ($1A4: $FFFFF) and compares the total with the header word at $18E. Each
// Tweak therefore also sets one word of the $FF padding at the end of the ROM ($F72FC to the end,
// after the last data) to keep that sum. Each has its own word, so both can be on together.

import type { HouseRule } from "../../machine/src/game.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

const balancedWords = balancer(2, 0xffff);

/**
 * Air. Three places take it, each a `subq.w` on Ecco's +$26: $45D9A (one every fourth frame under
 * water), $49DAA (four at a time, from a thing that drains air) and $50414 (one every sixteenth
 * frame, in a second loop that points at Ecco's record itself). Each becomes the same-size `tst.w`
 * of the same word; no branch reads the flags after them. Breathing at the surface still fills it.
 */
export const AIR_STAYS = balancedWords(
  "air-stays",
  [
    { at: 0x45d9a, expect: bytes("536a 0026"), put: bytes("4a6a 0026") },
    { at: 0x49daa, expect: bytes("5969 0026"), put: bytes("4a69 0026") },
    { at: 0x50414, expect: bytes("5369 0026"), put: bytes("4a69 0026") },
  ],
  0xffff0,
);

/**
 * Health. Many things hurt Ecco, each with its own subtraction, so this uses the game's own hidden
 * cheat instead: the meter routine (from $4EB1E, every frame in play) begins `tst.b ($FFB874).w` /
 * `beq.s` past `lea ($FFB610).w,a2` / `move.w #$381,$26(a2)` / `move.w #$39,$24(a2)`, which fills
 * air and health while the cheat's flag is set. The `beq` becomes `nop` and the air line three
 * `nop`s, so only health is filled, every frame, and the air Tweak stays its own.
 */
export const HEALTH_FULL = balancedWords(
  "health-full",
  [
    { at: 0x4eb3c, expect: bytes("6710"), put: bytes("4e71") },
    { at: 0x4eb42, expect: bytes("357c 0381 0026"), put: bytes("4e71 4e71 4e71") },
  ],
  0xffff2,
);

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "air",
    label: "Air",
    normal: "Normal",
    changed: "Infinite",
    hint: "Ecco can stay under water as long as you like. The surface still fills his air.",
    patch: AIR_STAYS,
  },
  {
    id: "health",
    label: "Health",
    normal: "Normal",
    changed: "No damage",
    hint: "A hit still lands, but his health refills at once.",
    patch: HEALTH_FULL,
  },
];
