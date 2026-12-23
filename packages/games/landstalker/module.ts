// Landstalker (Sega Genesis): the catalogue line with a wide view and the second screen's Game theme added. Pure.
//
// The wide view draws the current room beyond the console's picture from the block grids in work
// RAM (wideview.ts), in play only. The page panels read the room and the player in status.ts; the
// watcher sends the talk box's letters, frame and colours for the panels (gamestyle.ts).

import type { GameModule } from "../../machine/src/game.ts";
import { landstalker } from "../catalogue/games.ts";
import { lsStyleWatch } from "./gamestyle.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...landstalker,
  wideView,
  watch: lsStyleWatch,
};
