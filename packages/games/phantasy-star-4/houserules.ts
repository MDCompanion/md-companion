// Tweaks for this game: optional changes to its rules, each off by default. Each is a patch to the
// machine's copy of the ROM (packages/machine/src/patch.ts): the places, the bytes the US version
// holds there, and the bytes put there instead. A copy whose bytes fit none of the places listed
// here is left as it is.

import type { HouseRule } from "../../machine/src/game.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { bytes, firstFitting, moveEdits, relocate, ff } from "../shared/relocate.ts";

/**
 * Random battles off. The game's check for a random battle on map screens (one routine
 * for the open field and dungeons, at $5784E) counts steps, draws a random number and, when the
 * number's low bits are zero, sets the map screen's routine to 20 (a random battle starts) and
 * returns 1; otherwise it returns 0. The two branches that pick "no battle" on a non-zero number
 * become unconditional, so every step takes the "no battle" way. The step count, the random
 * number and every other part of the routine run as before. Battles the story sets up start
 * through another path (routine 20 with a battle number, at $58B3A, untouched).
 */
export const NO_RANDOM_BATTLES: RomPatch = {
  id: "no-random-battles",
  edits: [
    {
      at: 0x578b0,
      // andi.w #$1F,d0 / bne.s no / bra.s yes / andi.w #$7F,d0 / bne.s no / move.w #20,routine / moveq #1,d0 / rts
      expect: bytes("0240 001f 6612 6006 0240 007f 660a 31fc 0014 ec20 7001 4e75"),
      put: bytes("0240 001f 6012 6006 0240 007f 600a 31fc 0014 ec20 7001 4e75"),
    },
  ],
};

/** Where the faster-walking routine is put: the ROM's padding of $FF bytes after its last data. */
const CAVE = 0x2fff00;

/**
 * Faster walking. When a map object starts a step, the shared step routine ($47726)
 * takes the step's length and speed from one of four tables, chosen by the low two bits of the
 * speed selector at $FFECE0. In ordinary walking it is 1: two pixels a frame, a step of 16 pixels
 * in 8 frames. Table 2 is the game's own: four pixels a frame, the same 16 pixels in 4 frames,
 * so a step still ends on the grid. The three instructions that choose the table
 * (move.b selector,d1 / andi.w #3,d1 / lsl.w #7,d1, at $477B4) become a call to a short routine
 * in the padding that does the same, except that it chooses table 2 instead of table 1 when the
 * player has control (map screen mode 12, routine 0) and the object is one of the party's
 * (records $FFC000 to $FFC13F). Scripted scenes (routine 12), other selectors and other objects
 * get the tables as before.
 */
export const FAST_WALKING: RomPatch = {
  id: "fast-walking",
  edits: [
    {
      at: 0x477b4,
      // move.b ($ECE0).w,d1 / andi.w #3,d1 / lsl.w #7,d1  ->  jsr CAVE / nop / nop
      expect: bytes("1238 ece0 0241 0003 ef49"),
      put: bytes("4eb9 002f ff00 4e71 4e71"),
    },
    {
      at: CAVE,
      expect: ff(0x2e),
      put: bytes(
        "1238 ece0" + //       move.b  ($FFECE0).w,d1     the speed selector
          "0241 0003" + //     andi.w  #3,d1
          "0c41 0001" + //     cmpi.w  #1,d1              ordinary walking?
          "661c" + //          bne.s   done
          "4a78 ec20" + //     tst.w   ($FFEC20).w        routine 0: the player has control
          "6616" + //          bne.s   done
          "0c78 000c ef00" + // cmpi.w #12,($FFEF00).w    mode 12: a map screen
          "660e" + //          bne.s   done
          "b8fc c140" + //     cmpa.w  #$C140,a4          one of the party's records?
          "6408" + //          bhs.s   done
          "b8fc c000" + //     cmpa.w  #$C000,a4
          "6502" + //          blo.s   done
          "7202" + //          moveq   #2,d1              the game's table of 4 pixels a frame
          "ef49" + //    done: lsl.w   #7,d1
          "4e75", //           rts
      ),
    },
  ],
};

/**
 * Other homes for the walking rule's new code. Translations that fill the padding at
 * `$2FFF00` keep the hooked code and the padding from `$28AD80` to `$28FFFF` as the US build has
 * them, so the routine goes to `$28FF00` and the call points there. The routine holds no address
 * of its own in the ROM. This game does not check its word sum at startup.
 */
