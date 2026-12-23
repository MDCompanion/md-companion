// ToeJam & Earl's look for the second screen ("Second screen theme: Game"): the status bar's
// letters, colours and purple border, read from the console while a level is in play. Nothing of
// the game is stored here.
//
// The status bar is on the window plane (rows 23 to 26 at $D000) all through play, and its font
// stays in video memory from the title screen on: tile $5B4 is a blank, $5B5 to $5CE are the
// letters a to z (one case only: round small capitals with tall ascenders), then question marks
// in four sizes ($5CF to $5D2, the second used), . , ' - ! at $5D3 to $5D7 and the digits 0 to 9
// at $5D8 to $5E1. Each letter is colour 9 of palette line 0 (yellow) on colour 15 (a dark navy);
// colours 4, 6, 7 and 10 are the blends at its rounded edges, kept out of the drawn letter. The
// border is a purple band (colour 13) with orange streaks (colour 5), made of different tiles on
// each side with no mirroring, so its nine tiles are named here.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WatchFeed } from "../../machine/src/game.ts";
import { contrast, gameStyleWatch } from "../shared/gamestyle.ts";
import type { GameStyleFacts } from "../shared/gamestyle.ts";
import { readPlayState } from "./level.ts";

const BLANK = 0x5b4;
const LINE = 0;
// Code c is tile $5B4 + c; "\0" where the tile is not a character the panels use.
const CODES = " abcdefghijklmnopqrstuvwxyz\0?\0\0.,'-!0123456789";

export const TOEJAM_STYLE: GameStyleFacts = {
  fontTile: BLANK,
  lastCode: CODES.length - 1,
  charOf: (code) => (code >= 1 && code < CODES.length && CODES[code] !== "\0" ? CODES[code]! : ""),
  textColour: 9,
  backColour: 15,
  shadowColours: [4, 6, 7, 10],
  // The status bar's border: corners, plain top and bottom bands, a left and a right side, the blank fill.
  frameTiles: [0x596, 0x5b3, 0x597, 0x58f, 0x580, 0x58d, 0x59d, 0x59b, 0x59c],
  frameLine: LINE,
  accents: { purple: [LINE, 13], orange: [LINE, 5] },
  stillLines: [LINE],
  accept: (look) => contrast(look.text, look.back) >= 7,
};

/** The shared watcher, reading only while a level is in play (the menus put black behind the letters). */
export function toejamStyleWatch(machine: Genesis, feed: WatchFeed) {
  return gameStyleWatch(TOEJAM_STYLE, (m) => (readPlayState(m.ram) ? m.vdp : null))(machine, feed);
}
