// Taz-Mania (Sega Genesis): the catalogue line with a wide view and Tweaks. Pure.
//
// The wide view continues the scroll planes sideways as far as the game keeps them true, in play
// only (wideview.ts); the Tweaks (houserules.ts) are ROM patches (the game does not check its ROM).
// The Status panel follows the level in play.

import type { GameModule } from "../../machine/src/game.ts";
import { tazMania } from "../catalogue/games.ts";
import { tazStyleWatch } from "./gamestyle.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { watch } from "./trail.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...tazMania,
  wideView,
  // The level's terrain for the Map panel, and the game look for the second screen (gamestyle.ts).
  watch(machine, feed) {
    const parts = [watch(machine, feed), tazStyleWatch(machine, feed)];
    return {
      afterFrame: () => {
        for (const p of parts) p.afterFrame();
      },
      reset: () => {
        for (const p of parts) p.reset();
      },
    };
  },
  houseRules: HOUSE_RULES,
};
