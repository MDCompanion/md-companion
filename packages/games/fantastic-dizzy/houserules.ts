// The first three changes come from the public
// Game Genie codes for this game (almarsguides.com), decoded and read here instruction by
// instruction. The codes skip an instruction with a short branch; here each change is one whole
// instruction of the same length that leaves the value as it was.

import type { HouseRule } from "../../machine/src/game.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

// Zero padding between the five pointers at $14520 and the table at $14820.
// Preserve the actual cartridge word sum even on dumps whose header differs.
const balance = balancer(2, 0);

/**
 * Lives (the word at $FF8148): losing one runs `subq.w #1,$8148.w` at $404E (a compare follows, not a
 * branch on the count); it becomes `tst.w $8148.w`.
 * Dizzy dies when the damage word $FF8138 reaches 64 (the check at $3F08), and the life is taken once
 * a button is pressed on the screen after.
 */
export const INFINITE_LIVES: RomPatch = balance(
  "infinite-lives",
  [{ at: 0x404e, expect: bytes("5378 8148"), put: bytes("4a78 8148") }],
  0x14600,
);

/**
 * Air under water (the word at $FF9126): each frame in water the routine at $124D0 runs
 * `subq.w #1,d0` at $124EE, then `bne` to the store (at zero Dizzy drowns); out of water it adds 8.
 * The subtraction becomes `tst.w d0`, so the air stays as it is under water and still refills.
 */
export const INFINITE_AIR: RomPatch = balance("infinite-air", [{ at: 0x124ee, expect: bytes("5340"), put: bytes("4a40") }], 0x14602);

/**
 * The puzzle's clock (the word at $FF9108, a second ends at 180): `addq.w #1,$9108.w` at $D040 (a
 * compare follows) becomes `tst.w $9108.w`, so the clock stands still.
 */
export const FROZEN_PUZZLE_CLOCK: RomPatch = balance(
  "frozen-puzzle-clock",
  [{ at: 0xd040, expect: bytes("5278 9108"), put: bytes("4a78 9108") }],
  0x14604,
);

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "lives",
    label: "Lives",
    normal: "Normal",
    changed: "Infinite",
    hint: "You keep all your lives when you die.",
    patch: INFINITE_LIVES,
  },
  {
    id: "air",
    label: "Air under water",
    normal: "Normal",
    changed: "Infinite",
    hint: "Dizzy can stay under water as long as he likes.",
    patch: INFINITE_AIR,
  },
  {
    id: "puzzle-clock",
    label: "Puzzle clock",
    normal: "Normal",
    changed: "Frozen",
    hint: "The clock in the puzzle never runs down.",
    patch: FROZEN_PUZZLE_CLOCK,
  },
];

// $142A and $145E cap each direction at index 9 in the 16.16 step table.
// $14AA computes the displacement and $1A9C still tests each intervening pixel.
export const BRISK_WALK = balance("brisk-walk", [{ at: 0x14fe, expect: bytes("0002 0000"), put: bytes("0003 0000") }], 0x14606);

// $311A-$3138, $316E and $317A start a slide of 40, 80 or 120 pixels.
// $303E calls each step twice. Move the picture and count down by the same
// amount, including both slides when exchanging an item with a full pack.
export const QUICK_ITEMS = balance(
  "quick-items",
  [
    { at: 0x31aa, expect: bytes("5378 80d0"), put: bytes("5578 80d0") },
    { at: 0x31b0, expect: bytes("5278 80d2"), put: bytes("5478 80d2") },
    { at: 0x31dc, expect: bytes("5378 80ce"), put: bytes("5578 80ce") },
    { at: 0x31e2, expect: bytes("5278 80cc"), put: bytes("5478 80cc") },
  ],
  0x14608,
);

export const COMFORT_RULES: HouseRule[] = [
  {
    id: "walk",
    label: "Walking speed",
    normal: "Normal",
    changed: "Brisk",
    hint: "Dizzy walks faster. Allow more room before a jump.",
    patch: BRISK_WALK,
  },
  {
    id: "items",
    label: "Item slide",
    normal: "Normal",
    changed: "Twice as fast",
    hint: "Shorten the wait when picking up, dropping or exchanging an item.",
    patch: QUICK_ITEMS,
  },
];
