// Both the US/Europe and Japan releases check their ROM checksum at start ($324-$346): a 16-bit
// word sum from $200 to the end address at $1A4, compared with $18E. Each Tweak therefore also
// sets one word in the trailing $FF padding ($7FE6C-$7FFFF in US/Europe, $7FCEA-$7FFFF in Japan)
// to keep the sum unchanged. Each Tweak uses its own spare word, so all can be on together.

import type { HouseRule } from "../../machine/src/game.ts";
import { patchFits, type RomPatch } from "../../machine/src/patch.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

export const balancedWords = balancer(2, 0xffff);

function pick(ue: RomPatch, jp: RomPatch): (rom: Uint8Array) => RomPatch | null {
  return (rom) => (patchFits(rom, ue) ? ue : patchFits(rom, jp) ? jp : null);
}

/**
 * Starting lives (the word at $FFF324): initialized to 3 in two places when starting a game or
 * continuing (`move.w #$0003,($FFF324).w` at $9720 and $9768 in US/Europe; $97B8 and $9800 in
 * Japan). Both become 9.
 */
export const NINE_LIVES_UE = balancedWords(
  "nine-lives",
  [
    { at: 0x9720, expect: bytes("31fc 0003 f324"), put: bytes("31fc 0009 f324") },
    { at: 0x9768, expect: bytes("31fc 0003 f324"), put: bytes("31fc 0009 f324") },
  ],
  0x7fff0,
);
export const NINE_LIVES_JP = balancedWords(
  "nine-lives",
  [
    { at: 0x97b8, expect: bytes("31fc 0003 f324"), put: bytes("31fc 0009 f324") },
    { at: 0x9800, expect: bytes("31fc 0003 f324"), put: bytes("31fc 0009 f324") },
  ],
  0x7fff0,
);

/**
 * Starting Power Stars (the word at $FFF322): Normal mode loads 3 into D0 (`moveq #3,d0` at $972A
 * in US/Europe; $97C2 in Japan) before checking difficulty ($FFFF0D). Changing it to `moveq #5,d0`
 * starts Normal mode with the full five-star bar without locking out the later stages as Practice
 * mode does.
 */
export const FIVE_STARS_UE = balancedWords("five-stars", [{ at: 0x972a, expect: bytes("7003"), put: bytes("7005") }], 0x7fff2);
export const FIVE_STARS_JP = balancedWords("five-stars", [{ at: 0x97c2, expect: bytes("7003"), put: bytes("7005") }], 0x7fff2);

/**
 * Apples and marbles between stages (the word at $FFF320): on entering a stage, `clr.w ($FFF320).w`
 * ($975E in US/Europe; $97F6 in Japan) resets the count to zero. Replacing it with `nop; nop`
 * keeps collected apples and marbles across stages.
 */
export const KEEP_APPLES_UE = balancedWords("keep-apples", [{ at: 0x975e, expect: bytes("4278 f320"), put: bytes("4e71 4e71") }], 0x7fff4);
export const KEEP_APPLES_JP = balancedWords("keep-apples", [{ at: 0x97f6, expect: bytes("4278 f320"), put: bytes("4e71 4e71") }], 0x7fff4);

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "lives",
    label: "Starting lives",
    normal: "3",
    changed: "9",
    hint: "Start a game or continue with nine lives instead of three.",
    patch: NINE_LIVES_UE,
    patchFor: pick(NINE_LIVES_UE, NINE_LIVES_JP),
  },
  {
    id: "power",
    label: "Starting power",
    normal: "3 stars",
    changed: "5 stars",
    hint: "Start Normal mode with all five Power Stars instead of three.",
    patch: FIVE_STARS_UE,
    patchFor: pick(FIVE_STARS_UE, FIVE_STARS_JP),
  },
  {
    id: "keep-apples",
    label: "Apples between stages",
    normal: "Cleared",
    changed: "Kept",
    hint: "Keep collected apples and marbles when entering a new stage.",
    patch: KEEP_APPLES_UE,
    patchFor: pick(KEEP_APPLES_UE, KEEP_APPLES_JP),
  },
];
