// Castle of Illusion Starring Mickey Mouse (Sega Genesis, 1990): catalogue recognition with a wide
// view and comfort Tweaks. Pure.

import type { GameModule } from "../../machine/src/game.ts";
import { castleOfIllusion } from "../catalogue/games.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...castleOfIllusion,
  houseRules: HOUSE_RULES,
  wideView,
};
