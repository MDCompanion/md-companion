// The places and bytes are the US revision 02's.

import type { HouseRule } from "../../machine/src/game.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { bytes, ff, firstFitting, relocate } from "../shared/relocate.ts";

/**
 * Random battles off. After a step on a map (the step flag at $FFCB0A is set when a step
 * starts, at $38FC), the routine at $116BE counts the step in the word at $FFCB0C, calls $6B98,
 * and compares that result's low word with the counter divided by 8 (cmp.w d1, d0 at $117DC).
 * Below the counter, it clears the counter and sets the mode byte at $FFF600 to $14, which starts
 * a battle; otherwise bcc.s at $117DE skips those writes. The patch makes that branch
 * unconditional (bra.s), so the count and the call still run and the game matches the original
 * until the first step that would have started a battle.
 *
 * Startup sums every ROM word from $200 to the end address in the header and compares the low 16
 * bits with the header word at $18E. The branch is inside that sum. The immediate of the counter
 * clear that the branch skips (it does not run while this rule is on) is raised by the same
 * amount, so the sum and the header stay as they were. Other instructions that set mode $14
 * ($8218, $DD1C, $DD9A, $E11A, $E1C4) are not part of the patch.
 */
export const NO_RANDOM_BATTLES: RomPatch = {
  id: "no-random-battles",
  edits: [
    {
      at: 0x117de,
      // bcc.s skip / move.w #0, (counter)  ->  bra.s skip / move.w #$400, (counter)
      // The second word is skipped while the rule is on; it keeps the ROM word-sum unchanged.
      expect: bytes("6426 31fc 0000 cb0c"),
      put: bytes("6026 31fc 0400 cb0c"),
    },
  ],
};

/**
 * Faster walking. A step on foot is 16 frames of 1 pixel (`$38FC` stores `$F` in the step
 * timer; `$14`/`$18` on the object are the per-frame deltas). The patch replaces that store with
 * a call into the ROM's trailing `$FF` bytes. While `$FFF750` is 0 (the player has control) the
 * call doubles those deltas and stores `$7`, so the same 16 pixels take 8 frames and still end on
 * the grid. While `$FFF750` is set, a script is moving the party and the call stores `$F` as
 * before. The camera writes just after the step start (`$397A`, `$3990`, `$39AE`, `$39C4`) copy
 * the same deltas instead of a fixed 1, so the view keeps up. A follower is placed on the trail
 * recorded 16 frames earlier (`$3B30`); the call there halves that delay while the player has
 * control, so the follower stays one step behind at the higher speed.
 *
 * The trailing bytes are inside the startup word sum. One of them, `$BF6D7`, is also
 * copied into work RAM, so the new code starts at the next even address and that byte stays `$FF`.
 * A spare word after the new code is set so the word sum is unchanged.
 */
export const FAST_WALKING: RomPatch = {
  id: "walking-fast",
  edits: [
    {
      at: 0x38fc,
      // move.w #$F, $28(a0) -> jsr speed
      expect: bytes("317c 000f 0028"),
      put: bytes("4eb9 000b f6d8"),
    },
    {
      at: 0x397a,
      // move.w #-1, (scroll Y) -> move.w $18(a0), (scroll Y)
      expect: bytes("31fc ffff f724"),
      put: bytes("31e8 0018 f724"),
    },
    {
      at: 0x3990,
      // move.w #1, (scroll Y) -> move.w $18(a0), (scroll Y)
      expect: bytes("31fc 0001 f724"),
      put: bytes("31e8 0018 f724"),
    },
    {
      at: 0x39ae,
      // move.w #-1, (scroll X) -> move.w $14(a0), (scroll X)
      expect: bytes("31fc ffff f726"),
      put: bytes("31e8 0014 f726"),
    },
    {
      at: 0x39c4,
      // move.w #1, (scroll X) -> move.w $14(a0), (scroll X)
      expect: bytes("31fc 0001 f726"),
      put: bytes("31e8 0014 f726"),
    },
    {
      at: 0x3b30,
      // sub.l a0, d1; lea (trail), a2 -> jsr followers
      expect: bytes("9288 45f8 dd00"),
      put: bytes("4eb9 000b f6fa"),
    },
    {
      at: 0xbf6d8,
      // tst.w (script). bne normal. double $14 and $18. moveq #7 / moveq #$F. store timer. rts.
      expect: bytes("ffff ffff ffff ffff ffff ffff ffff ffff ffff ffff ffff ffff ffff ffff ffff ffff ffff"),
      put: bytes("4a78 f750 6614 3028 0014 d168 0014 3028 0018 d168 0018 7007 6002 700f 3140 0028 4e75"),
    },
    {
      at: 0xbf6fa,
      // sub.l a0, d1. tst.w (script). bne keep. asr.l #1, d1. keep: lea (trail), a2. rts.
      expect: bytes("ffff ffff ffff ffff ffff ffff ffff ffff"),
      put: bytes("9288 4a78 f750 6602 e281 45f8 dd00 4e75"),
    },
    {
      at: 0xbf70a,
      // unread word; chosen so the startup word sum does not change
      expect: bytes("ffff"),
      put: bytes("622e"),
    },
  ],
};

