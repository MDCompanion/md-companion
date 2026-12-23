// Might and Magic: Gates to Another World (Sega Genesis): the catalogue line with a companion
// added. Pure.
//
// The companion (host.ts, panels.ts, companion/) shows the map, the party, the quests, the codex
// and other panels. No wide view (the first-person window is a fixed set of pictures). The Tweaks
// (houserules.ts) are ROM patches, off by default, that keep the ROM's start-up sum.

import type { GameModule } from "../../machine/src/game.ts";
import { mightAndMagic } from "../catalogue/games.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { mm2StyleWatch } from "./gamestyle.ts";
import { walkWatch } from "./watch.ts";

export const game: GameModule = {
  ...mightAndMagic,
  houseRules: HOUSE_RULES,
  watch: (machine, feed) => {
    const watches = [mm2StyleWatch(machine, feed), walkWatch(machine, feed)];
    return {
      afterFrame() {
        for (const w of watches) w.afterFrame();
      },
      reset() {
        for (const w of watches) w.reset();
      },
    };
  },
};
