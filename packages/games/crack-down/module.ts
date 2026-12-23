// Crack Down (Sega Genesis): the catalogue line with Tweaks and a wide view of the whole act.
//
// Tweaks (houserules.ts) are ROM patches, off by default. The wide view (wideview.ts) draws the
// whole act round the game's own window from plane B, in play only. The Map and Status panels
// follow the game.

import type { GameModule } from "../../machine/src/game.ts";
import { crackDown } from "../catalogue/games.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { watch } from "./artmap.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...crackDown,
  houseRules: HOUSE_RULES,
  watch,
  wideView,
};
