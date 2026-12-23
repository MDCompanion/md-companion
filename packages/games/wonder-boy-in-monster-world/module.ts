// Wonder Boy in Monster World (Sega Genesis): the catalogue line with a wide view, Tweaks and
// panels. Pure.
//
// The catalogue line gives the serial EEPROM. The wide view draws the room beyond the console's
// picture from the layer in work RAM (wideview.ts), in play only. The Tweaks (houserules.ts) are
// off by default. The companion panels are in companion/pagepanels.ts, registered in ../index.ts;
// the watcher (artmap.ts) builds the room's picture for the Map and reads the look for the theme
// (gamestyle.ts). All of it on both builds, US/Europe and Japan (builds.ts).

import type { GameModule } from "../../machine/src/game.ts";
import { monsterWorld } from "../catalogue/games.ts";
import { wideView } from "./wideview.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { watch } from "./artmap.ts";

export const game: GameModule = {
  ...monsterWorld,
  // The room drawn past the picture from the layer, in play only.
  wideView,
  // Hearts never lost, more gold from coins, faster boots, instant text: ROM patches the player
  // chooses; off by default.
  houseRules: HOUSE_RULES,
  // The room's picture for the Map, and the status bar's look for "Second screen theme: Game".
  watch,
};
