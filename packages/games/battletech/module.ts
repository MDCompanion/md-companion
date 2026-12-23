// BattleTech (Sega Genesis): the catalogue line with Tweaks, a map panel and a wide view of the
// mission map added.
//
// Tweaks (houserules.ts) are ROM patches, off by default. The companion panels (host.ts, panels.ts,
// status.ts) show the mech, the missions and the whole mission map with the mech's place. The wide
// view (wideview.ts) draws the mission map past the console's picture from the two byte maps in
// work RAM, ground and buildings, in play only. The second screen wears the game's look by default
// (gamestyle.ts, companion/panelstyle.ts). The tests use bot/reach.ts to enter each mission's
// password by pad.

import type { GameModule } from "../../machine/src/game.ts";
import { battletech } from "../catalogue/games.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { battletechStyleWatch } from "./gamestyle.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...battletech,
  houseRules: HOUSE_RULES,
  wideView,
  watch: battletechStyleWatch,
};
