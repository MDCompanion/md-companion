// Places and meanings from the public disassembly (RAMPKORV/sword-of-vermilion-disassembly; names
// and addresses only, no code copied), each checked against the (UE) [!] file byte for byte
// (`expect`). The game has no start-up sum of its ROM, so nothing needs balancing. Each change only
// alters a number the game already keeps (the encounter mask, the light flag, kims and experience),
// to a value the game reaches itself, so a game saved with a Tweak on loads in the real game.

import type { HouseRule } from "../../machine/src/game.ts";
import type { RomEdit, RomPatch } from "../../machine/src/patch.ts";
import { bytes } from "../shared/relocate.ts";

/**
 * Encounters. Leaving a town sets the overworld mask ($FFC69C) with `move.w #$0F` at $1966, entering
 * a cave `move.w #$1F` at $2614; each step fights when a random word AND the mask is 0 ($3434), and
 * in any case on the 20th step without a fight (`cmpi.b #20,$FFC685` at $27EE). Fewer: masks $3F and
 * $7F (the Ruby Brooch's own value) and the forced fight on the 60th step. None: both `beq.s` that
 * start a fight become `nop`. Fights the story starts are untouched.
 */
const RATE_EDITS: RomEdit[] = [
  { at: 0x1966, expect: bytes("31fc 000f c69c"), put: bytes("31fc 003f c69c") },
  { at: 0x2614, expect: bytes("31fc 001f c69c"), put: bytes("31fc 007f c69c") },
  { at: 0x27ee, expect: bytes("0c38 0014 c685"), put: bytes("0c38 003c c685") },
];
export const FEWER_FIGHTS: RomPatch = { id: "fewer-fights", edits: RATE_EDITS };
export const NO_FIGHTS: RomPatch = {
  id: "no-fights",
  edits: [
    { at: 0x3438, expect: bytes("6704"), put: bytes("4e71") },
    { at: 0x27f4, expect: bytes("6708"), put: bytes("4e71") },
  ],
};

/**
 * Caves always lit. Entering a cave tests the light flag ($FFC560) at $25F6 and skips the lit
 * palettes when it is clear; the test and its branch become `move.b #1,$FFC560`, what the Lantern
 * writes ($C560 = 1 never runs down, unlike the Candle's $FF and timer). Leaving the cave clears it,
 * as it always does. A Candle or Lantern used in a lit cave is used up with "a bright place", as in
 * the game with the Lantern on.
 */
export const CAVES_LIT: RomPatch = {
  id: "caves-lit",
  edits: [{ at: 0x25f6, expect: bytes("4a38 c560 6712"), put: bytes("11fc 0001 c560") }],
};

/**
 * Battle rewards. An enemy's death adds its experience (AddExperiencePoints, $1154E) and kims
 * (AddPaymentAmount, $11576, also used by shops) as `move.l d0,$FFC65A; jsr`, at three places
 * ($93A4/$93B4, $93FA/$940A, $B51C/$B52C). Each chosen place becomes `jsr` to a few lines in the
 * ROM's unused end ($9FF80, $9FFA0: $FF padding) that store and add the amount twice; both adders
 * keep D0 and cap at 999,999 as before. Boss rewards (a table, $D07A) and shop prices are untouched.
 */
const EXP_TWICE = 0x9ff80;
const KIMS_TWICE = 0x9ffa0;
const twice = (at: number, adder: string): RomEdit => ({
  at,
  expect: Array(22).fill(0xff),
  put: bytes(`21c0 c65a 4eb9 ${adder} 21c0 c65a 4eb9 ${adder} 4e75`),
});
const call = (at: number, adder: string, helper: number): RomEdit => ({
  at,
  expect: bytes(`21c0 c65a 4eb9 ${adder}`),
  put: bytes(`4eb9 ${helper.toString(16).padStart(8, "0")} 4e71 4e71`),
});
const EXP_EDITS = [twice(EXP_TWICE, "0001154e"), ...[0x93a4, 0x93fa, 0xb51c].map((at) => call(at, "0001154e", EXP_TWICE))];
const KIMS_EDITS = [twice(KIMS_TWICE, "00011576"), ...[0x93b4, 0x940a, 0xb52c].map((at) => call(at, "00011576", KIMS_TWICE))];
export const DOUBLE_BOTH: RomPatch = { id: "double-rewards", edits: [...EXP_EDITS, ...KIMS_EDITS] };
export const DOUBLE_EXP: RomPatch = { id: "double-exp", edits: EXP_EDITS };
export const DOUBLE_KIMS: RomPatch = { id: "double-kims", edits: KIMS_EDITS };

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "encounters",
    label: "Random fights",
    normal: "Normal",
    changed: "Fewer",
    hint: "Fewer: about a quarter as many fights, and the sure fight after 20 steps comes after 60. None: no random fights; story fights stay.",
    patch: FEWER_FIGHTS,
    more: [{ value: "none", label: "None", patch: NO_FIGHTS }],
  },
  {
    id: "caves-lit",
    label: "Caves",
    normal: "Dark",
    changed: "Always lit",
    hint: "Every cave is lit as if the Lantern were on; no Candle needed.",
    patch: CAVES_LIT,
  },
  {
    id: "rewards",
    label: "Battle rewards",
    normal: "Normal",
    changed: "Double",
    hint: "Each enemy beaten gives twice its experience and kims (or only one of them). Bosses and shops stay as they are.",
    patch: DOUBLE_BOTH,
    more: [
      { value: "exp", label: "Double exp", patch: DOUBLE_EXP },
      { value: "kims", label: "Double kims", patch: DOUBLE_KIMS },
    ],
  },
];
