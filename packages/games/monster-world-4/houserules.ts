// The places are the same in all fifteen recognised Japanese, fan-translated and official English
// builds (the game does not verify its header checksum at power-on).
//
// Each edit checks whole instruction or table bytes before the player can apply the patch.

import type { HouseRule } from "../../machine/src/game.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { bytes } from "../shared/relocate.ts";

/**
 * Asha's normal horizontal velocity clamp ($119EA-$11A0A) caps -$5BD2(a4) ($FFA42E, 8.8 fixed
 * point) at +$0200 (2.0 px/frame) going right and -$0200 ($FE00) going left. Raising the cap by
 * a quarter to +/-$0280 (2.5 px/frame) speeds up walking without altering acceleration, jumps, or
 * special movement states ($FFCC8C).
 */
export const FASTER_WALKING: RomPatch = {
  id: "faster-walking",
  edits: [
    { at: 0x119f0, expect: bytes("0c40 0200"), put: bytes("0c40 0280") },
    { at: 0x119f6, expect: bytes("397c 0200 a42e"), put: bytes("397c 0280 a42e") },
    { at: 0x119fe, expect: bytes("0c40 fe00"), put: bytes("0c40 fd80") },
    { at: 0x11a04, expect: bytes("397c fe00 a42e"), put: bytes("397c fd80 a42e") },
  ],
};

/**
 * Gold picked up from coins and gold bags ($298B0): a random word is masked by the first word of a
 * pair and added to the second, indexed from eleven (mask, least) pairs at $298C6. Every nonzero
 * mask is a run of low bits, so doubling both mask and least doubles every coin and bag drop with
 * the same distribution. Scripted gold rewards ($19DB6) are unchanged.
 */
export const GOLD_TABLE = 0x298c6;
export const GOLD_PAIRS: readonly (readonly [mask: number, least: number])[] = [
  [0x0000, 0x0001],
  [0x0003, 0x0006],
  [0x0007, 0x0011],
  [0x000f, 0x0022],
  [0x001f, 0x0044],
  [0x003f, 0x0087],
  [0x0000, 0x0000],
  [0x0000, 0x0000],
  [0x0000, 0x0000],
  [0x0000, 0x0064],
  [0x0000, 0x01f4],
];

const words = (ws: number[]): number[] => ws.flatMap((w) => [w >> 8, w & 0xff]);

export const MORE_GOLD: RomPatch = {
  id: "more-gold",
  edits: [
    {
      at: GOLD_TABLE,
      expect: words(GOLD_PAIRS.flat()),
      put: words(GOLD_PAIRS.flatMap(([mask, least]) => [mask * 2, least * 2])),
    },
  ],
};

/**
 * Collecting a Life Drop ($29912) increments ($FFDA7C) and compares it to 10 ($000A) at $29916
 * before granting a blue heart via $1A878 (which drains $FFDA7C to 0, up to the normal cap of 15
 * blue hearts). Lowering the threshold to 5 ($0005) eases missed drops in areas you cannot revisit.
 */
export const FIVE_DROPS: RomPatch = {
  id: "five-drops",
  edits: [{ at: 0x29916, expect: bytes("0c78 000a da7c"), put: bytes("0c78 0005 da7c") }],
};

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "walking",
    label: "Walking speed",
    normal: "Normal",
    changed: "Faster",
    hint: "Asha walks a quarter faster on foot; jumps and special movement are unchanged.",
    patch: FASTER_WALKING,
  },
  {
    id: "gold",
    label: "Gold from coins",
    normal: "Normal",
    changed: "Doubled",
    hint: "Coins and gold bags picked up are worth twice as much.",
    patch: MORE_GOLD,
  },
  {
    id: "drops",
    label: "Life Drops per heart",
    normal: "10",
    changed: "5",
    hint: "Every five Life Drops grant a blue heart instead of ten, up to the normal limit.",
    patch: FIVE_DROPS,
  },
];