export const FAST_WALKING_ELSEWHERE: RomPatch[] = [relocate(FAST_WALKING, { from: CAVE, length: 0x2e, to: 0x28ff00 })];

/**
 * Japanese build (clean dump and the Steam copy). The hook sites hold the same bytes at new
 * addresses (measured: encounters $579DC, the walk hook $477F6, experience $2F34, money $2FE4).
 * The new code sits in the padding both copies keep free, at $2F5000, the same distance apart
 * as on the US build. The public disassembly's only region check in its RAM list is a title
 * delay, not these addresses (squidfeatures/ps4disasm ps4.constants.asm, revision 0).
 */
const JP_HOOK: Record<number, number> = { 0x477b4: 0x477f6, 0x578b0: 0x579dc, 0x303c: 0x2f34, 0x30ec: 0x2fe4 };
const jpAt = (at: number) => JP_HOOK[at] ?? at;
const JP_CAVE = 0x2f5000;
const JP_SHIFT = CAVE - JP_CAVE;

const WALK_JP = relocate(moveEdits(FAST_WALKING, jpAt), { from: CAVE, length: 0x2e, to: JP_CAVE });
const ENC_JP = moveEdits(NO_RANDOM_BATTLES, jpAt);

/**
 * The Working Designs retranslation (v8.5, a known build in module.ts). The hook sites hold the US
 * bytes at new addresses, found by searching for them: the walk hook $47850, encounters $579A4
 * (the US bytes run on to the exit at $579BC), experience $3098, money $3148. It fills every
 * padding the other homes use, so the new code goes to $2CBF00, at the end of a run of $D3C free
 * bytes that stops at $2CC000; the nearest table pointing into that run ($2CB262, indexed by a
 * byte) reads no further than $2CB461. The code keeps the US build's distances apart.
 */
const WD_HOOK: Record<number, number> = { 0x477b4: 0x47850, 0x578b0: 0x579a4, 0x303c: 0x3098, 0x30ec: 0x3148 };
const wdAt = (at: number) => WD_HOOK[at] ?? at;
const WD_SHIFT = CAVE - 0x2cbf00;
const WALK_WD = relocate(moveEdits(FAST_WALKING, wdAt), { from: CAVE, length: 0x2e, to: CAVE - WD_SHIFT });

/** The walking patch that fits this ROM as it came: the present home first, then the others; null if none. */
export function walkingPatchFor(rom: Uint8Array): RomPatch | null {
  return firstFitting(rom, [FAST_WALKING, ...FAST_WALKING_ELSEWHERE, WALK_JP, WALK_WD]);
}

/**
 * Random battles at half the rate. The same check as Off (the routine at $5784E) starts
 * a battle when a random number's low 5 bits are zero, or its low 7 bits under one game flag.
 * Those two immediates become 6 bits and 8 bits, so each of those chances is exactly half and
 * the branches are unchanged. A battle the story sets up is still the other path (routine 20
 * with a battle number, at $58B3A).
 */
export const HALF_RANDOM_BATTLES: RomPatch = {
  id: "half-random-battles",
  edits: [
    {
      at: 0x578b0,
      expect: bytes("0240 001f 6612 6006 0240 007f 660a 31fc 0014 ec20 7001 4e75"),
      put: bytes("0240 003f 6612 6006 0240 00ff 660a 31fc 0014 ec20 7001 4e75"),
    },
  ],
};
const HALF_JP = moveEdits(HALF_RANDOM_BATTLES, jpAt);

/**
 * Two thirds and a third of the random battles. Half widens the two bit tests. These two rates
 * are not a bit test: a draw passes when the random word divides by 48 or 96 (the ordinary
 * test, one in 32) and by 192 or 384 (the flag's test, one in 128), which is two thirds and a
 * third of those chances. The flag's branch to the second test is left as the game wrote it.
 * The new code sits after the reward code in the same padding, so a rate and a reward can be on
 * together. The Japanese build keeps the same bytes at the shifted check and the same padding
 * at `$2F5000`. The game loads only the low word of d0, so the code clears the high word before
 * the divide (a high word at or above the divisor would overflow it: no battle at all).
 */
