// Tweaks for this game: optional changes to its rules, each off by default. Each is a patch to the
// machine's copy of the ROM (packages/machine/src/patch.ts): the places, the bytes this ROM holds
// there, and the bytes put there instead. A copy whose bytes fit none of the places listed here is
// left as it is.

import type { HouseRule } from "../../machine/src/game.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { bytes, firstFitting, moveEdits, relocate, ff } from "../shared/relocate.ts";

/**
 * Random battles off. On a step, while bit 1 of `$FFD004` is set, the routine at `$2F1A`
 * decrements the timer at `$FFC03F`. When it goes below zero the routine rolls a new timer and
 * jumps to `$CCF4`, which sets bit 1 of `$FFD005` and a battle starts. The branches that mean
 * "not this step" go to `$2F52`. The patch makes the jump a branch to `$2F52`, so the count and
 * the roll still run and the game matches the original until the first step that would have
 * started a battle. Other paths that start a battle are not part of the patch.
 *
 * Startup sums every ROM word from `$200` to the end address in the header and compares the low
 * 16 bits with the header word at `$18E` (`$3A33` on this ROM). The jump is inside that sum.
 * The low word of the address, which the new branch skips, is changed by the same amount the
 * branch differs, so the sum and the header stay as they were.
 */
export const NO_RANDOM_BATTLES: RomPatch = {
  id: "no-random-battles",
  edits: [
    {
      at: 0x2f3e,
      // jmp $CCF4  ->  bra.w $2F52, and the skipped word that keeps the ROM word-sum unchanged.
      expect: bytes("4ef9 0000 ccf4"),
      put: bytes("6000 0012 bbdb"),
    },
  ],
};

/**
 * Faster walking. A step on foot is 8 frames of 1 pixel. The counter is the byte at
 * offset `$C` of the control record (`addq.b #1` at `$3036`, masked with 7 at `$303A`). The four
 * direction routines (`$3092`, `$30C0`, `$30EC`, `$3118`) add the speed word `$FFD242`. The drawn
 * object adds a fixed ±1 from the table at `$4E4A` (`$4C6A`) and does not read the speed word.
 * Replacing the speed word alone would move the control record by 2 and the drawn object by 1.
 * A call cannot be planted in the 4 bytes that load the speed word: the direction
 * routine's own `rts` would pop it.
 *
 * The patch jumps from the start of each direction routine into the free bytes at `$68C00`.
 * While `a5` is the control record and bits 2, 3 and 4 of `$FFC001` are clear, the step is 2
 * pixels and the mask is 3, so four frames still land on the 8-pixel grid. The same test doubles
 * the drawn object's table step. Otherwise the speed word and the mask of 7 are left as they
 * are, so scripted movement and the other locomotion mode are unchanged. A 2-pixel step is split
 * at the scroll line (`$EF` up, `$110` down, `$FF` left, `$140` right) so the picture settles on
 * the same pixel a 1-pixel step does. The new code is inside the startup word sum. The word at
 * `$68E32` is set so the sum stays `$3A33`. The header is not edited.
 */
