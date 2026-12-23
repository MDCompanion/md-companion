// Tiny Toon Adventures' look for the second screen ("Second screen theme: Game"): the white
// outlined capitals of its opening screen, read from the console's own video memory
// while the game runs.
//
// The European cartridge loads the font into video memory tiles $580 to $5AB by about frame 345
// after power-on, and every saved round and the world map keep it there: A to Z at
// $580, then . , ' " and two signs left out (a copyright mark and a small cross), the digits at
// $5A0, then ? and !. The tiles are packed in the ROM (no match as 4-bit or 1-bit tiles), so they
// are read live; no hidden console is needed, since they never leave.
//
// Each letter is a white face (colour 2 of palette line 0) with a black outline below and to the
// right (colour 1) on see-through 0. Line 0 is the same on the opening screen and in every round.
// The opening's screen behind the letters is colour 0 of that line, a sky blue. The panels put the
// white on the outline's black, so the outline needs no drawing; the sky blue is an accent.
// There is no window frame.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WatchFeed } from "../../machine/src/game.ts";
import { contrast, gameStyleWatch } from "../shared/gamestyle.ts";
import type { GameStyleFacts } from "../shared/gamestyle.ts";

const LINE = 0;
/** Code c is tile $57F + c: code 1 is the A at $580. A zero byte marks a code left out. */
const CODES = "\0" + "ABCDEFGHIJKLMNOPQRSTUVWXYZ" + ".,'\"\0\0" + "0123456789" + "?!";

export const TINY_TOON_STYLE: GameStyleFacts = {
  fontTile: 0x57f,
  lastCode: CODES.length - 1,
  charOf: (code) => (code >= 1 && code < CODES.length && CODES[code] !== "\0" ? CODES[code]! : ""),
  textColour: 2,
  // The outline's black is the back, so the outline pixels need no drawing.
  backColour: 1,
  shadowColours: [0],
  // No frame: the blank tile 0 nine times, so the panels' box is the outline's black.
  frameTiles: Array.from({ length: 9 }, () => 0),
  frameLine: LINE,
  // Only the letters' line must hold still (a fade in or out changes it).
  stillLines: [LINE],
  // The opening screen's sky blue behind the letters.
  accents: { sky: [LINE, 0] },
  // White on black only: a fade still under way gives greys and is not the look.
  accept: (look) => look.back === "#000000" && look.text === "#eeeeee" && contrast(look.text, look.back) >= 7,
};

/** The shared watcher on the console's own video memory: the look is sent a second after the font arrives. */
export function tinyToonStyleWatch(machine: Genesis, feed: WatchFeed) {
  return gameStyleWatch(TINY_TOON_STYLE)(machine, feed);
}