/**
 * Other homes for the walking rule's new code. The Brazilian build keeps its own code and
 * data from `$BF700` to `$BFBFF`, so the second routine and the balancing word do not fit there;
 * the hooks are the same. The ROM's last `$FF` run (`$BFC00` to `$BFFFF`, inside the header's end
 * address) takes all 52 bytes at `$BFF80`: the two calls point there and the balancing word is
 * worked out again, so the startup word sum still matches. Nothing in that build reads those
 * bytes (no reference to them in the ROM; none read while booting and walking).
 */
export const FAST_WALKING_ELSEWHERE: RomPatch[] = [relocate(FAST_WALKING, { from: 0xbf6d8, length: 0x34, to: 0xbff80, balance: 0xbf70a })];

/** The walking patch that fits this ROM as it came: the present home first, then the others; null if none. */
export function walkingPatchFor(rom: Uint8Array): RomPatch | null {
  return firstFitting(rom, [FAST_WALKING, ...FAST_WALKING_ELSEWHERE]);
}

/**
 * About half the random battles. The comparison at `$117DC` is a random byte against the step
 * counter divided by 8 (`lsr.w #3, d1` at `$117DA`). Dividing by 16 instead (`lsr.w #4`) halves
 * that threshold. The five other instructions that set mode `$14` are not part of the patch, so a
 * battle set up by another path still starts. The changed word is inside the startup sum; an
 * unread word in the trailing `$FF` bytes is lowered by the same amount. It sits after the
 * walking rule's bytes and after the reward code, so the three can be on together.
 */
const HALF_HOME = 0xbf72c;
export const HALF_RANDOM_BATTLES: RomPatch = relocate(
  {
    id: "half-random-battles",
    edits: [
      { at: 0x117da, expect: bytes("e649"), put: bytes("e849") },
      { at: HALF_HOME, expect: bytes("ffff"), put: bytes("0000") },
    ],
  },
  { from: HALF_HOME, length: 2, to: HALF_HOME, balance: HALF_HOME },
);

/** The same change with its balancing word in the last `$FF` run, for a copy that fills `$BF72C`. */
export function halfPatchFor(rom: Uint8Array): RomPatch | null {
  return firstFitting(rom, [
    HALF_RANDOM_BATTLES,
    relocate(HALF_RANDOM_BATTLES, { from: HALF_HOME, length: 2, to: 0xbffd4, balance: HALF_HOME }),
  ]);
}

/**
 * Two thirds and a third of the random battles, by the same comparison Half changes. The check
 * at `$117DA` divides the step counter by 8 and starts a battle when the random byte is below
 * that. The call does that divide, then keeps two thirds or one third of it (the whole part),
 * and takes the same branch the game did. The new code starts at `$BF730`, after Half's
 * balancing word and after the reward code, so a rate and a reward can be on together. A word
 * at the end keeps the startup sum. A copy that fills `$BF730` uses `$BFFD6`, after the other
 * rules' alternate homes.
 */
const RATE_HOME = 0xbf730;
const RATE_ELSEWHERE = 0xbffd6;

function ratePatch(id: string, mul: number, div: number): RomPatch {
  // d2 is saved; it holds the factor, then the divisor.
  const code = [0xe6, 0x49, 0x02, 0x81, 0x00, 0x00, 0xff, 0xff, 0x2f, 0x02];
  if (mul !== 1) code.push(0x74, mul, 0xc2, 0xc2);
  code.push(
    0x74,
    div,
    0x82,
    0xc2,
    0x48,
    0x41,
    0x42,
    0x41,
    0x48,
    0x41,
    0x24,
    0x1f,
    0xb0,
    0x41,
    0x64,
    0x02,
    0x4e,
    0x75,
    0x58,
    0x8f,
    0x4e,
    0xf9,
    0x00,
    0x01,
    0x18,
    0x06,
    0x00,
    0x00,
  );
  return relocate(
    {
      id,
      edits: [
        { at: 0x117da, expect: bytes("e649 b041 6426"), put: bytes("4eb9 000b f730") },
        { at: RATE_HOME, expect: Array.from({ length: code.length }, () => 0xff), put: code },
      ],
    },
    { from: RATE_HOME, length: code.length, to: RATE_HOME, balance: RATE_HOME + code.length - 2 },
  );
}

/** About two thirds of the random battles. */
export const TWO_THIRDS_RANDOM_BATTLES = ratePatch("two-thirds-random-battles", 2, 3);
/** About a third of the random battles. */
export const THIRD_RANDOM_BATTLES = ratePatch("third-random-battles", 1, 3);

