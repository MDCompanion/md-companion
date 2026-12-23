// Asterix and the Great Rescue (Sega Genesis / Mega Drive, 1993): catalogue recognition with a
// wide view and comfort Tweaks. Pure.

import type { GameModule } from "../../machine/src/game.ts";
import { asterixAndTheGreatRescue } from "../catalogue/games.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...asterixAndTheGreatRescue,
  houseRules: HOUSE_RULES,
  wideView,
};
