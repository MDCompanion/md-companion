// Sword of Vermilion (Sega Genesis, 1989): the catalogue line with an automap, a party panel and
// three Tweaks. Pure.
//
// The catalogue line gives the 8 KB battery save. The Tweaks (houserules.ts) are ROM patches, off
// by default. The panels (companion/pagepanels.ts, registered in ../index.ts) draw the world from
// the ROM (world.ts) and the hero from work RAM (panels.ts). No wide view (first-person overworld
// and caves). The opening route is in bot/.

import type { GameModule } from "../../machine/src/game.ts";
import { swordOfVermilion } from "../catalogue/games.ts";
import { gameStyleWatch } from "../shared/gamestyle.ts";
import { SOV_STYLE } from "./gamestyle.ts";
import { HOUSE_RULES } from "./houserules.ts";

export const game: GameModule = {
  ...swordOfVermilion,
  houseRules: HOUSE_RULES,
  watch: gameStyleWatch(SOV_STYLE),
};
