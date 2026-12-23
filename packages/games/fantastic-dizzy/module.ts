// Fantastic Dizzy (Sega Genesis): the catalogue line with Tweaks, a wide view and the Game theme's watcher.
//
// Tweaks (houserules.ts) are ROM patches, off by default, preserving the ROM sum. The wide view
// (wideview.ts) draws the area left and right of the picture in play, from the layout and cells the
// game keeps in work RAM; the console's size elsewhere. Its companion panels run in the page
// (companion/pagepanels.ts, registered in ../index.ts), in the game's own lettering by
// default (gamestyle.ts).

import type { GameModule } from "../../machine/src/game.ts";
import { fantasticDizzy } from "../catalogue/games.ts";
import { watch } from "./journal.ts";
import { HOUSE_RULES, COMFORT_RULES } from "./houserules.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...fantasticDizzy,
  houseRules: [...COMFORT_RULES, ...HOUSE_RULES],
  wideView,
  // Cartridge art, confirmed drops and stars that reached the screen.
  watch,
};
