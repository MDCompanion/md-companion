// Shadowrun (Sega Genesis): the catalogue line with a live companion and optional Tweaks. Pure.
//
// The companion (host.ts, panels.ts, areamap.ts, companion/) shows the party's status and a map of
// the area from what has been seen. Tweaks (houserules.ts) are ROM patches, off by default. The
// wide view (wideview.ts) draws the area round the console's picture from the game's own grids in
// work RAM (map.ts), with the people the game leaves out of its sprite table (objects.ts).

import type { GameModule } from "../../machine/src/game.ts";
import { shadowrun } from "../catalogue/games.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { shadowrunWatch } from "./screen.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = { ...shadowrun, houseRules: HOUSE_RULES, wideView, watch: shadowrunWatch };
