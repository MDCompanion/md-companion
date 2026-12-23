// X-Men 2: Clone Wars (Sega Genesis, 1995): the catalogue line with Tweaks, a wide view, and
// Status and Map panels. Pure.
//
// Power-on drops straight into the first stage, Siberia, with an X-Man the game picks; the title
// comes after it. The status panel (companion/pagepanels.ts, registered in ../index.ts) reads work
// RAM (status.ts); it also fills the bar left of the picture on a wide screen. The wide view
// (wideview.ts) draws a stage past the picture from its level maps in work RAM. The panels' Game
// theme is read by gamestyle.ts.

import type { GameModule } from "../../machine/src/game.ts";
import { xMen2 } from "../catalogue/games.ts";
import { xmenStyleWatch } from "./gamestyle.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { watch as mapWatch } from "./map.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...xMen2,
  // Faster walking, starting lives and full health each life: ROM patches the player chooses; off by default.
  houseRules: HOUSE_RULES,
  // A stage drawn past the picture from its level maps, in play only.
  wideView,
  watch(machine, feed) {
    const map = mapWatch(machine, feed),
      style = xmenStyleWatch(machine, feed);
    return {
      afterFrame() {
        map.afterFrame();
        style.afterFrame();
      },
      reset() {
        map.reset();
        style.reset();
      },
    };
  },
};
