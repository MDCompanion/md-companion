// World of Illusion Starring Mickey Mouse & Donald Duck (Sega Genesis, 1992).

import type { GameModule } from "../../machine/src/game.ts";
import { worldOfIllusion } from "../catalogue/games.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...worldOfIllusion,
  houseRules: HOUSE_RULES,
  wideView,
};
