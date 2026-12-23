// Ecco's record is at $FFA9D4: speed the long at +$5E ($FFAA32,
// 16.16 pixels a frame), health the word at +$42 ($FFAA16, full $38), air the word at +$44
// ($FFAA18, full $380). The design is the first game's (ecco-the-dolphin/houserules.ts) at other
// addresses.
//
// The game checks itself at start: the code at $696 adds up the ROM as 16-bit words from $200 to the
// end the header gives ($1A4: $1FFFFF) and compares the total with the header word at $18E. Each
// Tweak therefore also sets one word of the $FF padding at the end of the ROM ($1F88C4 to the end,
// after the last data) to keep that sum. Each has its own word, so all can be on together.

import type { HouseRule } from "../../machine/src/game.ts";
import { balancer } from "../shared/balanced.ts";
import { bytes } from "../shared/relocate.ts";

const balancedWords = balancer(2, 0xffff);

/**
 * Swimming. Each frame the game takes a fiftieth of Ecco's speed as drag (ROM $84144: the long at
 * +$5E divided by $FFAD5A, 50) and, while he swims, adds a push of half $FFAD62 but at most $F00
 * (ROM $841A8 `cmpi.w #$F00,d4` / `move.w #$F00,d4`; $FFAD62 is $5000, so the push is always
 * $F00). He cruises where the two meet: $F00 times 50, about 2.9 pixels a frame. Both $F00s become
 * $1680, so he cruises half as fast again, about 4.4. Dashes and their cap ($B0000, ROM $86A2E) are
 * unchanged.
 */
export const SWIM_FASTER = balancedWords(
  "swim-faster",
  [
    { at: 0x841a8, expect: bytes("0c44 0f00"), put: bytes("0c44 1680") },
    { at: 0x841ae, expect: bytes("383c 0f00"), put: bytes("383c 1680") },
  ],
  0x1ffff0,
);

/**
 * Air. Five places take it, each subtracting from Ecco's +$44: $86AA0 (one every fourth frame in the
 * sea; the public Game Genie code AKZA-TA7A branches over it), $98144 and $98152 (the same in a
 * second swim routine), $9FAF4 (a thing that drains air) and $ACFFC (one at a time, by distance).
 * Each becomes the same-size `tst.w` of the same word; each is followed by an instruction that sets
 * the flags again. Breathing at the surface still fills it.
 */
export const AIR_STAYS = balancedWords(
  "air-stays",
  [
    { at: 0x86aa0, expect: bytes("536a 0044"), put: bytes("4a6a 0044") },
    { at: 0x98144, expect: bytes("916a 0044"), put: bytes("4a6a 0044") },
    { at: 0x98152, expect: bytes("536a 0044"), put: bytes("4a6a 0044") },
    { at: 0x9faf4, expect: bytes("9778 aa18"), put: bytes("4a78 aa18") },
    { at: 0xacffc, expect: bytes("5378 aa18"), put: bytes("4a78 aa18") },
  ],
  0x1ffff2,
);

/**
 * Health. Many things hurt Ecco, so this uses the game's own hidden cheat, as in the first game:
 * the routine at $90004 begins `tst.b ($FFAE50).w` / `beq.s` past `move.w #$381,($FFAA18).w` /
 * `move.w #$39,($FFAA16).w` / `bra.w` to the routine's end, which fills air and health while the
 * cheat's flag is set (the public Game Genie code REAA-W6V0 turns the `beq` into `nop`). The rest
 * of that routine draws the air and health meters, so the cheat hides them. Here the `beq` becomes
 * `nop`, the air line three `nop`s and the `bra.w` two: only health is filled, the meters are still
 * drawn, and the air Tweak stays its own.
 */
export const HEALTH_FULL = balancedWords(
  "health-full",
  [
    { at: 0x90036, expect: bytes("6710"), put: bytes("4e71") },
    { at: 0x90038, expect: bytes("31fc 0381 aa18"), put: bytes("4e71 4e71 4e71") },
    { at: 0x90044, expect: bytes("6000 0162"), put: bytes("4e71 4e71") },
  ],
  0x1ffff4,
);

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "swim",
    label: "Swimming",
    normal: "Normal",
    changed: "Faster",
    hint: "Ecco cruises faster while you swim. Dashes are unchanged.",
    patch: SWIM_FASTER,
  },
  {
    id: "air",
    label: "Air",
    normal: "Normal",
    changed: "Infinite",
    hint: "Ecco can stay under water as long as you like. The surface still fills his air.",
    patch: AIR_STAYS,
  },
  {
    id: "health",
    label: "Health",
    normal: "Normal",
    changed: "No damage",
    hint: "A hit still lands, but his health refills at once.",
    patch: HEALTH_FULL,
  },
];
