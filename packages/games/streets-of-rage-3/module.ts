// Streets of Rage 3 / Bare Knuckle III (Sega Genesis, 1994).

import type { GameModule } from "../../machine/src/game.ts";
import { streetsOfRage3 } from "../catalogue/games.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...streetsOfRage3,
  houseRules: HOUSE_RULES,
  wideView,
};
