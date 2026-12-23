// The game does not check its ROM (the patched ROM boots to play; test/module.test.ts). The
// experience place was found from the record's experience field (panels.ts); the shop place
// comes from the public Game Genie list for this game (codehut.gshi.org/DDGG.txt), decoded and read
// instruction by instruction. Each change is one whole instruction. Only a Tweak seen working is
// offered: the shop one is not.

import type { HouseRule } from "../../machine/src/game.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { bytes } from "../shared/relocate.ts";

/**
 * Experience: when a monster falls, the routine at $13DE4 takes the long at +$58 of its record,
 * doubles it (`add.l d0,d0`) and adds it to the long $FFA39A, which is later added to +$58 of
 * every living character ($555E). The `add.l d0,d0` becomes `lsl.l #2,d0`: four times instead of
 * twice, so every fight gives double. The next instruction adds d0 to memory, so no flag is read.
 */
export const DOUBLE_EXPERIENCE: RomPatch = {
  id: "double-experience",
  edits: [{ at: 0x13dec, expect: bytes("d080 d1b8 a39a"), put: bytes("e588 d1b8 a39a") }],
};

/**
 * Shops: at $C46E `sub.l d0,($FF10C4).l` takes the price from the buyer's gold; it becomes a
 * `bra.s` over its own six bytes to the next instruction (a `bra.w`), as the Game Genie code does.
 * Not offered: checked against the ROM bytes only, never in a shop.
 */
export const FREE_SHOPS: RomPatch = {
  id: "free-shops",
  edits: [{ at: 0xc46e, expect: bytes("91b9 00ff 10c4 6000"), put: bytes("6004 00ff 10c4 6000") }],
};

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "experience",
    label: "Experience",
    normal: "Normal",
    changed: "Double",
    hint: "Every monster defeated gives twice the experience.",
    patch: DOUBLE_EXPERIENCE,
  },
];
