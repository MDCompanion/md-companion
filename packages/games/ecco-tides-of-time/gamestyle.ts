// Ecco: The Tides of Time's look for "Second screen theme: Game" (packages/games/shared/gamestyle.ts).
//
// Shares Ecco the Dolphin's ASCII capitals-and-digits font at tile $5C0 + (ASCII - $20) in white
// (colour 4) outlined in deep ocean blue (colour 15) on palette line 0 (../ecco-the-dolphin/gamestyle.ts).
// Levels such as Big Water keep the font in video memory during play (white #EEEEEE on twilight
// blue #222244, 13.1 to 1), while Home Bay and the opening bay overwrite those tiles. When live
// video memory does not carry the font (for example on a loaded state in Home Bay), a hidden
// console boots from power-on and swims left from the opening bay to the password/options screen
// (level $FE, frame 1,140), reads the font and deep ocean palette (#EEEEEE on #000044, 16.7 to 1),
// sends the style, and stops.

import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { oceanStyleWatch, ECCO_STYLE, readEccoStyle } from "../ecco-the-dolphin/gamestyle.ts";

export const TIDES_STYLE = ECCO_STYLE;
export const readTidesStyle = readEccoStyle;

/** Button presses from power-on that reach the password/options screen where the $5C0 font loads. */
export const TIDES_BOOT_PRESSES: [number, string][] = [
  [300, ""],
  [8, "Start"],
  [120, ""],
  [8, "Start"],
  [120, ""],
  [8, "Start"],
  [200, ""],
  [600, "Left+B"],
  [200, ""],
];

/**
 * Watches for Ecco: The Tides of Time's look on the live console; if the current level overwrote
 * $5C0 (such as Home Bay), boots a hidden copy from power-on to the password/options screen to
 * read the font and deep ocean palette, then stops.
 */
export function tidesStyleWatch(machine: Genesis, feed: WatchFeed): GameWatch {
  return oceanStyleWatch(machine, feed, 2, TIDES_BOOT_PRESSES);
}
