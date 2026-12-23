// ToeJam & Earl (Sega Genesis, 1991): cartridge recognition, Tweaks, wide view, the status bar's
// look for the second screen and companion panels. Pure.

import type { GameModule } from "../../machine/src/game.ts";
import { toejamAndEarl } from "../catalogue/games.ts";
import { toejamStyleWatch } from "./gamestyle.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { ToeJamWideView } from "./wideview.ts";

export const game: GameModule = {
  ...toejamAndEarl,
  houseRules: HOUSE_RULES,
  wideView: (m) => new ToeJamWideView(m),
  watch: toejamStyleWatch,
};
