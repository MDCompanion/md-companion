import type { GameModule } from "../../machine/src/game.ts";
import { theLostVikings } from "../catalogue/games.ts";
import { watch } from "./panels.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...theLostVikings,
  // Only Europe declares six buttons, but both releases read X and Z in play.
  sixButton: true,
  watch,
  wideView,
  rightStick: { left: "X", right: "Z" },
};
