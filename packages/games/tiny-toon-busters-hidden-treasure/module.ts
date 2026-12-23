// Tiny Toon Adventures: Buster's Hidden Treasure (Sega Genesis): the catalogue line with a wide
// view and Tweaks. Pure.
//
// The catalogue line asks for the 50 Hz console of the European cartridge. Tweaks (houserules.ts)
// are ROM patches, off by default, each keeping the ROM's start-up sum. The wide view (wideview.ts)
// draws a round's plane A past the console's picture from the round's layout (ROM) and chunk and
// block tables (work RAM), plane B as the chip holds it; the console's size everywhere else. Round
// panels use the same foreground. The panels are in the game's own white capitals by default
// (gamestyle.ts, companion/panelstyle.ts).

import type { GameModule } from "../../machine/src/game.ts";
import { tinyToon } from "../catalogue/games.ts";
import { tinyToonStyleWatch } from "./gamestyle.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { watch } from "./status.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...tinyToon,
  houseRules: HOUSE_RULES,
  // A round's map drawn past the picture on every side; console's size elsewhere.
  wideView,
  // The round's terrain for the Map panel, and the game look for the second screen (gamestyle.ts).
  watch(machine, feed) {
    const parts = [watch(machine, feed), tinyToonStyleWatch(machine, feed)];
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
