// Gunstar Heroes (Sega Genesis): the catalogue line with a wide view and Tweaks. Pure.
//
// Tweaks (houserules.ts) are ROM patches, off by default, each keeping the ROM's start-up sum. The
// wide view (wideview.ts) draws a scrolling stage past the console's picture from the tables the
// game keeps in work RAM; the console's size everywhere else. The standalone panels share the stage
// reader.

import type { GameModule } from "../../machine/src/game.ts";
import { gunstarHeroes } from "../catalogue/games.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { wideView } from "./wideview.ts";

import { panelsWatch as watch } from "./gamestyle.ts";
export const game: GameModule = {
  ...gunstarHeroes,
  houseRules: HOUSE_RULES,
  wideView,
  watch,
};
