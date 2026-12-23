// Aerobiz Supersonic (Sega Genesis, 1994): the catalogue line with second-screen panels and Tweaks.
// Pure.
//
// The catalogue line knows the verified US dump by its hash only: altered copies with the same
// serial play as unknown cartridges. The panels (companion/pagepanels.ts, registered in
// ../index.ts) read the airlines, routes and goal from work RAM (panels.ts); the Region panel's map
// picture and the theme come from the watchers. No wide view: every screen is 256 pixels wide on
// planes exactly one screen wide, with nothing beside the picture. The game waits on the sound
// processor and stops at a still screen without it; the player always runs it, and headless tools
// must too (`sound: true`).

import type { GameModule } from "../../machine/src/game.ts";
import { aerobizSupersonic } from "../catalogue/games.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { gameStyleWatch } from "../shared/gamestyle.ts";
import { AERO_STYLE } from "./gamestyle.ts";
import { regionMapWatch } from "./regionmap.ts";

const styleWatch = gameStyleWatch(AERO_STYLE);

export const game: GameModule = {
  ...aerobizSupersonic,
  houseRules: HOUSE_RULES,
  // The message window's look for "Second screen theme: Game", and the region map's picture for the Region panel.
  watch(machine, feed) {
    const parts = [styleWatch(machine, feed), regionMapWatch(machine, feed)];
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
