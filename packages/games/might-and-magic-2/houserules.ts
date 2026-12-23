// The game checks itself at start (as EA cartridges do): the routine at $BFC28,
// called by the `jsr` at $300, adds up the ROM as longs from 0 to $BFC27, leaving out the long at
// $18C, and stops unless the total is $3ACE1FBA. Each Tweak therefore also changes one long of the
// vector table's reserved part ($C0-$FF, all zero in this ROM, never read by the processor) by the
// opposite amount, so the total is unchanged. Each Tweak has its own long, so all can be on.
//
// Found by reading the code that the game runs (buttons only, US/Europe revision 01); every change
// is one whole instruction, or whole entries of a table. a5 holds $312 throughout, so the game's
// variables are a5-relative: $FFxxxx is d16 = xxxx - $312.

import type { HouseRule } from "../../machine/src/game.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

/** The end of what the start-up check adds up (the checking routine itself), and the total it wants. */
export const SUM_END = 0xbfc28;
export const SUM_WANTED = 0x3ace1fba;

/**
 * The patch with one more edit at `spare` (a long of the reserved vectors, holding 0) that takes
 * away what the edits add to the ROM's sum of longs, so the start-up check still passes.
 */
export const balanced = balancer(4, 0);

/**
 * Free Cartographer: the game fills its own Auto-Map record as if a member had the skill. The
 * routine at $E1DA counts the members holding a skill (a member's two skills are the two halves
 * of the byte +$55 of the record: the routine at $E190). After each step, two places ask it for
 * skill 3 (Cartographer) and skip the routine that marks the square when the count is 0:
 * `beq.s` at $10980 and at $10526, each made `nop`. Nothing else asks for the skill: the game's
 * Auto-Map screen shows whatever the record holds. Buying the skill still works and still costs
 * its 10 gold.
 */
export const FREE_CARTOGRAPHER: RomPatch = balanced(
  "free-cartographer",
  [
    { at: 0x10980, expect: bytes("6704"), put: bytes("4e71") },
    { at: 0x10526, expect: bytes("6704"), put: bytes("4e71") },
  ],
  0xc0,
);

/**
 * No natural aging: once a day (the routine at $10334, called when the day word goes up) each
 * member's day count (+$27 of the record) goes up by one, and at 181 the age (+$26) goes up by
 * one and the count starts again at 1; a year is 180 days. `addq.b #1,$26(a0,d0.w)` at $10372
 * is made `tst.b` of the same operand. Years added by spells, traps and the like (the routine at
 * $302E, which caps the age at 200) still count.
 */
export const NO_NATURAL_AGING: RomPatch = balanced(
  "no-natural-aging",
  [{ at: 0x10372, expect: bytes("5230 0026"), put: bytes("4a30 0026") }],
  0xc4,
);

/**
 * Faster messages: the game's own Delay setting (1 to 6, in the menu and in a fight) picks how
 * many frames a message stays from the table at $BFC1A: 45, 60, 75, 90, 180, 250 (copied to
 * the word $FFFE44 when chosen). Each entry is halved: 22, 30, 37, 45, 90, 125. "Wait" (the
 * setting that waits for a button) is unchanged. Until a value is chosen the word holds the
 * power-on default, 120 (`move.w #$78` at $4744), which is not in the table: it is halved too.
 * A game already running keeps the word it holds until Delay is chosen or the machine restarts.
 */
export const FASTER_MESSAGES: RomPatch = balanced(
  "faster-messages",
  [
    { at: 0xbfc1a, expect: bytes("2d 3c 4b 5a b4 fa"), put: bytes("16 1e 25 2d 5a 7d") },
    { at: 0x4744, expect: bytes("3b7c 0078 fb32"), put: bytes("3b7c 003c fb32") },
  ],
  0xc8,
);

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "free-cartographer",
    label: "Cartographer",
    normal: "Bought",
    changed: "Free",
    hint: "The game's own Auto-Map records every square as if a member had the Cartographer skill.",
    patch: FREE_CARTOGRAPHER,
  },
  {
    id: "no-natural-aging",
    label: "Natural aging",
    normal: "Normal",
    changed: "Off",
    hint: "Members no longer grow a year older every 180 days. Magical aging still counts.",
    patch: NO_NATURAL_AGING,
  },
  {
    id: "faster-messages",
    label: "Message delay",
    normal: "Normal",
    changed: "Half",
    hint: "Messages stay on screen half as long. A running game changes when Delay is next chosen or on restart.",
    patch: FASTER_MESSAGES,
  },
];