export const FAST_WALKING: RomPatch = {
  id: "walking-fast",
  edits: [
    { at: 0x303a, expect: bytes("02 2d 00 07 00 0c"), put: bytes("4e b9 00 06 8c 00") },
    { at: 0x3092, expect: bytes("30 38 d2 42 32 2d 00 1c"), put: bytes("4e f9 00 06 8c 54 4e 71") },
    { at: 0x30c0, expect: bytes("30 38 d2 42 32 2d 00 1c"), put: bytes("4e f9 00 06 8c c0 4e 71") },
    { at: 0x30ec, expect: bytes("32 38 d2 42 30 2d 00 1a"), put: bytes("4e f9 00 06 8d 28 4e 71") },
    { at: 0x3118, expect: bytes("32 38 d2 42 30 2d 00 1a"), put: bytes("4e f9 00 06 8d 90 4e 71") },
    { at: 0x4c6a, expect: bytes("41 fa 01 de d6 43"), put: bytes("4e b9 00 06 8d fc") },
    { at: 0x4c70, expect: bytes("12 30 30 00"), put: bytes("60 00 00 12") },
    {
      at: 0x68c00,
      expect: ff(562),
      put: bytes(`
        ba fc c0 00 66 12 10 2d 00 01 02 00 00 1c 66 08
        02 2d 00 03 00 0c 4e 75 02 2d 00 07 00 0c 4e 75
        ba fc c0 00 66 0e 10 2d 00 01 02 00 00 1c 66 04
        70 02 4e 75 30 38 d2 42 4e 75 ba fc c0 00 66 0e
        10 2d 00 01 02 00 00 1c 66 04 72 02 4e 75 32 38
        d2 42 4e 75 61 00 ff ca 32 2d 00 1c ba fc c0 00
        66 3c 14 2d 00 01 02 02 00 1c 66 32 0c 41 00 f0
        65 3c 34 01 04 42 00 ef b4 40 64 18 91 6d 00 0a
        95 6d 00 1c 90 42 44 40 11 c0 d2 21 4e b9 00 00
        74 0a 4e 75 91 6d 00 1c 91 6d 00 0a 4e 75 0c 41
        00 f0 65 0a 91 6d 00 1c 91 6d 00 0a 4e 75 91 6d
        00 0a 44 40 11 c0 d2 21 4e b9 00 00 74 0a 4e 75
        61 00 ff 5e 32 2d 00 1c ba fc c0 00 66 3a 14 2d
        00 01 02 02 00 1c 66 30 0c 41 01 10 64 3a 34 3c
        01 10 94 41 b4 40 64 16 d1 6d 00 0a d5 6d 00 1c
        90 42 11 c0 d2 21 4e b9 00 00 74 0a 4e 75 d1 6d
        00 1c d1 6d 00 0a 4e 75 0c 41 01 10 64 0a d1 6d
        00 1c d1 6d 00 0a 4e 75 11 c0 d2 21 d1 6d 00 0a
        4e b9 00 00 74 0a 4e 75 61 00 ff 10 30 2d 00 1a
        ba fc c0 00 66 3a 14 2d 00 01 02 02 00 1c 66 30
        0c 40 01 00 65 3a 34 00 04 42 00 ff b4 41 64 16
        93 6d 00 08 95 6d 00 1a 92 42 11 c1 d2 20 4e b9
        00 00 74 0a 4e 75 93 6d 00 1a 93 6d 00 08 4e 75
        0c 40 01 00 65 0a 93 6d 00 1a 93 6d 00 08 4e 75
        11 c1 d2 20 93 6d 00 08 4e b9 00 00 74 0a 4e 75
        61 00 fe a8 30 2d 00 1a ba fc c0 00 66 3c 14 2d
        00 01 02 02 00 1c 66 32 0c 40 01 40 64 3c 34 3c
        01 40 94 40 b4 41 64 18 d3 6d 00 08 d5 6d 00 1a
        92 42 44 41 11 c1 d2 20 4e b9 00 00 74 0a 4e 75
        d3 6d 00 1a d3 6d 00 08 4e 75 0c 40 01 40 64 0a
        d3 6d 00 1a d3 6d 00 08 4e 75 d3 6d 00 08 44 41
        11 c1 d2 20 4e b9 00 00 74 0a 4e 75 41 f9 00 00
        4e 4a d6 43 12 30 30 00 48 81 10 38 c0 01 02 00
        00 1c 66 02 d2 41 d3 6d 00 08 12 30 30 01 48 81
        10 38 c0 01 02 00 00 1c 66 02 d2 41 d3 6d 00 0a
        4e 75
      `),
    },
    { at: 0x68e32, expect: bytes("ff ff"), put: bytes("60 e9") },
  ],
};

