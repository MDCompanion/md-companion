// The game does not check its ROM: with the debug-menu patch on, power-on reaches the New Game /
// Load Game menu with video memory identical to the plain ROM's (test/module.test.ts). Debug menu:
// the place comes from the public Game Genie list for this game (almarsguides.com, "Cheat/debugger
// menu always available"), decoded and read here instruction by instruction.

import type { HouseRule } from "../../machine/src/game.ts";
import type { RomPatch } from "../../machine/src/patch.ts";
import { bytes } from "../shared/relocate.ts";

/**
 * The game's own debug menu: the Pocket Secretary's main menu sets how far its cursor may go at $C30C:
 * `tst.b ($FFF101).l; bne.w` to `move.w #5,d3` (six entries), else `move.w #4,d3` (five). The flag is
 * set by a button code on the title screen and cleared once the menu is used (once a play). The `bne.w`
 * at $C310 becomes `bra.w` with the same displacement, so the sixth, blank entry under Save/Load Game
 * is always there; choosing it opens the menu (nuyen, spells, test deck, heal all, +10 karma, contacts,
 * walk fast and more). With it, five Downs from Notebook reach the blank entry and A opens the
 * menu; without it, the same presses wrap round to Notebook. Its Nuyen entry took the nuyen from 0
 * to 250,000 and +10 Karma took karma from 0 to 10, which also confirmed the panel's two fields.
 */
export const DEBUG_MENU: RomPatch = {
  id: "debug-menu",
  edits: [{ at: 0xc310, expect: bytes("6600 000a 363c 0004"), put: bytes("6000 000a 363c 0004") }],
};

// The game's own Walk Fast option sets the flag at $FFE168. Skip only the branch
// that rejects a clear flag. The following bit test still selects who may use the
// fast table, and the game keeps its collision checks and turn animations.
export const FAST_WALK: RomPatch = {
  id: "walking",
  edits: [{ at: 0xb5d2, expect: bytes("6700 0016 0828 0001 0010"), put: bytes("4e71 4e71 0828 0001 0010") }],
};

export const HOUSE_RULES: HouseRule[] = [
  {
    id: "walking",
    label: "Walking speed",
    normal: "Normal",
    changed: "Fast",
    hint: "Use the game’s quicker stride without opening the debug menu. Turns take more room.",
    patch: FAST_WALK,
  },
  {
    id: "debug-menu",
    label: "Debug menu",
    normal: "Hidden",
    changed: "Available",
    hint: "The game's own debug menu is the blank entry under Save/Load Game in the Pocket Secretary.",
    patch: DEBUG_MENU,
  },
];