const RATE_CAVE = 0x2fffc0;
// andi.l #$FFFF,d0; divu #divisor,d0; swap d0; tst.w d0; bne.s +2; rts; addq.l #4,sp; jmp exitAt
const rateBody = (divisor: number, exitAt: number): number[] => [
  0x02,
  0x80,
  0x00,
  0x00,
  0xff,
  0xff,
  0x80,
  0xfc,
  (divisor >> 8) & 0xff,
  divisor & 0xff,
  0x48,
  0x40,
  0x4a,
  0x40,
  0x66,
  0x02,
  0x4e,
  0x75,
  0x58,
  0x8f,
  0x4e,
  0xf9,
  (exitAt >>> 24) & 0xff,
  (exitAt >>> 16) & 0xff,
  (exitAt >>> 8) & 0xff,
  exitAt & 0xff,
];
function ps4Rate(id: string, narrow: number, wide: number, hook: number, exitAt: number, cave: number): RomPatch {
  const narrowCode = rateBody(narrow, exitAt);
  const wideCode = rateBody(wide, exitAt);
  const put = [...narrowCode, ...wideCode];
  const jsr = (at: number) => bytes(`4eb9 ${at.toString(16).padStart(8, "0")}`);
  return {
    id,
    edits: [
      { at: hook, expect: bytes("0240 001f 6612"), put: jsr(cave) },
      { at: hook + 8, expect: bytes("0240 007f 660a"), put: jsr(cave + narrowCode.length) },
      { at: cave, expect: ff(put.length), put },
    ],
  };
}
export const TWO_THIRDS_RANDOM_BATTLES = ps4Rate("two-thirds-random-battles", 48, 192, 0x578b0, 0x578c8, RATE_CAVE);
export const THIRD_RANDOM_BATTLES = ps4Rate("third-random-battles", 96, 384, 0x578b0, 0x578c8, RATE_CAVE);
const TWO_THIRDS_JP = ps4Rate("two-thirds-random-battles", 48, 192, 0x579dc, 0x579f4, RATE_CAVE - JP_SHIFT);
const THIRD_JP = ps4Rate("third-random-battles", 96, 384, 0x579dc, 0x579f4, RATE_CAVE - JP_SHIFT);
// A translation that fills the usual padding: the second home the reward Tweaks use (rewardHomes).
const TWO_THIRDS_MOVED = ps4Rate("two-thirds-random-battles", 48, 192, 0x578b0, 0x578c8, RATE_CAVE - 0x70000);
const THIRD_MOVED = ps4Rate("third-random-battles", 96, 384, 0x578b0, 0x578c8, RATE_CAVE - 0x70000);
const TWO_THIRDS_WD = ps4Rate("two-thirds-random-battles", 48, 192, 0x579a4, 0x579bc, RATE_CAVE - WD_SHIFT);
const THIRD_WD = ps4Rate("third-random-battles", 96, 384, 0x579a4, 0x579bc, RATE_CAVE - WD_SHIFT);
export const twoThirdsPatchFor = (rom: Uint8Array) =>
  firstFitting(rom, [TWO_THIRDS_RANDOM_BATTLES, TWO_THIRDS_MOVED, TWO_THIRDS_JP, TWO_THIRDS_WD]);
export const thirdPatchFor = (rom: Uint8Array) => firstFitting(rom, [THIRD_RANDOM_BATTLES, THIRD_MOVED, THIRD_JP, THIRD_WD]);

/**
 * Where a battle's experience and money are added to the party (measured on the US ROM: the
 * routine at $2FD6). It divides the battle's experience total ($FFFF41CE) by the number of
 * party members who receive it, then `add.l d1,$0A(a0)` at $3062 (and the same add at $30A2
 * for a member handled on the other pass). It then adds the battle's money ($FFFF41D0) with
 * `add.l d1,($F438).w` at $30F2. Each long is then kept to 9999999 ($98967F), which is left
 * as the game wrote it. The result window is drawn from d1 after that, so the shown number is
 * the number added.
 *
 * The added amount is d1, a 16-bit total (the running totals saturate at 65535) times 1, 1.5,
 * 2 or 3. The multiply replaces the instruction that finishes d1 (the `andi.l` for experience,
 * the `move.w` for money) with a call into the ROM's padding. d1 is scaled there and the
 * game's own add and cap run afterwards. 1.5 keeps the whole part of half the amount
 * (`asr.l #1`), so an odd amount rounds down, and the sum cannot reach the signed 32-bit
 * range: the stored long is already capped at 9999999 and the added amount is at most
 * 65535 times 3.
 *
 * The public disassembly (squidfeatures/ps4disasm) names the
 * RAM; the addresses are from the running game.
 */
