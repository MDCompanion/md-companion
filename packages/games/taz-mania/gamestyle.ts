// Taz-Mania's look for the second screen ("Second screen theme: Game"): the capitals of its title
// menu (START GAME, OPTIONS) and their colours, read from the player's own console. Nothing of the
// game is stored here.
//
// The font is ASCII from tile $760: code c is tile $760 + c, so the space is $780 and A is $7A1
// ("START GAME" and "OPTIONS" on plane B of the title spell it). Capitals only: $21 to $5A hold
// punctuation, digits and A to Z; $26 is a solid block and $40 a round blob, so both are left out.
// Each letter is white (colour 12) with a grey right edge (13) on see-through 0, in palette line 1,
// which holds those colours through play. The tiles $780 to $7DF stay in video memory from the
// title through every level seen (the levels change only $7E0 and up), but the ROM holds them
// packed, so they are read from the console with no hidden console. There is no text box: the
// panels stand on the line's black (15), with the space tile as a see-through frame.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WatchFeed } from "../../machine/src/game.ts";
import { contrast, gameStyleWatch } from "../shared/gamestyle.ts";
import type { GameStyleFacts } from "../shared/gamestyle.ts";

export const FONT_TILE = 0x760;
const LAST_CODE = 0x5a;
const SPACE = FONT_TILE + 0x20;
export const LINE = 1;
const SKIP = new Set([0x26, 0x40]);

export const TAZ_STYLE: GameStyleFacts = {
  fontTile: FONT_TILE,
  lastCode: LAST_CODE,
  charOf: (code) => (code > 0x20 && code <= LAST_CODE && !SKIP.has(code) ? String.fromCharCode(code) : ""),
  textColour: 12,
  backColour: 15,
  // The grey right edge and the see-through rest are not drawn.
  shadowColours: [13, 0],
  frameTiles: Array.from({ length: 9 }, () => SPACE),
  frameLine: LINE,
  // Only the letters' line must hold still: the levels' own lines may animate.
  stillLines: [LINE],
  // Taz's fur in the same line: orange for headings, tan for labels; the letters' grey edge for marks.
  accents: { orange: [LINE, 2], tan: [LINE, 1], grey: [LINE, 13] },
  accept: (look) => look.back === "#000000" && contrast(look.text, look.back) >= 15,
};

/** The shared watcher on the console's own video memory. */
export function tazStyleWatch(machine: Genesis, feed: WatchFeed) {
  return gameStyleWatch(TAZ_STYLE)(machine, feed);
}
