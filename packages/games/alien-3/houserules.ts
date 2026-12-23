// For the US/Europe revision 01.
//
// The places were found from the public Game Genie list for this game (gamegenie.com), whose codes
// were made for revision 00, then found again in revision 01 by the bytes around them and read
// instruction by instruction. Each change is a short branch over whole instructions or the
// immediate of a `move` the game already makes.
//
// The game checks itself on the way to the title: $25B6 (called at $C18C) adds up the ROM as words
// from $200 to the end and compares the sum with the header word at $18E. Each Tweak keeps the sum
// with one more edit in a word its own branch skips, so each can be on alone or with the others.

import type { HouseRule } from "../../machine/src/game.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

// A `bra.s` of `skip` bytes in place of the instruction word at `at`.
const over = (at: number, expect: string, skip = 2) => ({ at, expect: bytes(expect), put: [0x60, skip] });

/**
 * A slower mission clock: $10568 sets the frames per clock second ($FF0864) to 50 on a PAL console
 * and 60 on an NTSC one; $10598 counts frames up to it before $105BE takes a second off the clock.
 * Both become twice as long. The `bra.w` between the two becomes a `bra.s`, freeing the word after
 * it for the sum. $10568 runs as a level starts, so a level already under way keeps its pace.
 */
export const SLOW_CLOCK = balancer(2, 0x0008)(
  "slow-clock",
  [
    { at: 0x10576, expect: bytes("0032"), put: bytes("0064") },
    { at: 0x1057a, expect: bytes("6000"), put: bytes("6008") },
    { at: 0x10580, expect: bytes("003c"), put: bytes("0078") },
  ],
  0x1057c,
);

/**
 * Ammunition never spent: each weapon takes one off its packed-decimal count with two `sbcd`s
 * ($FF0844 pulse rifle, $FF0846 flame thrower, $FF0848 grenade launcher, $FF084A hand grenades;
 * the hand grenades have two throws). A branch skips both; the first skipped one keeps the sum.
 */
export const FULL_AMMO = balancer(2, 0x8308)(
  "full-ammo",
  [0x21928, 0x2179c, 0x21202, 0x213d8, 0x215da].map((at) => over(at, "8308")),
  0x2192a,
);

/**
 * Lives never lost: both ends of a life ($84E and $8CE) take one from the lives word ($FF090A) and
 * end the game at none; a branch goes on to the restart of the level instead. The skipped `ble.w`
 * at $852 keeps the sum.
 */
export const KEEP_LIVES = balancer(2, 0x6f00)("keep-lives", [over(0x84e, "536e", 6), over(0x8ce, "536e", 6)], 0x852);

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "clock",
    label: "Time",
    normal: "Normal",
    changed: "Doubled",
    hint: "Each level's time lasts twice as long.",
    patch: SLOW_CLOCK,
  },
  { id: "ammo", label: "Ammunition", normal: "Normal", changed: "Infinite", hint: "Firing costs no ammunition.", patch: FULL_AMMO },
  { id: "lives", label: "Lives", normal: "Normal", changed: "Infinite", hint: "You keep all your lives when you die.", patch: KEEP_LIVES },
];
