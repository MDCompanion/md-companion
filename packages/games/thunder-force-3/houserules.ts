// The Japan/US release verifies its ROM checksum at boot ($0356-$0376): a 16-bit word sum over
// $000200-$07FFFF compared against header word $018E. The ROM ends with 133 bytes of $00 padding
// ($7FF7B-$7FFFF). Each Tweak balances its sum in its own trailing word so all Tweaks can be
// enabled together.

import type { HouseRule } from "../../machine/src/game.ts";
import { patchFits, type RomPatch } from "../../machine/src/patch.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

export const balancedWords = balancer(2, 0x0000);

function only(patch: RomPatch): (rom: Uint8Array) => RomPatch | null {
  return (rom) => (patchFits(rom, patch) ? patch : null);
}

/**
 * Starting lives: at new-game start, lives ($FFF2B4) is set to 4 (`move.w #4,($f2b4).w` at
 * $04FC). Changing the immediate to 9 starts a new game with nine lives.
 */
export const NINE_LIVES = balancedWords(
  "nine-lives",
  [{ at: 0x04fc, expect: bytes("31 fc 00 04 f2 b4"), put: bytes("31 fc 00 09 f2 b4") }],
  0x7fff0,
);

/**
 * Keep weapons after a death: on losing a life, Normal difficulty clears the active weapon bit in
 * $FFF2BD and resets selected weapon $FFF2BA to 0 at $41CE; Hard/Mania clears all collected
 * weapons ($FFF2BC) and resets $FFF2BA at $41DC. Replacing those clears with `nop` keeps collected
 * weapons and the selected weapon after a death on every difficulty.
 */
export const KEEP_WEAPONS = balancedWords(
  "keep-weapons",
  [
    {
      at: 0x41ce,
      expect: bytes("01 b8 f2 bd 42 78 f2 ba"),
      put: bytes("4e 71 4e 71 4e 71 4e 71"),
    },
    {
      at: 0x41dc,
      expect: bytes("42 78 f2 bc 42 78 f2 ba"),
      put: bytes("4e 71 4e 71 4e 71 4e 71"),
    },
  ],
  0x7fff2,
);

/**
 * Extra lives twice as often: score is stored in units of 10 ($FFF2A4), with the next extra-life
 * threshold at $FFF2B6 initialized to 2,000 (20,000 points) at $0502, checked at $0984, bumped to
 * 5,000 (50,000 points) at $098E, and raised by 5,000 (50,000 points) on each award after at
 * $099E. Halving those values grants extra lives at 10,000 and at multiples of 25,000.
 */
export const EXTRA_LIVES = balancedWords(
  "extra-lives",
  [
    { at: 0x0502, expect: bytes("21 fc 00 00 07 d0 f2 b6"), put: bytes("21 fc 00 00 03 e8 f2 b6") },
    { at: 0x0984, expect: bytes("0c b8 00 00 07 d0 f2 b6"), put: bytes("0c b8 00 00 03 e8 f2 b6") },
    { at: 0x098e, expect: bytes("23 fc 00 00 13 88 00 ff f2 b6"), put: bytes("23 fc 00 00 09 c4 00 ff f2 b6") },
    { at: 0x099e, expect: bytes("06 b8 00 00 13 88 f2 b6"), put: bytes("06 b8 00 00 09 c4 f2 b6") },
  ],
  0x7fff4,
);

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "lives",
    label: "Starting lives",
    normal: "4",
    changed: "9",
    hint: "Start a new game with nine lives instead of four.",
    patch: NINE_LIVES,
    patchFor: only(NINE_LIVES),
  },
  {
    id: "keep-weapons",
    label: "Keep weapons after a death",
    normal: "Lost on death",
    changed: "Kept",
    hint: "Keep collected weapons and your selected weapon when losing a life.",
    patch: KEEP_WEAPONS,
    patchFor: only(KEEP_WEAPONS),
  },
  {
    id: "extra-lives",
    label: "Extra lives",
    normal: "20k, 50k, 100k…",
    changed: "10k, 25k, 50k…",
    hint: "Award extra lives at 10,000 points and at each multiple of 25,000.",
    patch: EXTRA_LIVES,
    patchFor: only(EXTRA_LIVES),
  },
];
