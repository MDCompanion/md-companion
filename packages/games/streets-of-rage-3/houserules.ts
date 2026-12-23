// All four verified releases (US, Europe Apr 1994, Europe May 1994, and Japan Bare Knuckle III)
// check their ROM checksum at start ($0364-$0384): a 16-bit word sum from $0200 to $2FFFFF,
// compared with $018E. All four have identical $FF trailing padding ($2FFFB5-$2FFFFF). Each Tweak
// sets its own spare word in that padding to keep the sum unchanged, so all three can be enabled
// together.

import type { HouseRule } from "../../machine/src/game.ts";
import { patchFits, type RomPatch } from "../../machine/src/patch.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

export const balancedWords = balancer(2, 0xffff);

function firstFitting(patches: readonly RomPatch[]): (rom: Uint8Array) => RomPatch | null {
  return (rom) => patches.find((p) => patchFits(rom, p)) ?? null;
}

function makeContinuesPatch(name: string, at: number): RomPatch {
  return balancedWords(
    name,
    [
      {
        at,
        expect: bytes("31 fc 00 03 df a0 31 fc 00 03 e0 a0"),
        put: bytes("31 fc 00 09 df a0 31 fc 00 09 e0 a0"),
      },
    ],
    0x2ffff2,
  );
}

function makeFreeSpecialsPatch(name: string, at: number): RomPatch {
  return balancedWords(
    name,
    [
      {
        at,
        expect: bytes("45 f8 f6 18 42 52 4e 75"),
        put: bytes("45 f8 f6 18 4e 71 4e 75"),
      },
    ],
    0x2ffff4,
  );
}

/**
 * Starting lives: the boot default Options setting ($FFFF0A, default 3 lives = 2 in reserve) is
 * initialized at $0346 on all four verified builds and copied to P1 ($FFDF8A) and P2 ($FFE08A) on
 * new game and continue. Raising it to 7 grants seven lives (6 in reserve) on start and continue.
 */
export const SEVEN_LIVES: RomPatch = balancedWords(
  "seven-lives",
  [{ at: 0x00346, expect: bytes("31 fc 00 03 ff 0a"), put: bytes("31 fc 00 07 ff 0a") }],
  0x2ffff0,
);

/**
 * Starting continues (P1 at $FFDFA0, P2 at $FFE0A0): initialized to 3 on new game. Raising both
 * writes to 9 grants nine continues for both players.
 */
export const NINE_CONTINUES_US_EU_APR: RomPatch = makeContinuesPatch("nine-continues-us-eu-apr", 0x13e3c);
export const NINE_CONTINUES_EU_MAY: RomPatch = makeContinuesPatch("nine-continues-eu-may", 0x13cd8);
export const NINE_CONTINUES_BK3_JP: RomPatch = makeContinuesPatch("nine-continues-bk3-jp", 0x14cdc);

/**
 * Special moves cost no health: the special-meter reset routine clears P1 ($FFF616) or P2
 * ($FFF618) via `clr.w (a2)`. Replacing `clr.w (a2)` with `nop` keeps the meter at OK so special
 * moves never drain health (all characters).
 */
export const FREE_SPECIALS_US_EU_APR: RomPatch = makeFreeSpecialsPatch("free-specials-us-eu-apr", 0x0de76);
export const FREE_SPECIALS_EU_MAY: RomPatch = makeFreeSpecialsPatch("free-specials-eu-may", 0x0dd12);
export const FREE_SPECIALS_BK3_JP: RomPatch = makeFreeSpecialsPatch("free-specials-bk3-jp", 0x0db3e);

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "lives",
    label: "Starting lives",
    normal: "3",
    changed: "7",
    hint: "Start and continue with seven lives instead of three (both players).",
    patch: SEVEN_LIVES,
    patchFor: firstFitting([SEVEN_LIVES]),
  },
  {
    id: "continues",
    label: "Starting continues",
    normal: "3",
    changed: "9",
    hint: "Start a game with nine continues instead of three (both players).",
    patch: NINE_CONTINUES_US_EU_APR,
    patchFor: firstFitting([NINE_CONTINUES_US_EU_APR, NINE_CONTINUES_EU_MAY, NINE_CONTINUES_BK3_JP]),
  },
  {
    id: "free-specials",
    label: "Special moves",
    normal: "Uses meter / health",
    changed: "Always free",
    hint: "Keep the special meter full so special moves never drain your health bar.",
    patch: FREE_SPECIALS_US_EU_APR,
    patchFor: firstFitting([FREE_SPECIALS_US_EU_APR, FREE_SPECIALS_EU_MAY, FREE_SPECIALS_BK3_JP]),
  },
];
