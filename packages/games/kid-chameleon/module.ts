// Keep the catalogue identity so existing saves and settings still match.
import type { GameModule } from "../../machine/src/game.ts";
import { kidChameleon } from "../catalogue/games.ts";
import { wideView } from "./wideview.ts";
import { styleWatch } from "./gamestyle.ts";
import { watch as mapWatch } from "./map.ts";

export const game: GameModule = {
  ...kidChameleon,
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
