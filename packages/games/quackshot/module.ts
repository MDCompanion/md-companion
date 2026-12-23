// QuackShot Starring Donald Duck (Sega Genesis): the catalogue line with Tweaks. Pure.
//
// Tweaks (houserules.ts) are ROM patches, off by default, each keeping the ROM's start-up sum. The
// wide view (wideview.ts) draws both planes past the picture in play from the area's map in work
// RAM; the console's size everywhere else. Panels in pagepanels.ts, in the game's own letters and
// colours by default (gamestyle.ts).

import type { GameModule } from "../../machine/src/game.ts";
import { quackShot } from "../catalogue/games.ts";
import { quackShotStyleWatch } from "./gamestyle.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { watch } from "./status.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...quackShot,
  houseRules: HOUSE_RULES,
  wideView,
  watch(machine, feed) {
    const parts = [watch(machine, feed), quackShotStyleWatch(machine, feed)];
    return {
      afterFrame: () => {
        for (const p of parts) p.afterFrame();
      },
      reset: () => {
        for (const p of parts) p.reset();
      },
    };
  },
};
