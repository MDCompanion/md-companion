// Streets of Rage 2 (Sega Genesis, 1992).

import type { GameModule } from "../../machine/src/game.ts";
import { streetsOfRage2 } from "../catalogue/games.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...streetsOfRage2,
  houseRules: HOUSE_RULES,
  wideView,
};
