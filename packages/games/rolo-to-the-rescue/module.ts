// Rolo to the Rescue (Sega Genesis): the catalogue line with Tweaks and a wide view. Pure.
//
// Tweaks (houserules.ts) are ROM patches, off by default. The wide view (wideview.ts) draws the
// level past the console's picture from the layout in work RAM, in play only. The standalone panels
// and forest route use this same layout. The panels wear the game's own white capitals by default
// (gamestyle.ts).

import type { GameModule } from "../../machine/src/game.ts";
import { roloToTheRescue } from "../catalogue/games.ts";
import { roloStyleWatch } from "./gamestyle.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...roloToTheRescue,
  houseRules: HOUSE_RULES,
  wideView,
  watch: roloStyleWatch,
};
