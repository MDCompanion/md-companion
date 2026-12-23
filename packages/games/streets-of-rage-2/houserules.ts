// Both verified releases (US and Japan/Europe Bare Knuckle II) check their ROM checksum at start
// ($0320-$035C): a 16-bit word sum from $0200 to $1FFFFF, compared with $018E. Both builds have
// identical $FF trailing padding ($1F4BB2-$1FFFFF). Each Tweak sets its own spare word in that
// padding to keep the sum unchanged, so all three can be enabled together.

import type { HouseRule } from "../../machine/src/game.ts";
import { patchFits, type RomPatch } from "../../machine/src/patch.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

export const balancedWords = balancer(2, 0xffff);

function firstFitting(patches: readonly RomPatch[]): (rom: Uint8Array) => RomPatch | null {
  return (rom) => patches.find((p) => patchFits(rom, p)) ?? null;
}

function makeLivesPatch(name: string, sites: readonly number[]): RomPatch {
  return balancedWords(
    name,
    sites.map((at) => ({
      at,
      expect: bytes("35 78 fd 06 00 82"),
      put: bytes("35 7c 00 06 00 82"),
    })),
    0x1ffff0,
  );
}

function makeContinuesPatch(name: string, sites: readonly number[]): RomPatch {
  return balancedWords(
    name,
    sites.map((at) => ({
      at,
      expect: bytes("35 7c 00 03 00 a4"),
      put: bytes("35 7c 00 09 00 a4"),
    })),
    0x1ffff2,
  );
}

function makeFreeSpecialsPatch(name: string, sites: readonly number[]): RomPatch {
  return balancedWords(
    name,
    sites.map((at) => ({
      at,
      expect: bytes("51 6a 00 80"),
      put: bytes("4e 71 4e 71"),
    })),
    0x1ffff4,
  );
}

/**
 * Starting lives (P1 at $FFEF82, P2 at $FFF082): copied from the Options setting ($FFFD06, default
 * 2 reserve = 3 lives) on new game and continue via `move.w ($fd06).w,$82(a2)`. Replacing with
 * `move.w #6,$82(a2)` grants 7 lives (6 in reserve plus the active life) for both players.
 */
export const SEVEN_LIVES_US: RomPatch = makeLivesPatch("seven-lives-us", [0x6c3a, 0x6cc8, 0xb600]);
export const SEVEN_LIVES_JE: RomPatch = makeLivesPatch("seven-lives-je", [0x6c4e, 0x6cdc, 0xb61e]);

/**
 * Starting continues (P1 at $FFEFA4, P2 at $FFF0A4): initialized to 3 via `move.w #3,$a4(a2)`.
 * Raising both sites to 9 grants nine continues.
 */
export const NINE_CONTINUES_US: RomPatch = makeContinuesPatch("nine-continues-us", [0x6e02, 0x6e58]);
export const NINE_CONTINUES_JE: RomPatch = makeContinuesPatch("nine-continues-je", [0x6e16, 0x6e6c]);

/**
 * Special move health cost (P1 health at $FFEF80, P2 at $FFF080): all eight character special
 * routines (Special 1 and Special 2 for Axel, Blaze, Max, and Skate) subtract 8 health via
 * `subq.w #8,$80(a2)`. Replacing those instructions with `nop; nop` removes the health cost.
 */
export const FREE_SPECIALS_US: RomPatch = makeFreeSpecialsPatch(
  "free-specials-us",
  [0xaed6, 0xafaa, 0xb03e, 0xb17e, 0xb1ca, 0xb28c, 0xb2f4, 0xb3dc],
);
export const FREE_SPECIALS_JE: RomPatch = makeFreeSpecialsPatch(
  "free-specials-je",
  [0xaef4, 0xafc8, 0xb05c, 0xb19c, 0xb1e8, 0xb2aa, 0xb312, 0xb3fa],
);

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "lives",
    label: "Starting lives",
    normal: "3",
    changed: "7",
    hint: "Start and continue with seven lives instead of three (both players).",
    patch: SEVEN_LIVES_US,
    patchFor: firstFitting([SEVEN_LIVES_US, SEVEN_LIVES_JE]),
  },
  {
    id: "continues",
    label: "Starting continues",
    normal: "3",
    changed: "9",
    hint: "Start a game with nine continues instead of three (both players).",
    patch: NINE_CONTINUES_US,
    patchFor: firstFitting([NINE_CONTINUES_US, NINE_CONTINUES_JE]),
  },
  {
    id: "free-specials",
    label: "Special moves",
    normal: "Costs health",
    changed: "No health cost",
    hint: "Special moves no longer drain your health bar (all four characters).",
    patch: FREE_SPECIALS_US,
    patchFor: firstFitting([FREE_SPECIALS_US, FREE_SPECIALS_JE]),
  },
];
