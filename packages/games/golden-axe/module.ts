// Golden Axe (Sega Genesis, 1989): catalogue recognition with a wide view and comfort Tweaks. Pure.

import type { GameModule } from "../../machine/src/game.ts";
import { goldenAxe } from "../catalogue/games.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...goldenAxe,
  houseRules: HOUSE_RULES,
  wideView,
};
