// The game sums its ROM at $330 but the compare is skipped, so no long
// needs balancing here (unlike Desert Strike's Tweaks).
//
// The places come from the public Game Genie codes for this game (almarsguides.com), decoded and
// read instruction by instruction. Each change is one whole instruction, and every branch lands on
// the start of the next instruction.

import type { HouseRule } from "../../machine/src/game.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { bytes } from "../shared/relocate.ts";

/**
 * Ammunition: at $1E934 a `bne.s` skips the `subq.w #1,(0,a0,d0.w)` that takes a round off the
 * weapon's count (words $FFD45A, $FFD45C, $FFD45E for A, B, C) when the word $FFCAC2 is not zero;
 * the `bne.s` becomes `bra.s`, so the round is never taken. The Game Genie code's own change.
 */
export const INFINITE_AMMO: RomPatch = {
  id: "infinite-ammo",
  edits: [{ at: 0x1e934, expect: bytes("6604 5370"), put: bytes("6004 5370") }],
};

/**
 * Heat: the mech's heat is the word $1DA of its record, the part of its damage that cools off.
 * A hit adds to it beside the lasting damage: `add.w d0,$1DA(a1)` at $1EB60 (a shot of kind 2, the Inferno's number: twice
 * the hit's damage) and $1EB68 (any other shot, half of it), `add.w d3,$1DA(a3)` at $1EC20
 * (running into things). Each becomes a `bra.s` to the next instruction, as the damage Tweak
 * does; nothing after them reads the flags. Firing adds no heat in this game, and the word $1BC
 * that `add.w d0,$1BC(a3)` at $1E406 raises is the charge of a held PPC or Gauss rifle, which is
 * left alone. No Game Genie code does this.
 */
export const NO_HEAT: RomPatch = {
  id: "no-heat",
  edits: [
    { at: 0x1eb60, expect: bytes("d169 01da"), put: bytes("6002 01da") },
    { at: 0x1eb68, expect: bytes("d169 01da"), put: bytes("6002 01da") },
    { at: 0x1ec20, expect: bytes("d76b 01da"), put: bytes("6002 01da") },
  ],
};

/**
 * Damage: lasting damage is added to the word $1C0 of the mech, by `add.w d0,$1C0(a1)` at
 * $1EB54 (enemy shots) and `add.w d4,$1C0(a3)` at $1EC1C (running into things). Each becomes a
 * `bra.s` to the next instruction, as the two Game Genie codes do.
 */
export const NO_DAMAGE: RomPatch = {
  id: "no-damage",
  edits: [
    { at: 0x1eb54, expect: bytes("d169 01c0"), put: bytes("6002 01c0") },
    { at: 0x1ec1c, expect: bytes("d96b 01c0"), put: bytes("6002 01c0") },
  ],
};

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "ammo",
    label: "Ammunition",
    normal: "Normal",
    changed: "Infinite",
    hint: "Firing does not use ammunition.",
    patch: INFINITE_AMMO,
  },
  { id: "heat", label: "Heat", normal: "Normal", changed: "No build-up", hint: "Hits do not heat the mech.", patch: NO_HEAT },
  {
    id: "damage",
    label: "Damage",
    normal: "Normal",
    changed: "None",
    hint: "Enemy shots and collisions do not wear the mech down.",
    patch: NO_DAMAGE,
  },
];
