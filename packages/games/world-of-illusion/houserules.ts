// All three releases (US, Europe, Japan) check their ROM checksum at start ($04E0 in US; $04DC in
// Europe and Japan): a 16-bit word sum from $0200 to $FFFFF, compared with $018E. Each Tweak
// therefore also sets one word in the trailing $FF padding ($FFAFA-$FFFFF in all three builds) to
// keep the sum unchanged. Each Tweak uses its own spare word, so all can be on together.

import type { HouseRule } from "../../machine/src/game.ts";
import { patchFits, type RomPatch } from "../../machine/src/patch.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

export const balancedWords = balancer(2, 0xffff);

function pick(us: RomPatch, eu: RomPatch, jp: RomPatch): (rom: Uint8Array) => RomPatch | null {
  return (rom) => (patchFits(rom, us) ? us : patchFits(rom, eu) ? eu : patchFits(rom, jp) ? jp : null);
}

/**
 * Starting lives (the word at $FFFD52): initialized to 3 in one-player (`moveq #3,d0`) and 6 in
 * two-player (`moveq #6,d0`) at $1F36/$1F40 (US), $1F32/$1F3C (Europe), $1F3A/$1F44 (Japan).
 * Both become 9.
 */
function nineLives(base: number): RomPatch {
  return balancedWords(
    "nine-lives",
    [
      { at: base, expect: bytes("7003"), put: bytes("7009") },
      { at: base + 10, expect: bytes("7006"), put: bytes("7009") },
    ],
    0xffff0,
  );
}
export const NINE_LIVES_US = nineLives(0x1f36);
export const NINE_LIVES_EU = nineLives(0x1f32);
export const NINE_LIVES_JP = nineLives(0x1f3a);

/**
 * Starting health (the bytes at $FFA038 and $FFA0B8): initialized to 5 cards (out of 8) on a new
 * game, password resume, and every respawn. All six sites become 8.
 */
function fullHealth(startAt: number, resumeAt: number, resp1: number, resp2: number, alt1: number, alt2: number): RomPatch {
  return balancedWords(
    "full-health",
    [
      { at: startAt, expect: bytes("7005"), put: bytes("7008") },
      { at: resumeAt, expect: bytes("31fc 0005 a0 38 31fc 0005 a0b8"), put: bytes("31fc 0008 a0 38 31fc 0008 a0b8") },
      { at: resp1, expect: bytes("11fc 0005 a0 38"), put: bytes("11fc 0008 a0 38") },
      { at: resp2, expect: bytes("11fc 0005 a0 38 11fc 0005 a0b8"), put: bytes("11fc 0008 a0 38 11fc 0008 a0b8") },
      { at: alt1, expect: bytes("117c 0005 0038"), put: bytes("117c 0008 0038") },
      { at: alt2, expect: bytes("117c 0005 0038"), put: bytes("117c 0008 0038") },
    ],
    0xffff2,
  );
}
export const FULL_HEALTH_US = fullHealth(0x1f46, 0x220e, 0xf148, 0xf1ae, 0xecda, 0xf1f4);
export const FULL_HEALTH_EU = fullHealth(0x1f42, 0x220a, 0xf144, 0xf1aa, 0xecd6, 0xf1f0);
export const FULL_HEALTH_JP = fullHealth(0x1f4a, 0x2212, 0xeede, 0xef44, 0xea70, 0xef8a);

/**
 * Candy restores full health: small candy normally adds 1 card (`addq.b #1,$38(a1)` at $7742 US,
 * $773E Europe, $74C8 Japan) before clamping at 8 (`cmpi.b #8,$38(a1)`). Changing it to
 * `addq.b #8,$38(a1)` refills the health meter to 8 cards.
 */
function fullCandy(at: number): RomPatch {
  return balancedWords("full-candy", [{ at, expect: bytes("5229 0038"), put: bytes("5029 0038") }], 0xffff4);
}
export const FULL_CANDY_US = fullCandy(0x7742);
export const FULL_CANDY_EU = fullCandy(0x773e);
export const FULL_CANDY_JP = fullCandy(0x74c8);

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "lives",
    label: "Starting lives",
    normal: "3",
    changed: "9",
    hint: "Start a game with nine lives instead of three (and nine instead of six in two-player).",
    patch: NINE_LIVES_US,
    patchFor: pick(NINE_LIVES_US, NINE_LIVES_EU, NINE_LIVES_JP),
  },
  {
    id: "health",
    label: "Starting health",
    normal: "5 cards",
    changed: "8 cards",
    hint: "Start and respawn with all eight health cards instead of five.",
    patch: FULL_HEALTH_US,
    patchFor: pick(FULL_HEALTH_US, FULL_HEALTH_EU, FULL_HEALTH_JP),
  },
  {
    id: "full-candy",
    label: "Candy heals",
    normal: "1 card",
    changed: "Full",
    hint: "Small candy restores all eight health cards instead of one.",
    patch: FULL_CANDY_US,
    patchFor: pick(FULL_CANDY_US, FULL_CANDY_EU, FULL_CANDY_JP),
  },
];