function rateFor(patch: RomPatch): (rom: Uint8Array) => RomPatch | null {
  const home = patch.edits.find((e) => e.at === RATE_HOME);
  const length = home ? home.put.length : 0;
  return (rom) =>
    firstFitting(rom, [patch, relocate(patch, { from: RATE_HOME, length, to: RATE_ELSEWHERE, balance: RATE_HOME + length - 2 })]);
}
export const twoThirdsPatchFor = rateFor(TWO_THIRDS_RANDOM_BATTLES);
export const thirdPatchFor = rateFor(THIRD_RANDOM_BATTLES);

/**
 * Where a battle's experience and money are added (measured on the US ROM). Experience at
 * `$F2CA` adds 1 to the divided total, stores that long at `$FFDE6A` (the number the window
 * shows) and then adds the same long to each living member. Money at `$F30E` loads the word at
 * `$FFCB34`, adds it to the long at `$FFC620` and stores it at `$FFDE6A` too. There is no cap on
 * the money add. The shop's add at `$D006` is a different routine and is not patched.
 *
 * The added amount is d0. The call replaces the instructions that finish d0, scales it, and does
 * the store (experience) or the add (money) the replaced instructions did. The window and the
 * party therefore both get the scaled number. 1.5 keeps the whole part of half (`asr.l #1`).
 * The new code is inside the startup sum. A word after it is set so the sum does not change.
 * The home starts at `$BF70C`, after the walking rule, and ends before the half rule's word.
 */
const REWARD_HOME = 0xbf70c;
const REWARD_LEN = 0x20;
const EXP_AT = 0xbf70c;
const MONEY_AT = 0xbf71a;
const REWARD_BALANCE = 0xbf72a;

function rewardPatch(id: string, exp: string, money: string): RomPatch {
  return relocate(
    {
      id,
      edits: [
        { at: 0xf2ca, expect: bytes("5280 21c0 de6a"), put: bytes("4eb9 000b f70c") },
        { at: 0xf30e, expect: bytes("2038 cb34 d1b8 c620"), put: bytes("4eb9 000b f71a 4e71") },
        { at: EXP_AT, expect: ff(14), put: bytes(exp) },
        { at: MONEY_AT, expect: ff(16), put: bytes(money) },
        { at: REWARD_BALANCE, expect: bytes("ffff"), put: bytes("0000") },
      ],
    },
    { from: REWARD_HOME, length: REWARD_LEN, to: REWARD_HOME, balance: REWARD_BALANCE },
  );
}

/** x2. The "on" value, so a saved "on" still means twice. */
export const REWARDS_X2 = rewardPatch("battle-rewards-x2", "5280 d080 21c0 de6a 4e75 4e71 4e71", "2038 cb34 d080 d1b8 c620 4e75 4e71 4e71");
/** x1.5. Half of an odd amount is dropped. */
export const REWARDS_X15 = rewardPatch(
  "battle-rewards-x1.5",
  "5280 2f00 e280 d09f 21c0 de6a 4e75",
  "2038 cb34 2f00 e280 d09f d1b8 c620 4e75",
);
/** x3. */
export const REWARDS_X3 = rewardPatch("battle-rewards-x3", "5280 2f00 d080 d09f 21c0 de6a 4e75", "2038 cb34 2f00 d080 d09f d1b8 c620 4e75");

/**
 * Another home for the reward code (same case as walking). The hooked instructions stay.
 * The new code moves from `$BF70C` to `$BFFB4`, which the copies that fill `$BF700` keep free.
 */
function rewardHomes(patch: RomPatch): (rom: Uint8Array) => RomPatch | null {
  const homes = [patch, relocate(patch, { from: REWARD_HOME, length: REWARD_LEN, to: 0xbffb4, balance: REWARD_BALANCE })];
  return (rom) => firstFitting(rom, homes);
}
export const rewardsX2For = rewardHomes(REWARDS_X2);
export const rewardsX15For = rewardHomes(REWARDS_X15);
export const rewardsX3For = rewardHomes(REWARDS_X3);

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
    more: [
      {
        value: "two-thirds",
        label: "Two thirds",
        patch: TWO_THIRDS_RANDOM_BATTLES,
        patchFor: twoThirdsPatchFor,
        suggest: { rule: "rewards", value: "x1.5" },
      },
      { value: "half", label: "Half", patch: HALF_RANDOM_BATTLES, patchFor: halfPatchFor, suggest: { rule: "rewards", value: "on" } },
      { value: "third", label: "A third", patch: THIRD_RANDOM_BATTLES, patchFor: thirdPatchFor, suggest: { rule: "rewards", value: "x3" } },
    ],
  },
  {
    id: "rewards",
    label: "Battle rewards",
    normal: "Normal",
    changed: "x2",
    hint: "Multiplies the experience and meseta from battles, as shown. Bosses are unchanged.",
    patch: REWARDS_X2,
    patchFor: rewardsX2For,
    more: [
      { value: "x1.5", label: "x1.5", patch: REWARDS_X15, patchFor: rewardsX15For },
      { value: "x3", label: "x3", patch: REWARDS_X3, patchFor: rewardsX3For },
    ],
  },
];
