// For the US/Europe build.
//
// Places and meanings from the public disassembly (ShiningForceCentral/SITDDISASM; names and
// addresses only, no code copied), each checked against the ROM byte for byte (`expect`). The game
// has a routine that sums its ROM (CalculateRomChecksum, $4ABE) but nothing in the disassembly calls
// it, so no edit needs balancing (`npm run tweakcheck` boots every patch from power-on).

import type { HouseRule, RuleSuggest } from "../../machine/src/game.ts";
import type { RomEdit, RomPatch } from "../../machine/src/patch.ts";
import { bytes } from "../shared/relocate.ts";

/**
 * Random battles. Each step in a labyrinth or cave calls the check at $5CFA: the square's zone
 * (0 to 7) picks a threshold from the table at $5D44 (`00 0F 19 26 00 00 00 00`), a random number
 * 1 to 254 is drawn (the generator at $1192, scaled by 254), and a battle starts when the number is
 * not above the threshold, so the chance is threshold / 254. Off: the `bhi.s` at $5D3A that skips
 * the battle becomes `bra.s` (the published Game Genie code AKRT-AA34 makes the same change). Two
 * thirds, Half and A third scale the three non-zero thresholds, rounded to the nearest; a zone that
 * had battles keeps a non-zero entry, which the routine at $5C3E also tests. Battles the story sets
 * up do not pass through this check.
 */
const RATES = (put: string): RomEdit => ({ at: 0x5d45, expect: bytes("0f 19 26"), put: bytes(put) });
export const NO_RANDOM_BATTLES: RomPatch = {
  id: "no-random-battles",
  edits: [{ at: 0x5d3a, expect: bytes("6202 4e75"), put: bytes("6002 4e75") }],
};
export const TWO_THIRDS_RANDOM_BATTLES: RomPatch = { id: "two-thirds-random-battles", edits: [RATES("0a 11 19")] };
export const HALF_RANDOM_BATTLES: RomPatch = { id: "half-random-battles", edits: [RATES("08 0d 13")] };
export const THIRD_RANDOM_BATTLES: RomPatch = { id: "third-random-battles", edits: [RATES("05 08 0d")] };

/**
 * Battle rewards. Each enemy beaten adds its experience to a total at $FF3E04 and its gold to
 * $FF3E00. After a won battle every way out reaches $24E00 once, which copies the experience total
 * to the number the message prints ($FF3A54); the gold is printed and added next, and then each
 * member still standing gets the experience total (the adders at $2262 and $22E6 cap at 9,999,999).
 * The copy at $24E00 becomes `jsr` to a few lines in the ROM's $FF padding ($FFF40; the padding runs
 * from $FFF2F to the end) that scale both totals and then make the same copy, so the flags the
 * following `beq` tests are as before. d0 and d1 are kept.
 */
const TOTALS = (scale: string) =>
  `48e7 c000 2039 00ff 3e04 ${scale} 23c0 00ff 3e04 2039 00ff 3e00 ${scale} 23c0 00ff 3e00 4cdf 0003 23f9 00ff 3e04 00ff 3a54 4e75`;
function rewards(id: string, scale: string): RomPatch {
  const code = bytes(TOTALS(scale));
  return {
    id,
    edits: [
      { at: 0x24e00, expect: bytes("23f9 00ff 3e04 00ff 3a54"), put: bytes("4eb9 000f ff40 4e71 4e71") },
      { at: 0xfff40, expect: Array(code.length).fill(0xff), put: code },
    ],
  };
}
/** add.l d0,d0 */
export const REWARDS_X2 = rewards("battle-rewards-x2", "d080");
/** move.l d0,d1; lsr.l #1,d1; add.l d1,d0: half of an odd amount is dropped. */
export const REWARDS_X15 = rewards("battle-rewards-x1.5", "2200 e289 d081");
/** move.l d0,d1; add.l d0,d0; add.l d1,d0 */
export const REWARDS_X3 = rewards("battle-rewards-x3", "2200 d080 d081");

const suggest = (value: string): RuleSuggest => ({ rule: "rewards", value });

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "encounters",
    label: "Random battles",
    normal: "Normal",
    changed: "Off",
    hint: "Off: no random battles in the labyrinth or caves; story battles still happen. Two thirds, Half and A third keep about that share of them.",
    patch: NO_RANDOM_BATTLES,
    more: [
      { value: "two-thirds", label: "Two thirds", patch: TWO_THIRDS_RANDOM_BATTLES, suggest: suggest("x1.5") },
      { value: "half", label: "Half", patch: HALF_RANDOM_BATTLES, suggest: suggest("on") },
      { value: "third", label: "A third", patch: THIRD_RANDOM_BATTLES, suggest: suggest("x3") },
    ],
  },
  {
    id: "rewards",
    label: "Battle rewards",
    normal: "Normal",
    changed: "x2",
    hint: "Multiplies the experience and gold from won battles, as shown. Shops, chests and story gold are unchanged.",
    patch: REWARDS_X2,
    more: [
      { value: "x1.5", label: "x1.5", patch: REWARDS_X15 },
      { value: "x3", label: "x3", patch: REWARDS_X3 },
    ],
  },
];
