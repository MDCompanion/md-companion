// Both the US and Japan ("Thunder Force II MD") releases verify their ROM checksum at boot
// (US $0BC2-$0BE2, Japan $0BBC-$0BDC): a 16-bit word sum over $000200-$07FFFF compared against
// header word $018E. Both builds end with $0200 bytes of $FF padding ($7FE00-$7FFFF). Each Tweak
// balances its sum in its own trailing word so all Tweaks can be enabled together.

import type { HouseRule } from "../../machine/src/game.ts";
import { patchFits, type RomPatch } from "../../machine/src/patch.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

export const balancedWords = balancer(2, 0xffff);

function pick(us: RomPatch, jp: RomPatch): (rom: Uint8Array) => RomPatch | null {
  return (rom) => (patchFits(rom, us) ? us : patchFits(rom, jp) ? jp : null);
}

/**
 * Starting lives: at boot the default stock ($FF9828) is set to 3 (`move.w #3,($9828).w` at
 * $08FE in US, $08F8 in Japan) and copied into lives ($FF981C) when a new game begins. Changing
 * the default to 9 starts a new game with nine lives.
 */
export const NINE_LIVES_US = balancedWords(
  "nine-lives",
  [{ at: 0x08fe, expect: bytes("31 fc 00 03 98 28"), put: bytes("31 fc 00 09 98 28") }],
  0x7fff0,
);
export const NINE_LIVES_JP = balancedWords(
  "nine-lives",
  [{ at: 0x08f8, expect: bytes("31 fc 00 03 98 28"), put: bytes("31 fc 00 09 98 28") }],
  0x7fff0,
);

/**
 * Keep weapons and Claws after a death: on losing a life, top-view clears Claws ($FF9A00),
 * current weapon ($FF99E8) and weapon flags ($FF99EA-$FF99EF) at US $1E1A / Japan $1E14;
 * side-view clears Claws ($FF9A04) at US $1364 / Japan $135E and side-view weapons
 * ($FF99F4-$FF99FB) at US $1378 / Japan $1372. Replacing those clears with `nop` keeps both
 * weapons and Claws after a death in either view.
 */
export const KEEP_WEAPONS_US = balancedWords(
  "keep-weapons",
  [
    {
      at: 0x1e1a,
      expect: bytes("42 79 00 ff 9a 00 42 78 99 e8 42 b8 99 ea 42 78 99 ee"),
      put: bytes("4e 71 4e 71 4e 71 4e 71 4e 71 4e 71 4e 71 4e 71 4e 71"),
    },
    {
      at: 0x1364,
      expect: bytes("42 78 9a 04"),
      put: bytes("4e 71 4e 71"),
    },
    {
      at: 0x1378,
      expect: bytes("42 78 99 f4 42 b8 99 f6 42 78 99 fa"),
      put: bytes("4e 71 4e 71 4e 71 4e 71 4e 71 4e 71"),
    },
  ],
  0x7fff2,
);
export const KEEP_WEAPONS_JP = balancedWords(
  "keep-weapons",
  [
    {
      at: 0x1e14,
      expect: bytes("42 79 00 ff 9a 00 42 78 99 e8 42 b8 99 ea 42 78 99 ee"),
      put: bytes("4e 71 4e 71 4e 71 4e 71 4e 71 4e 71 4e 71 4e 71 4e 71"),
    },
    {
      at: 0x135e,
      expect: bytes("42 78 9a 04"),
      put: bytes("4e 71 4e 71"),
    },
    {
      at: 0x1372,
      expect: bytes("42 78 99 f4 42 b8 99 f6 42 78 99 fa"),
      put: bytes("4e 71 4e 71 4e 71 4e 71 4e 71 4e 71"),
    },
  ],
  0x7fff2,
);

/**
 * Extra lives twice as often: score is stored in units of 10 ($FF9808), with the next extra-life
 * threshold at $FF981E initialized to 2,000 (20,000 points) at US $09C8 / Japan $09C2 and raised
 * by 10,000 (100,000 points) on each award at US $062A, $07D8, $68FA / Japan $0622, $07D6, $68F4.
 * Halving both grants extra lives at 10,000 points and every 50,000 after.
 */
export const EXTRA_LIVES_US = balancedWords(
  "extra-lives",
  [
    { at: 0x09c8, expect: bytes("21 fc 00 00 07 d0 98 1e"), put: bytes("21 fc 00 00 03 e8 98 1e") },
    { at: 0x062a, expect: bytes("06 b8 00 00 27 10 98 1e"), put: bytes("06 b8 00 00 13 88 98 1e") },
    { at: 0x07d8, expect: bytes("06 b8 00 00 27 10 98 1e"), put: bytes("06 b8 00 00 13 88 98 1e") },
    { at: 0x68fa, expect: bytes("06 b8 00 00 27 10 98 1e"), put: bytes("06 b8 00 00 13 88 98 1e") },
  ],
  0x7fff4,
);
export const EXTRA_LIVES_JP = balancedWords(
  "extra-lives",
  [
    { at: 0x09c2, expect: bytes("21 fc 00 00 07 d0 98 1e"), put: bytes("21 fc 00 00 03 e8 98 1e") },
    { at: 0x0622, expect: bytes("06 b8 00 00 27 10 98 1e"), put: bytes("06 b8 00 00 13 88 98 1e") },
    { at: 0x07d6, expect: bytes("06 b8 00 00 27 10 98 1e"), put: bytes("06 b8 00 00 13 88 98 1e") },
    { at: 0x68f4, expect: bytes("06 b8 00 00 27 10 98 1e"), put: bytes("06 b8 00 00 13 88 98 1e") },
  ],
  0x7fff4,
);

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "lives",
    label: "Starting lives",
    normal: "3",
    changed: "9",
    hint: "Start a new game with nine lives instead of three.",
    patch: NINE_LIVES_US,
    patchFor: pick(NINE_LIVES_US, NINE_LIVES_JP),
  },
  {
    id: "keep-weapons",
    label: "Weapons after a death",
    normal: "Lost",
    changed: "Kept",
    hint: "Keep collected weapons and Claws after losing a life in both top-view and side-view stages.",
    patch: KEEP_WEAPONS_US,
    patchFor: pick(KEEP_WEAPONS_US, KEEP_WEAPONS_JP),
  },
  {
    id: "extra-lives",
    label: "Extra lives",
    normal: "20k / 100k",
    changed: "10k / 50k",
    hint: "Earn extra lives at 10,000 points and every 50,000 after, instead of 20,000 and 100,000.",
    patch: EXTRA_LIVES_US,
    patchFor: pick(EXTRA_LIVES_US, EXTRA_LIVES_JP),
  },
];
