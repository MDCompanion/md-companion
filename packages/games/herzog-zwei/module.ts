// Herzog Zwei (Sega Genesis, 1989): the catalogue line with a wide view and second-screen panels.
// Pure.
//
// The catalogue line knows the verified US/Europe dump by its hash only: altered copies with the
// same serial play as unknown cartridges. The watch (artmap.ts) builds the whole battlefield's
// picture in the game's art for the Map panel; the panels (companion/pagepanels.ts, registered in
// ../index.ts) read both mechs, the bases and every unit from work RAM (panels.ts). The wide view
// (wideview.ts) draws the battlefield past the picture in a one-player battle, from the same
// layout, with the status strip in the top corners. Taps fly the jet by the pad (menuinput.ts,
// touch.ts); the Map and Buy panels lift, drop and buy the same way. Two Tweaks (houserules.ts),
// player one's side only: starting money and income. The game waits on the sound processor at its
// menus; the player always runs it, and headless tools must too (`sound: true`).

import type { GameModule } from "../../machine/src/game.ts";
import { herzogZwei } from "../catalogue/games.ts";
import { watch } from "./artmap.ts";
import { HOUSE_RULES } from "./houserules.ts";
import { menuInput } from "./menuinput.ts";
import { wideView } from "./wideview.ts";

export const game: GameModule = {
  ...herzogZwei,
  watch,
  wideView,
  menuInput,
  houseRules: HOUSE_RULES,
};
