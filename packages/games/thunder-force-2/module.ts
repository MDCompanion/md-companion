// Thunder Force II (Sega Genesis, 1989).

import type { GameModule } from "../../machine/src/game.ts";
import { thunderForce2 } from "../catalogue/games.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...thunderForce2,
  houseRules: HOUSE_RULES,
  wideView,
};
