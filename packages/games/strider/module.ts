// Strider (Sega Genesis): the catalogue line with a wide view and Tweaks. Pure.
//
// The wide view draws both scroll planes past the console's picture from the stage's block map in
// work RAM, in play only (wideview.ts); the Tweaks (houserules.ts) are ROM patches, each keeping
// the ROM's power-on sum. The Tweaks are off by default. Status and Map use the same foreground in
// the page, in the status bar's own orange letters by default (gamestyle.ts).

import type { GameModule } from "../../machine/src/game.ts";
import { strider } from "../catalogue/games.ts";
import { striderStyleWatch } from "./gamestyle.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { watch } from "./panels.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...strider,
  // The stage's picture and the counters for the panels (panels.ts), and the game look for the
  // second screen read from the status bar's letters (gamestyle.ts).
  watch(machine, feed) {
    const panels = watch(machine, feed),
      style = striderStyleWatch(machine, feed);
    return {
      afterFrame() {
        panels.afterFrame();
        style.afterFrame();
      },
      reset() {
        panels.reset();
        style.reset();
      },
    };
  },
  houseRules: HOUSE_RULES,
  // Both planes drawn past the picture from the block map, in play only.
  wideView,
};
