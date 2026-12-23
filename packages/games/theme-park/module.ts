// Theme Park: the catalogue line (which gives the id, and with it the settings and saves) with a
// wide view, taps and one Tweak. The panels' Game theme is read by gamestyle.ts.
import type { GameModule } from "../../machine/src/game.ts";
import { themePark } from "../catalogue/games.ts";
import { wideView } from "./wideview.ts";
import { menuInput } from "./touch.ts";
import { fades } from "./houserules.ts";
import { tpStyleWatch } from "./gamestyle.ts";
export const game: GameModule = { ...themePark, wideView, menuInput, houseRules: [fades], watch: tpStyleWatch };