/**
 * About half the random battles. When the timer at `$FFC03F` expires, the routine at `$2F1A`
 * rolls `(random & $3F) + $10` and jumps to `$CCF4`, which sets the battle-start bit for one
 * frame. The mask becomes `$7F` and the add becomes `$20`, so the new timer averages twice the
 * old one. The jump the Off rule changes (`$2F3E`) is not part of this patch. The two changed
 * words are inside the startup sum; an unread word just after the walking rule's bytes is lowered
 * by the same amount, so the sum stays `$3A33`. The header is not edited.
 */
const HALF_HOME = 0x68e34;
export const HALF_RANDOM_BATTLES: RomPatch = relocate(
  {
    id: "half-random-battles",
    edits: [
      { at: 0x2f2e, expect: bytes("003f"), put: bytes("007f") },
      { at: 0x2f32, expect: bytes("0010"), put: bytes("0020") },
      { at: HALF_HOME, expect: bytes("ffff"), put: bytes("0000") },
    ],
  },
  { from: HALF_HOME, length: 2, to: HALF_HOME, balance: HALF_HOME },
);

/** The same change with its balancing word one word later, for a copy that fills `$68E34`. */
export function halfPatchFor(rom: Uint8Array): RomPatch | null {
  return firstFitting(rom, [
    HALF_RANDOM_BATTLES,
    relocate(HALF_RANDOM_BATTLES, { from: HALF_HOME, length: 2, to: 0x68e36, balance: HALF_HOME }),
    HALF_JP,
  ]);
}

/**
 * Japanese build. The same instructions sit 22 bytes later through the encounter and step
 * routines (`$2F54` for the battle jump, `$2F44` and `$2F48` for the half immediates, the five
 * step hooks from `$3050`). The jump's target is `$CD5E`; the branch that replaces it still
 * skips to the same local label, and its spare word keeps the startup sum. The drawn-object
 * hook is at `$4C2C` (its short branch differs, and the step table it names is at `$4E16`).
 * The cave stays at `$68C00`, which this build also leaves free. Its calls to `$740A` go to
 * `$73E0`, and the absolute lea of the step table goes to `$4E16`. The region check in the
 * disassembly moves name buffers only (brecert/ps3disasm ps3.constants.asm).
 */
const JP_STEP: Record<number, number> = {
  0x303a: 0x3050,
  0x3092: 0x30a8,
  0x30c0: 0x30d6,
  0x30ec: 0x3102,
  0x3118: 0x312e,
  0x4c6a: 0x4c2c,
  0x4c70: 0x4c32,
};
const CALL_740A = [0x4e, 0xb9, 0x00, 0x00, 0x74, 0x0a];

function japanWalking(): RomPatch {
  const moved = moveEdits(FAST_WALKING, (at) => JP_STEP[at] ?? at);
  for (const e of moved.edits) {
    if (e.at === 0x4c2c) e.expect = bytes("41 fa 01 e8 d6 43");
    // The step table the cave reads with an absolute lea. On this build the same ten bytes
    // sit at $4E16 (the short branch at the hook already shows the move: pc + $1E8).
    for (let i = 0; i + 3 < e.put.length; i += 2) {
      if (e.put[i] === 0x00 && e.put[i + 1] === 0x00 && e.put[i + 2] === 0x4e && e.put[i + 3] === 0x4a) {
        e.put[i + 2] = 0x4e;
        e.put[i + 3] = 0x16;
      }
    }
    for (let i = 0; i + CALL_740A.length <= e.put.length; i += 2) {
      if (CALL_740A.every((b, k) => e.put[i + k] === b)) {
        e.put[i + 4] = 0x73;
        e.put[i + 5] = 0xe0;
      }
    }
  }
  return relocate(moved, { from: 0x68c00, length: 0x234, to: 0x68c00, balance: 0x68e32 });
}

