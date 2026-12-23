// One patch for each build (builds.ts); the addresses below are the US/Europe build's.
// Keep the file's own checksum ($9D79 from $200 through $BFFFF; the Japanese file's is $0278,
// through $9FFFF). Each independent setting uses its own word in the $FF padding after $A4C76
// ($9F777 in the Japanese file).
// Each edit checks its expected bytes before the player can apply the patch.
//
// Sources: the public Game Genie code AMTA-AA7E for this game decodes to "put $6002 at $E0A4", a
// short branch over the instruction there; the public decompilation matthewkris/wbmw-decomp
// (port/player.c, "pick_gold", and port/status.c) names the routines. Both read here instruction by
// instruction from the ROM.

import type { HouseRule } from "../../machine/src/game.ts";
import { patchFits } from "../../machine/src/patch.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";
import { BUILDS, WESTERN } from "./builds.ts";
import type { Build } from "./builds.ts";

const balanced = balancer(2, 0xffff);

/**
 * A hit on Shion ($E09C): `move.w $DC02(a4),d0` (the hit's damage), `jsr $4964` (less the armour's
 * share), then at $E0A4 `sub.w d0,$DA00(a4)` takes it from his health, and `cmpi.w #$40,$DA00(a4)`
 * tests what is left. The subtraction becomes `tst.w $DA00(a4)`, one whole instruction of the same
 * length (the Game Genie code jumps over it instead), so the health stays and the test after it
 * sees the same health as before the hit. The knock-back and the blinking still happen.
 */
const heartsNeverLost = (b: Build) =>
  balanced("hearts-never-lost", [{ at: b.hit, expect: bytes("916c da00"), put: bytes("4a6c da00") }], b.padding + 2);
export const HEARTS_NEVER_LOST = heartsNeverLost(WESTERN);

/**
 * Gold picked up ($F1EC): a random number masked by the first word of a pair and added to the
 * second, the pair picked by the coin's kind from the twelve pairs at $F226 (mask, least): 1 or 2
 * gold for the smallest coin up to 1,500-2,011 for the largest. Every mask is a run of low bits,
 * so with mask and least both times `factor` (2 or 4, a power of two) the mask keeps the same
 * number of random bits, moved up: each amount is exactly `factor` times one the game would give,
 * with the same odds. Gold from chests and from people (an amount in the message) is not changed.
 * The game still keeps the total under 999,999. The largest at x4, 8,044, still fits the signed
 * word the routine adds.
 */
export const GOLD_TABLE = WESTERN.gold;
export const GOLD_PAIRS: readonly (readonly [mask: number, least: number])[] = [
  [1, 1],
  [3, 3],
  [3, 6],
  [7, 10],
  [7, 20],
  [15, 30],
  [31, 50],
  [63, 90],
  [63, 150],
  [255, 400],
  [511, 800],
  [511, 1500],
];
const words = (ws: number[]): number[] => ws.flatMap((w) => [w >> 8, w & 0xff]);

export function moreGold(factor: number, b = WESTERN): RomPatch {
  const before = GOLD_PAIRS.flat();
  const after = GOLD_PAIRS.flatMap(([mask, least]) => [mask * factor, least * factor]);
  return balanced(
    factor === 2 ? "more-gold" : `more-gold-x${factor}`,
    [{ at: b.gold, expect: words(before), put: words(after) }],
    b.padding + 4,
  );
}

// At $86E2 the game indexes six-byte rows by the boots worn. $8712 takes byte 4
// as the horizontal speed limit in sixteenths of a pixel per frame. Raise that
// limit by a quarter, up to the best boots' normal speed, for every boots row
// after the best ($8726 to $874A, the last being the Pygmy Boots). Keep
// acceleration, jumps and the special movement rows from $8750 untouched.
const quickBoots = (b: Build) =>
  balanced(
    "quick-boots",
    [0x1c, 0x18, 0x18, 0x14, 0x14, 0x10, 0x1c].map((speed, i) => ({
      at: b.boots + i * 6 + 4,
      expect: [speed],
      put: [Math.min(0x20, (speed * 5) / 4)],
    })),
    b.padding + 6,
  );
export const QUICK_BOOTS = quickBoots(WESTERN);

// The text printer copies the per-letter delay to the live counter. Zero
// follows its own fast path back to the next glyph ($154E). Leave the script's
// explicit waits ($19C0), page advance ($14A6) and choices ($1404) alone.
const quickText = (b: Build) => {
  const from = 0x8ca2 + b.moved;
  const to = from + 1;
  return balanced(
    "quick-text",
    [{ at: b.letterDelay, expect: [0x11, 0xf8, ...words([from, to])], put: [0x11, 0xfc, 0, 0, ...words([to])] }],
    b.padding,
  );
};
export const QUICK_TEXT = quickText(WESTERN);

/** The patch of whichever build the ROM is. */
const fitting = (patch: (b: Build) => RomPatch) => {
  const patches = BUILDS.map(patch);
  return (rom: Uint8Array) => patches.find((p) => patchFits(rom, p)) ?? null;
};

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "hearts",
    label: "Hearts",
    normal: "Normal",
    changed: "No damage",
    hint: "A hit still knocks Shion back but takes no hearts.",
    patch: HEARTS_NEVER_LOST,
    patchFor: fitting(heartsNeverLost),
  },
  {
    id: "gold",
    label: "Gold from coins",
    normal: "Normal",
    changed: "Doubled",
    hint: "Coins left by monsters are worth twice as much; chests and rewards are unchanged.",
    patch: moreGold(2),
    patchFor: fitting((b) => moreGold(2, b)),
    more: [{ value: "x4", label: "Four times", patch: moreGold(4), patchFor: fitting((b) => moreGold(4, b)) }],
  },
  {
    id: "boots",
    label: "Walking speed",
    normal: "Normal",
    changed: "Fast",
    hint: "Walk up to a quarter faster from the next room, up to the best boots' speed. Jumps travel farther too.",
    patch: QUICK_BOOTS,
    patchFor: fitting(quickBoots),
  },
  {
    id: "messages",
    label: "Text speed",
    normal: "Normal",
    changed: "Instant",
    hint: "Show each page at once. Press a button to continue and choose replies as usual.",
    patch: QUICK_TEXT,
    patchFor: fitting(quickText),
  },
];
