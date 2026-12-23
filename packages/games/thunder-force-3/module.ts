// Thunder Force III (Sega Genesis, 1990).

import type { GameModule } from "../../machine/src/game.ts";
import { thunderForce3 } from "../catalogue/games.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...thunderForce3,
  houseRules: HOUSE_RULES,
  wideView,
};
