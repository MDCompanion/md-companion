// The places and bytes are the US version's, checked against the public disassembly
// (ShiningForceCentral/SF2DISASM: esc02_controlCharacter in
// code/common/scripting/entity/entityscriptengine_2.asm; the free space at the end of game section
// 06, layout/sf2-06-0x028000-0x044000.asm) and on this ROM.

import type { HouseRule } from "../../machine/src/game.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { bytes } from "../shared/relocate.ts";

/** Where the new code goes: section 06's padding of $FF bytes ($425E7 to $43FFF). */
const CAVE = 0x43f00;

/**
 * Fast walk. The walking step of the entity the player controls (entity script command 2,
 * "control character") starts a step at $52F4 by storing its horizontal and vertical speeds
 * (d2, d3: the entity's speed bytes, 32 = two pixels a frame) and a distance of one square
 * (384 sixteenths of a pixel, 24 pixels). At 32 a square takes 12 frames; doubled to 64 it takes
 * 6, and 384 is a whole number of 64s, so the step still ends on the square. The game's own
 * battle cursor already moves at 64 the same way. The first three instructions of the store
 * (move.w d2,velocity / beq.s / move.w #384,travel) become a call to a short routine in the
 * padding that does the same, after doubling d2 and d3 when no battle is on (the battle number
 * at $FFF712 is $FF). So units and the cursor in a battle move as before; doors, talk, zone
 * events and the step counter are untouched (they run on the square, after the store).
 */
export const FAST_WALKING: RomPatch = {
  id: "fast-walking",
  edits: [
    {
      at: 0x52f4,
      // move.w d2,4(a0) / beq.s +6 / move.w #$180,8(a0)  ->  jsr CAVE / nop / nop / nop
      expect: bytes("3142 0004 6706 317c 0180 0008"),
      put: bytes("4eb9 0004 3f00 4e71 4e71 4e71"),
    },
    {
      at: CAVE,
      expect: new Array(26).fill(0xff),
      put: bytes(
        "0c38 00ff f712" + //  cmpi.b  #$FF,($FFF712).w   no battle on?
          "6604" + //          bne.s   store
          "d442" + //          add.w   d2,d2              twice the speed
          "d643" + //          add.w   d3,d3
          "3142 0004" + // store: move.w d2,4(a0)        the game's own three instructions
          "6706" + //          beq.s   done
          "317c 0180 0008" + // move.w #$180,8(a0)
          "4e75", //     done: rts
      ),
    },
  ],
};

/**
 * Random encounters. The eleven world-map battles that come back once won are started by
 * `CheckRandomBattle` ($47856, SF2DISASM code/common/scripting/map/mapsetupsfunctions_1.asm).
 * It first tests the battle's "completed" flag: a battle not yet won always starts (the story
 * battle), on a path these patches never touch. A won battle with the step counter ($FFB196) run
 * out draws a number from 0 to n-1 (`moveq #8,d6` at $4787A, then GenerateRandomNumber at
 * $1600) and starts the battle again on 0; any other number sets the counter to 2-5 steps.
 * The game's generator gives floor(seed * n / 65536) for any n, so the rates are exact
 * changes of n: 12, 16 and 24 for two thirds, half and a third of the repeat battles. Off makes
 * the branch after the draw (`bne.s` at $47882) always taken, so the draw and the counter run as
 * before and never start a battle. Battles the story starts by script do not pass through here.
 */
const DRAW_AT = 0x4787a;
const drawEvery = (id: string, n: number): RomPatch => ({
  id,
  edits: [{ at: DRAW_AT, expect: bytes("7c08"), put: [0x7c, n] }],
});
/** Off: no won world-map battle starts again. */
export const NO_RANDOM_BATTLES: RomPatch = {
  id: "no-random-battles",
  edits: [{ at: 0x47882, expect: bytes("6604 72ff"), put: bytes("6004 72ff") }],
};
/** A draw of 1 in 12 instead of 1 in 8: two thirds of the repeat battles. */
export const TWO_THIRDS_RANDOM_BATTLES = drawEvery("two-thirds-random-battles", 12);
/** 1 in 16: half. */
export const HALF_RANDOM_BATTLES = drawEvery("half-random-battles", 16);
/** 1 in 24: a third. */
export const THIRD_RANDOM_BATTLES = drawEvery("third-random-battles", 24);

