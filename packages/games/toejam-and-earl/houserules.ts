// For the US revision 00.
//
// Each Tweak also balances one word of the $FF padding at the end of the ROM ($FFDE7-$FFFFF, after
// the last data) so the 16-bit word sum from $200 still matches the header word at $18E ($E88B).
// Each Tweak uses its own word, so all three can be enabled together.

import type { HouseRule } from "../../machine/src/game.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

/**
 * Keeps the ROM's 16-bit word sum from $200 unchanged by adjusting one $FFFF word in the trailing
 * padding at `spare`.
 */
export const balancedWords = balancer(2, 0xffff);

/**
 * Faster walking. The player movement routine at $EFEC loads the base horizontal and vertical
 * walking speeds into d5 and d6: `move.w #$0140,d5` (320) at $F006 and `move.w #$00F0,d6` (240) at
 * $F00A, keeping a 4:3 aspect ratio for both ToeJam and Earl. Raising them by half to $01E0 (480)
 * and $0168 (360) makes both players walk 1.5x faster and keeps the 4:3 ratio.
 */
export const WALK_FASTER = balancedWords(
  "walk-faster",
  [
    { at: 0xf006, expect: bytes("3a3c 0140"), put: bytes("3a3c 01e0") },
    { at: 0xf00a, expect: bytes("3c3c 00f0"), put: bytes("3c3c 0168") },
  ],
  0xffff0,
);

/**
 * Longer-lasting presents. When either player activates a timed present (IDs 0..7), the routine at
 * $17224 stores the default timer in the per-player word array at $FFDE52 (`a3`, indexed by
 * `player * 2`): `move.w #$03E8,(a3,d0.l)` (1000 frames) at $17302, which Flying Wings halves and
 * Rocket Skates quarters. Fast Sneakers and Starter Sneakers (ID 7) override it with
 * `move.w #$02EE,(a3,d0.l)` (750 frames) at $173CC. Doubling both constants to $07D0 (2000) and
 * $05DC (1500) makes every timed present last twice as long for both players.
 */
export const LONGER_PRESENTS = balancedWords(
  "longer-presents",
  [
    { at: 0x17302, expect: bytes("37bc 03e8 0800"), put: bytes("37bc 07d0 0800") },
    { at: 0x173cc, expect: bytes("37bc 02ee 0800"), put: bytes("37bc 05dc 0800") },
  ],
  0xffff2,
);

/**
 * More starting lives. New-game setup at $BB7A initializes active players' life counts at $FFA248
 * (`a0`, Player 1) and $FFA249 (`1(a0)`, Player 2) to 3: `move.b #3,(a0)` at $BB92 and
 * `move.b #3,1(a0)` at $BBB4. Raising both to 5 gives each active player five starting lives
 * (below the game's cap of 8 at $16570) in both one-player and two-player play.
 */
export const FIVE_LIVES = balancedWords(
  "five-lives",
  [
    { at: 0xbb92, expect: bytes("10bc 0003"), put: bytes("10bc 0005") },
    { at: 0xbbb4, expect: bytes("117c 0003 0001"), put: bytes("117c 0005 0001") },
  ],
  0xffff4,
);

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "walk",
    label: "Walking",
    normal: "Normal",
    changed: "Faster",
    hint: "Both players walk faster on foot.",
    patch: WALK_FASTER,
  },
  {
    id: "present-duration",
    label: "Present duration",
    normal: "Normal",
    changed: "Twice as long",
    hint: "Timed presents (sneakers, wings, skates, tubes and packs) last twice as long for both players.",
    patch: LONGER_PRESENTS,
  },
  {
    id: "lives",
    label: "Starting lives",
    normal: "3",
    changed: "5",
    hint: "Each active player starts a new game with five lives instead of three.",
    patch: FIVE_LIVES,
  },
];
