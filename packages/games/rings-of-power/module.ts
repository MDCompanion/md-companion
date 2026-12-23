// Rings of Power (Sega Genesis): the catalogue line with an explored-map panel and two Tweaks
// added. Pure.
//
// The catalogue line gives the serial EEPROM (EA wiring). The Tweaks (houserules.ts) are ROM
// patches, off by default, that keep the ROM's start-up sum. The companion (host.ts, panels.ts,
// companion/) shows every cell the party has stood on, its place, and gold, health, food and water.
// No wide view (the whole play screen is on the window plane), and a separate button route through
// Mind in bot/mind.ts. The second screen wears the game's look by default (gamestyle.ts,
// companion/panelstyle.ts).

import type { GameModule } from "../../machine/src/game.ts";
import { ringsOfPower } from "../catalogue/games.ts";
import { ropStyleWatch } from "./gamestyle.ts";
import { HOUSE_RULES } from "./houserules.ts";

export const game: GameModule = {
  ...ringsOfPower,
  houseRules: HOUSE_RULES,
  watch: ropStyleWatch,
};
