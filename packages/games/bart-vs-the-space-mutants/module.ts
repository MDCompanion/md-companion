// The Simpsons: Bart vs. the Space Mutants (Sega Genesis): the catalogue line with a wide view,
// Tweaks and a Status panel.
//
// Tweaks (houserules.ts) are ROM patches, off by default, each keeping the ROM's start-up sum. The
// wide view (wideview.ts) draws a level's street past the console's picture from the column tables
// in the ROM; the console's size everywhere else. Status uses the running game's item box for its
// theme.

import type { GameModule } from "../../machine/src/game.ts";
import { bartVsTheSpaceMutants } from "../catalogue/games.ts";
import { HOUSE_RULES, longerSelection } from "./houserules.ts";
import { watch } from "./terrain.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...bartVsTheSpaceMutants,
  houseRules: [...HOUSE_RULES, longerSelection],
  watch,
  wideView,
};
