// Warriors of the Eternal Sun's look for the second screen ("Second screen theme: Game"): the
// white capitals of its menus in their wooden frame, read from the running console. Nothing of
// the game is stored here.
//
// The font is in video memory from the start of play: code c is ASCII c at tile $591 + c, so the
// space is tile $5B1 (all back colour) and 'A' is tile $5D2. Only capitals are drawn; codes $61
// and up are pictures. Each letter is colour 15 (white) with a black edge in colour 12 on
// colour 14, the menus' grey-blue, all in palette line 0. The menus' frame is nine unflipped tiles:
// corners $5A9, $5AA, $5AB and $5AC, edges $5A7 (top and bottom) and $5A8 (sides), filled with the
// space; its wood is colours 4 to 7 of line 0. The frame stays in video memory too, so it is read
// as it is (`frameLine`), with no menu open. White on the grey-blue is under 3 to 1 without the
// black edge, which the panels do not draw, so the panels stand on the line's darker slate.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WatchFeed } from "../../machine/src/game.ts";
import { contrast, gameStyleWatch } from "../shared/gamestyle.ts";
import type { GameStyleFacts, GameStyleView } from "../shared/gamestyle.ts";

/** Tile of code 0; code c is tile FONT_TILE + c and ASCII c. */
export const FONT_TILE = 0x591;
const LAST_CODE = 0x5a;
const SPACE = FONT_TILE + 0x20;
/** The palette line of the menus, and the colour numbers of their letters, edge and back. */
export const LINE = 0;
export const WHITE = 15;
export const EDGE = 12;
export const BACK = 14;

export const DD_STYLE: GameStyleFacts = {
  fontTile: FONT_TILE,
  lastCode: LAST_CODE,
  charOf: (code) => (code > 0x20 && code <= LAST_CODE ? String.fromCharCode(code) : ""),
  textColour: WHITE,
  backColour: BACK,
  shadowColours: [EDGE],
  frameTiles: [0x5a9, 0x5a7, 0x5aa, 0x5a8, SPACE, 0x5a8, 0x5ab, 0x5a7, 0x5ac],
  frameLine: LINE,
  // The line's darker slate (13, in the portraits' boxes; the panels' back), the frame's lightest
  // wood (7) and the green of the status page's hit-point gauges (9, tiles $5F3 to $5FB).
  accents: { slate: [LINE, 13], wood: [LINE, 7], green: [LINE, 9] },
  accept: ddLookFits,
};

/** A look worth keeping: white letters on the menus' colour, not a fade's black. */
export function ddLookFits(look: GameStyleView): boolean {
  return look.back !== "#000000" && contrast(look.text, look.back) >= 2;
}

/** The shared watcher on the console's own letters and colours. */
export function ddStyleWatch(machine: Genesis, feed: WatchFeed) {
  return gameStyleWatch(DD_STYLE)(machine, feed);
}