/** Walking and the original encounter options on the Japanese build. */
export const WALK_JP = japanWalking();
export const ENC_JP: RomPatch = {
  id: "no-random-battles",
  edits: [{ at: 0x2f54, expect: bytes("4e f9 00 00 cd 5e"), put: bytes("60 00 00 12 bc 45") }],
};
export const HALF_JP = relocate(
  {
    id: "half-random-battles",
    edits: [
      { at: 0x2f44, expect: bytes("00 3f"), put: bytes("00 7f") },
      { at: 0x2f48, expect: bytes("00 10"), put: bytes("00 20") },
      { at: HALF_HOME, expect: bytes("ff ff"), put: bytes("00 00") },
    ],
  },
  { from: HALF_HOME, length: 2, to: HALF_HOME, balance: HALF_HOME },
);

export function encounterPatchFor(rom: Uint8Array): RomPatch | null {
  return firstFitting(rom, [NO_RANDOM_BATTLES, ENC_JP]);
}

export function walkingPatchFor(rom: Uint8Array): RomPatch | null {
  return firstFitting(rom, [FAST_WALKING, WALK_JP]);
}

/**
 * Two thirds and a third of the random battles, by the same roll Half changes. When the timer
 * expires, `$2F2C` keeps the low 6 bits and adds `$10` (16 to 79 steps). The call does that,
 * then multiplies the wait by 3/2 (rounded down) or 3 before the game stores the
 * byte. The new code starts at `$68E36`, after Half's balancing word, so Half and a reward can
 * be on together. A word at the end keeps the startup sum.
 */
const RATE_HOME = 0x68e36;
const TWO_THIRDS_CODE = bytes("0240 003f 0640 0010 c1fc 0003 80fc 0002 4e75");
const THIRD_CODE = bytes("0240 003f 0640 0010 c1fc 0003 4e75");

function encounterRate(id: string, code: number[]): RomPatch {
  const put = [...code, 0x00, 0x00];
  return relocate(
    {
      id,
      edits: [
        { at: 0x2f2c, expect: bytes("0200 003f 0600 0010"), put: bytes("4eb9 0006 8e36 4e71") },
        { at: RATE_HOME, expect: ff(put.length), put },
      ],
    },
    { from: RATE_HOME, length: put.length, to: RATE_HOME, balance: RATE_HOME + put.length - 2 },
  );
}

export const TWO_THIRDS_RANDOM_BATTLES = encounterRate("two-thirds-random-battles", TWO_THIRDS_CODE);
export const THIRD_RANDOM_BATTLES = encounterRate("third-random-battles", THIRD_CODE);

/**
 * Where a battle adds its money and experience (the routine at `$ED74` on the US ROM). Money is
 * the long at `a6+$84` (`$FFD304`): `$ED7C` loads it and adds it to `$40(a0)` (`$FFC040`).
 * Experience is the long at `a6+$80` (`$FFD300`): `$EDA2` loads it and divides it by the number
 * of members who receive it. The calls scale that long first, then do the add or the divide the
 * replaced instructions did, so the money stored and each member's share are the scaled numbers.
 * 1.5 keeps the whole part of half. The new code is in the free bytes after the encounter-rate
 * code. A word at the end keeps the startup sum. x1.5, x2 and x3 each have their own home, so
 * one of them can be on with an encounter rate.
 */
const X2_HOME = 0x68e60;
const X15_HOME = 0x68e80;
const X3_HOME = 0x68ea0;
const MONEY_X2 = bytes("222e 0084 d281 d2a8 0040 4e75");
const EXP_X2 = bytes("222e 0080 d281 82c0 4e75");
const MONEY_X15 = bytes("222e 0084 2f01 e281 d29f d2a8 0040 4e75");
const EXP_X15 = bytes("222e 0080 2f01 e281 d29f 82c0 4e75");
const MONEY_X3 = bytes("222e 0084 2f01 d281 d29f d2a8 0040 4e75");
const EXP_X3 = bytes("222e 0080 2f01 d281 d29f 82c0 4e75");

