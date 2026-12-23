// Golden Axe II (Sega Genesis, 1991): catalogue recognition with a wide view and comfort Tweaks. Pure.

import type { GameModule } from "../../machine/src/game.ts";
import { goldenAxe2 } from "../catalogue/games.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...goldenAxe2,
  houseRules: HOUSE_RULES,
  wideView,
};
