// Sonic 3 & Knuckles (the 4 MB locked-on file, Sega Genesis): its catalogue line with a
// wide view added. Pure.
//
// The catalogue still owns identification and save memory. The level layout supplies both the
// margins and the companion's nearby map. No ROM changes. The second screen's Game theme is read
// from the ROM (gamestyle.ts).

import type { GameModule } from "../../machine/src/game.ts";
import { sonic3AndKnuckles } from "../catalogue/games.ts";
import { sonic3kStyleWatch } from "./gamestyle.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...sonic3AndKnuckles,
  // The level drawn beyond the picture from the game's layout, in a one-player act only.
  wideView,
  // The game look for the second screen, read from the ROM (gamestyle.ts).
  watch: sonic3kStyleWatch,
};
