import type { GameModule } from "../../machine/src/game.ts";
import { alien3 } from "../catalogue/games.ts";
import { styleWatch } from "./gamestyle.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { watch as mapWatch } from "./panels.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...alien3,
  houseRules: HOUSE_RULES,
  wideView,
  watch(machine, feed) {
    const map = mapWatch(machine, feed),
      style = styleWatch(machine, feed);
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