/**
 * Battle rewards. After each action of the player's side in a battle, the game gives
 * experience and gold in `battlesceneScript_GiveExpAndGold` ($A7F8, SF2DISASM
 * code/gameflow/battle/battleactions/giveexpandgold.asm). By then d1 holds the action's
 * experience: kill or damage experience kept to 49 (25 for healing), halved in a few battles,
 * one more or one less at random, at least 1. `move.w #$F,(a6)+ / move.w d1,(a6)+` at $A840
 * writes the "give experience" command of the battle scene; the scene shows that number and
 * adds it (IncreaseExp keeps a member's experience to 200; above 100 a level is gained and 100
 * taken off, the rest carrying to the next action). Then `move.w ($B62A).w,d1 / tst.w d1` at
 * $A846 reads the gold of the enemies the action defeated; when not zero it is shown and added
 * by IncreaseGold ($899A, kept to 9,999,999). Both six-byte places become calls to code in
 * section 06's padding that scale d1 (x1.5 keeps the whole part of the half) and then do what
 * the replaced instructions did, so the number shown is the number added. The gold is cleared
 * to a long before scaling and kept to 65535, the most the scene's word can show (the first
 * battles pay a few gold). d0 is free here (the routine saves and restores it). Chests are paid
 * elsewhere and are not changed.
 */
function rewardPatch(id: string, scale: "x1.5" | "x2" | "x3", expAt: number, goldAt: number): RomPatch {
  const expScale = { x2: "d241", "x1.5": "3001 e248 d240", x3: "3001 d241 d240" }[scale];
  const goldScale = { x2: "d281", "x1.5": "2001 e288 d280", x3: "2001 d281 d280" }[scale];
  const exp = bytes(`${expScale} 3cfc 000f 3cc1 4e75`); // scale; move.w #$F,(a6)+; move.w d1,(a6)+; rts
  const gold = bytes(
    `7200 3238 b62a ${goldScale}` + // moveq #0,d1; move.w ($B62A).w,d1; scale (long)
      " 0c81 0000 ffff 6306 223c 0000 ffff" + // cmpi.l #$FFFF,d1; bls.s +6; move.l #$FFFF,d1
      " 4a81 4e75", // tst.l d1 (the flags the game's beq.s reads); rts
  );
  const call = (at: number) => bytes(`4eb9 ${at.toString(16).padStart(8, "0")}`);
  return {
    id,
    edits: [
      { at: 0xa840, expect: bytes("3cfc 000f 3cc1"), put: call(expAt) },
      { at: 0xa846, expect: bytes("3238 b62a 4a41"), put: call(goldAt) },
      { at: expAt, expect: new Array(exp.length).fill(0xff), put: exp },
      { at: goldAt, expect: new Array(gold.length).fill(0xff), put: gold },
    ],
  };
}
/** x2, the "on" value. Its code: $43E00 (experience) and $43E10 (gold). */
export const REWARDS_X2 = rewardPatch("battle-rewards-x2", "x2", 0x43e00, 0x43e10);
/** x1.5: $43E40 and $43E50. */
export const REWARDS_X15 = rewardPatch("battle-rewards-x1.5", "x1.5", 0x43e40, 0x43e50);
/** x3: $43E80 and $43E90. */
export const REWARDS_X3 = rewardPatch("battle-rewards-x3", "x3", 0x43e80, 0x43e90);

/** The Tweaks this game offers, in the order the player's Tweaks page lists them. */
export const houseRules: HouseRule[] = [
  {
    id: "walking",
    label: "Walking speed",
    normal: "Normal",
    changed: "Fast",
    hint: "Fast: Bowie walks twice as fast in towns and on the world map. Battles, the caravan and the raft keep their speed.",
    patch: FAST_WALKING,
  },
  {
    id: "encounters",
    label: "Random encounters",
    normal: "Normal",
    changed: "Off",
    hint: "Off: world-map battles you have won never come back; story battles still happen. Two thirds, Half and A third keep about that share of them.",
    patch: NO_RANDOM_BATTLES,
    more: [
      { value: "two-thirds", label: "Two thirds", patch: TWO_THIRDS_RANDOM_BATTLES, suggest: { rule: "rewards", value: "x1.5" } },
      { value: "half", label: "Half", patch: HALF_RANDOM_BATTLES, suggest: { rule: "rewards", value: "on" } },
      { value: "third", label: "A third", patch: THIRD_RANDOM_BATTLES, suggest: { rule: "rewards", value: "x3" } },
    ],
  },
  {
    id: "rewards",
    label: "Battle rewards",
    normal: "Normal",
    changed: "x2",
    hint: "Multiplies the experience and gold from each action in battle, as shown. Chests are unchanged.",
    patch: REWARDS_X2,
    more: [
      { value: "x1.5", label: "x1.5", patch: REWARDS_X15 },
      { value: "x3", label: "x3", patch: REWARDS_X3 },
    ],
  },
];
