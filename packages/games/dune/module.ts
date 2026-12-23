import type { GameModule } from "../../machine/src/game.ts";
import { dune } from "../catalogue/games.ts";
import { watch } from "./artmap.ts";
import { duneStyleWatch } from "./gamestyle.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { menuInput } from "./menuinput.ts";
import { slowDown } from "./danger.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  // Keep the catalogue ID so existing saves and settings still resolve.
  ...dune,
  houseRules: HOUSE_RULES,
  wideView,
  watch(machine, feed) {
    const watchers = [watch(machine, feed), duneStyleWatch(machine, feed)];
    return {
      afterFrame() {
        for (const w of watchers) w.afterFrame();
      },
      reset() {
        for (const w of watchers) w.reset();
      },
    };
  },
  menuInput,
  speedSteps: true,
  slowDown,
};
