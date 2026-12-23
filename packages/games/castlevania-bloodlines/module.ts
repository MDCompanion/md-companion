// Castlevania: Bloodlines (Sega Genesis): the catalogue line with a wide view and Tweaks.
//
// The wide view continues the scroll planes sideways as far as the game keeps them true, in play
// only (wideview.ts); the Tweaks (houserules.ts) are ROM patches, each keeping the ROM's power-on
// sum. The status panel is registered in ../index.ts.

import type { GameModule } from "../../machine/src/game.ts";
import { castlevaniaBloodlines } from "../catalogue/games.ts";
import { HOUSE_RULES, SHORT_OPENING } from "./houserules.ts";
import { watch } from "./gamestyle.ts";
import { hasSpriteLayout } from "./sprites.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...castlevaniaBloodlines,
  wideView(machine) {
    if (hasSpriteLayout(machine.rom)) return wideView(machine);
    return { viewWidth: 320, viewHeight: 224, panelsAtEdges: true, forceConsole: false, scene: "other layout", beforeFrame: () => false };
  },
  watch,
  houseRules: [...HOUSE_RULES, SHORT_OPENING],
};
