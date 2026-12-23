// Golden Axe III (Sega Mega Drive, 1993): catalogue recognition with a wide view and comfort Tweaks. Pure.

import type { GameModule } from "../../machine/src/game.ts";
import { goldenAxe3 } from "../catalogue/games.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...goldenAxe3,
  houseRules: HOUSE_RULES,
  wideView,
};
