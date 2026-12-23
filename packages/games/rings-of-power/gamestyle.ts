// Rings of Power's look for the second screen ("Second screen theme: Game"): the black lettering
// of its side menu on the menu's dusty rose stone, read from the running console. Nothing of the
// game is stored here.
//
// The font stays in video memory from the start of play: code c is ASCII c at tile $114 + c, so
// the space is tile $134 (all see-through) and 'A' is tile $155. Each letter is colour 1 on
// see-through 0; the lower case is drawn as small capitals. Codes $7C and up are pictures, not
// letters. The tiles are not kept uncompressed in the ROM, so they are read from the console.
//
// The menu's text is drawn on the window plane in palette line 1 (its headings in line 2, the
// same black), over plane B's stone, whose plain tile is colour 12 of line 1 ($66C, a dusty rose).
// The menu has no box round it: the frame is nine see-through spaces, so the panels' box is the
// stone colour. The bars beside a member in the menu are colours 13 (red) and 6 (blue) of
// line 2, a red bar over a blue one; the panels give the red to health and the blue to power.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WatchFeed } from "../../machine/src/game.ts";
import { contrast, gameStyleWatch } from "../shared/gamestyle.ts";
import type { GameStyleFacts, GameStyleView } from "../shared/gamestyle.ts";

/** Tile of code 0; code c is tile FONT_TILE + c and ASCII c. */
export const FONT_TILE = 0x114;
const LAST_CODE = 0x7a;
const SPACE = FONT_TILE + 0x20;
/** The palette line of the menu's lettering, and the colour of the stone behind it. */
export const LINE = 1;
export const STONE = 12;

export const ROP_STYLE: GameStyleFacts = {
  fontTile: FONT_TILE,
  lastCode: LAST_CODE,
  charOf: (code) => (code > 0x20 && code <= LAST_CODE ? String.fromCharCode(code) : ""),
  textColour: 1,
  backColour: STONE,
  // The letters stand on see-through 0, over the stone.
  shadowColours: [0],
  frameTiles: Array.from({ length: 9 }, () => SPACE),
  frameLine: LINE,
  // The menu bars' red and blue, for the panels' health and power bars.
  accents: { red: [2, 13], blue: [2, 6] },
  accept: ropLookFits,
};

/** A look worth keeping: readable letters on the stone, not a fade's black. */
export function ropLookFits(look: GameStyleView): boolean {
  return look.back !== "#000000" && contrast(look.text, look.back) >= 4.5;
}

export function ropStyleWatch(machine: Genesis, feed: WatchFeed) {
  return gameStyleWatch(ROP_STYLE)(machine, feed);
}
