// Ecco: The Tides of Time (Sega Genesis): the catalogue line with a wide view, panels and Tweaks
// added. Pure.
//
// The wide view draws the level beyond the console's picture from the two plane contexts
// (wideview.ts), in play only. The Map panel (map.ts) draws the whole level with Ecco on it, and
// the Status panel (status.ts) shows his air and health (companion/pagepanels.ts). Three Tweaks
// (houserules.ts), off by default.

import type { GameModule } from "../../machine/src/game.ts";
import { ecco2 } from "../catalogue/games.ts";
import { wideView } from "./wideview.ts";
import { watch as mapWatch } from "./map.ts";
import { tidesStyleWatch } from "./gamestyle.ts";
import { HOUSE_RULES } from "./houserules.ts";

export const game: GameModule = {
  ...ecco2,
  wideView,
  watch(machine, feed) {
    const watchers = [mapWatch(machine, feed), tidesStyleWatch(machine, feed)];
    return {
      afterFrame() {
        for (const w of watchers) w.afterFrame();
      },
      reset() {
        for (const w of watchers) w.reset();
      },
    };
  },
  houseRules: HOUSE_RULES,
};
