// Dungeons & Dragons: Warriors of the Eternal Sun (Sega Genesis): the catalogue line with a
// party panel and Tweaks added.
//
// The companion (host.ts, panels.ts, companion/) shows the four characters. Tweaks (houserules.ts)
// are ROM patches, off by default. Overhead scenes use the ROM map. The second screen wears the
// game's look by default (gamestyle.ts, companion/panelstyle.ts).

import type { GameModule } from "../../machine/src/game.ts";
import { ddWarriors } from "../catalogue/games.ts";
import { ddStyleWatch } from "./gamestyle.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { wideView } from "./wideview.ts";
export const game: GameModule = { ...ddWarriors, wideView, houseRules: HOUSE_RULES, watch: ddStyleWatch };
