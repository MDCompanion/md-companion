// Gauntlet IV's look for the second screen ("Second screen theme: Game"): the capitals of the
// status column beside the maze and their colours, read from the console while a maze is in play.
//
// In play the status column is on the window plane (at $D000), and its font stays in video memory
// the whole time: tile $601 is a space (all colour 1), then the digits 0 to 9, punctuation, a
// multiply sign at $621 (left out) and the capitals A to Z at $622 to $63B. Each letter is colour 2
// on colour 1; the level number, "HEALTH" and the other words of the column are drawn in palette
// line 2, white on black. The column draws no boxes: its words stand on the space tile's black, so
// the panels' frame is nine of that tile.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WatchFeed } from "../../machine/src/game.ts";
import { contrast, gameStyleWatch } from "../shared/gamestyle.ts";
import type { GameStyleFacts } from "../shared/gamestyle.ts";
import { inMaze } from "./wideview.ts";

const SPACE = 0x601;
const LINE = 2;
// Code c is tile $601 + c; "" where the tile is not a character the panels use.
const CODES = " 0123456789:;<=>?/!\"#$%&'()*+,-.\0ABCDEFGHIJKLMNOPQRSTUVWXYZ";

export const GAUNTLET_STYLE: GameStyleFacts = {
  fontTile: SPACE,
  lastCode: CODES.length - 1,
  charOf: (code) => (code >= 1 && code < CODES.length && CODES[code] !== "\0" ? CODES[code]! : ""),
  textColour: 2,
  backColour: 1,
  // No boxes: the space tile, all black, nine times in the words' line.
  frameTiles: Array(9).fill(SPACE),
  frameLine: LINE,
  // A grey of the same line, for outlines on the black (the column has no frame to lend them).
  accents: { grey: [LINE, 14] },
  accept: (look) => look.back === "#000000" && contrast(look.text, look.back) >= 4.5,
};

/** The shared watcher, reading only while a maze is in play (the title screens keep other tiles there). */
export function gauntletStyleWatch(machine: Genesis, feed: WatchFeed) {
  return gameStyleWatch(GAUNTLET_STYLE, (m) => (inMaze(m) ? m.vdp : null))(machine, feed);
}