function rewardPatch(id: string, money: number[], exp: number[], home: number): RomPatch {
  const put = [...money, ...exp, 0x00, 0x00];
  const call = (at: number) => [0x4e, 0xb9, (at >>> 24) & 0xff, (at >>> 16) & 0xff, (at >>> 8) & 0xff, at & 0xff];
  return relocate(
    {
      id,
      edits: [
        { at: 0xed7c, expect: bytes("222e 0084 d2a8 0040"), put: [...call(home), 0x4e, 0x71] },
        { at: 0xeda2, expect: bytes("222e 0080 82c0"), put: call(home + money.length) },
        { at: home, expect: ff(put.length), put },
      ],
    },
    { from: home, length: put.length, to: home, balance: home + put.length - 2 },
  );
}

/** x2. The "on" value, so a saved "on" still means twice. */
export const REWARDS_X2 = rewardPatch("battle-rewards-x2", MONEY_X2, EXP_X2, X2_HOME);
/** x1.5. Half of an odd amount is dropped. */
export const REWARDS_X15 = rewardPatch("battle-rewards-x1.5", MONEY_X15, EXP_X15, X15_HOME);
export const REWARDS_X3 = rewardPatch("battle-rewards-x3", MONEY_X3, EXP_X3, X3_HOME);

// Japan uses the same timer roll, money add and experience divide at different addresses.
// The calls and free space stay put, so moving the hooks leaves their word sums unchanged.
const JP_BATTLE: Record<number, number> = { 0x2f2c: 0x2f42, 0xed7c: 0xecde, 0xeda2: 0xed04 };

function battlePatchFor(patch: RomPatch) {
  const japan = moveEdits(patch, (at) => JP_BATTLE[at] ?? at);
  return (rom: Uint8Array) => firstFitting(rom, [patch, japan]);
}

export const houseRules: HouseRule[] = [
  {
    id: "walking",
    label: "Walking speed",
    normal: "Normal",
    changed: "Fast",
    hint: "Fast: the party walks twice as fast. Scenes, text and battles keep their speed.",
    patch: FAST_WALKING,
    patchFor: walkingPatchFor,
  },
  {
    id: "encounters",
    label: "Random encounters",
    normal: "Normal",
    changed: "Off",
    hint: "Off: no random battles while walking; set battles still happen. Two thirds, Half and A third keep about that share of them.",
    patch: NO_RANDOM_BATTLES,
    patchFor: encounterPatchFor,
    more: [
      {
        value: "two-thirds",
        label: "Two thirds",
        patch: TWO_THIRDS_RANDOM_BATTLES,
        patchFor: battlePatchFor(TWO_THIRDS_RANDOM_BATTLES),
        suggest: { rule: "rewards", value: "x1.5" },
      },
      { value: "half", label: "Half", patch: HALF_RANDOM_BATTLES, patchFor: halfPatchFor, suggest: { rule: "rewards", value: "on" } },
      {
        value: "third",
        label: "A third",
        patch: THIRD_RANDOM_BATTLES,
        patchFor: battlePatchFor(THIRD_RANDOM_BATTLES),
        suggest: { rule: "rewards", value: "x3" },
      },
    ],
  },
  {
    id: "rewards",
    label: "Battle rewards",
    normal: "Normal",
    changed: "x2",
    hint: "Multiplies the experience and meseta from battles. Bosses are unchanged.",
    patch: REWARDS_X2,
    patchFor: battlePatchFor(REWARDS_X2),
    more: [
      { value: "x1.5", label: "x1.5", patch: REWARDS_X15, patchFor: battlePatchFor(REWARDS_X15) },
      { value: "x3", label: "x3", patch: REWARDS_X3, patchFor: battlePatchFor(REWARDS_X3) },
    ],
  },
];