const SAVE_D0 = "2f00 2001";
const RESTORE_D0 = "201f 4e75";
const SCALE: Record<string, string> = {
  x2: "d281 4e75",
  "x1.5": `${SAVE_D0} e280 d280 ${RESTORE_D0}`,
  x3: `${SAVE_D0} d281 d280 ${RESTORE_D0}`,
};

function rewardPatch(id: string, scale: string, expAt: number, moneyAt: number): RomPatch {
  const exp = bytes(`0281 0000 ffff ${SCALE[scale]}`);
  const money = bytes(`3239 ffff 41d0 ${SCALE[scale]}`);
  const call = (at: number) => bytes(`4eb9 ${at.toString(16).padStart(8, "0")}`);
  return {
    id,
    edits: [
      { at: 0x303c, expect: bytes("0281 0000 ffff"), put: call(expAt) },
      { at: expAt, expect: ff(exp.length), put: exp },
      { at: 0x30ec, expect: bytes("3239 ffff 41d0"), put: call(moneyAt) },
      { at: moneyAt, expect: ff(money.length), put: money },
    ],
  };
}

/** Battle rewards at x2. The "on" value, so it is the patch applied with the other rules' main patches. */
export const REWARDS_X2 = rewardPatch("battle-rewards-x2", "x2", 0x2fff40, 0x2fff50);
/** Battle rewards at x1.5. Half of an odd amount is dropped. */
export const REWARDS_X15 = rewardPatch("battle-rewards-x1.5", "x1.5", 0x2fff60, 0x2fff78);
export const REWARDS_X3 = rewardPatch("battle-rewards-x3", "x3", 0x2fff90, 0x2fffa8);

/**
 * Other homes for the reward code (same case as walking). The hooked instructions stay;
 * the new code moves from the padding at `$2FFF40` to the padding at `$28FF40`, which those
 * copies keep free. The distance is the same one walking uses (`$2FFF00` to `$28FF00`).
 */
function rewardHomes(patch: RomPatch, from: number, length: number): (rom: Uint8Array) => RomPatch | null {
  const homes = [
    patch,
    relocate(patch, { from, length, to: from - 0x70000 }),
    relocate(moveEdits(patch, jpAt), { from, length, to: from - JP_SHIFT }),
    relocate(moveEdits(patch, wdAt), { from, length, to: from - WD_SHIFT }),
  ];
  return (rom) => firstFitting(rom, homes);
}
export const rewardsX2For = rewardHomes(REWARDS_X2, 0x2fff40, 0x20);
export const rewardsX15For = rewardHomes(REWARDS_X15, 0x2fff60, 0x2a);
export const rewardsX3For = rewardHomes(REWARDS_X3, 0x2fff90, 0x2a);

export const houseRules: HouseRule[] = [
  {
    id: "walking",
    label: "Walking speed",
    normal: "Normal",
    changed: "Fast",
    hint: "Fast: the party walks twice as fast on maps. Scenes, text and battles keep their speed.",
    patch: FAST_WALKING,
    patchFor: walkingPatchFor,
  },
  {
    id: "encounters",
    label: "Random encounters",
    normal: "Normal",
    changed: "Off",
    hint: "Off: no random battles in the field or dungeons; story battles still happen. Two thirds, Half and A third keep about that share of them.",
    patch: NO_RANDOM_BATTLES,
    patchFor: (rom) => firstFitting(rom, [NO_RANDOM_BATTLES, ENC_JP, moveEdits(NO_RANDOM_BATTLES, wdAt)]),
    more: [
      {
        value: "two-thirds",
        label: "Two thirds",
        patch: TWO_THIRDS_RANDOM_BATTLES,
        patchFor: twoThirdsPatchFor,
        suggest: { rule: "rewards", value: "x1.5" },
      },
      {
        value: "half",
        label: "Half",
        patch: HALF_RANDOM_BATTLES,
        patchFor: (rom) => firstFitting(rom, [HALF_RANDOM_BATTLES, HALF_JP, moveEdits(HALF_RANDOM_BATTLES, wdAt)]),
        suggest: { rule: "rewards", value: "on" },
      },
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
