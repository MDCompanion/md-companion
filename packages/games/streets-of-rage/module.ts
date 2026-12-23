// Streets of Rage (Sega Genesis, 1991).

import type { GameModule } from "../../machine/src/game.ts";
import { streetsOfRage } from "../catalogue/games.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...streetsOfRage,
  houseRules: HOUSE_RULES,
  wideView,
};
