import type { GameModule } from "../../machine/src/game.ts";
import { gods } from "../catalogue/games.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { wideView } from "./wideview.ts";
import { panelsWatch as watch } from "./gamestyle.ts";
export const game: GameModule = { ...gods, houseRules: HOUSE_RULES, wideView, watch };
