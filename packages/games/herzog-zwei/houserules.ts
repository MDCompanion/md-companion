// The Tweaks work for player one's side only (the player in a one-player battle).
//
// Money is the word at +$54 of a mech's record (player one's $FF8B94, the other side's $FF8C94),
// shown times ten.
//
// The game checks itself at start: the code at $380 adds up the ROM as 16-bit words from $200 to
// the end ($7FFFF) and compares the total with the header word at $18E. Each Tweak therefore also
// sets one word of a run of $FF filler that no code or table reaches ($994E to $A3FF, between the
// sound tables and the computer's mech code) to keep that sum. Each has its own word, so both can be
// on together.

import type { HouseRule } from "../../machine/src/game.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

const balancedWords = balancer(2, 0xffff);

/**
 * Starting money. Player one's mech is set up by its own routine (from $2D00; the other side's from
 * $2DD0), which ends `move.w #$03E8,$54(a0)`: 1000, shown as 10000G. The value becomes $07D0.
 */
export const MORE_MONEY = balancedWords(
  "start-money",
  [{ at: 0x2db2, expect: bytes("317c 03e8 0054"), put: bytes("317c 07d0 0054") }],
  0x9f00,
);

/**
 * Income. Once a second the game adds each side's income in its own branch: player one's at $82E,
 * (the bases held + 1) times 4 (`lsl.w #2,d0` at $83E), doubled in one game type, capped at
 * $C350. The shift becomes `lsl.w #3,d0`, so player one's income is doubled and the other side's
 * (at $868) is not.
 */
export const MORE_INCOME = balancedWords("income", [{ at: 0x83e, expect: bytes("e548"), put: bytes("e748") }], 0x9f02);

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "start-money",
    label: "Starting money",
    normal: "10000G",
    changed: "20000G",
    hint: "You start each battle with twice the money. The other side starts as normal.",
    patch: MORE_MONEY,
  },
  {
    id: "income",
    label: "Income",
    normal: "Normal",
    changed: "Doubled",
    hint: "Your money grows twice as fast each second. The other side's income is unchanged.",
    patch: MORE_INCOME,
  },
];
