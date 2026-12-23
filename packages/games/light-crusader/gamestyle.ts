// Light Crusader's look for the second screen ("Second screen theme: Game"): the white capitals of
// its menu screen on the blue of the status strip, inside the strip's red and gold bevel, all read
// from the console while the game runs.
//
// The font stays in video memory all through play (the menu opened by Start draws with it), one
// tile a character on palette line 0: tiles $7D4 to $7DD hold the digits 0 to 9, $7DE to $7F7 the
// capitals A to Z, then '.', ',', '!', '?', a raised dot (left out), ':', '"' and an apostrophe at
// $7FF. Each letter is colour 1 on see-through 0. Capitals only.
//
// The frame is the status strip at the top of the play screen (window plane, palette line 0): tile
// $6C0 its corners and joins, $6C1 the top edge (a red, orange and gold bevel over a black line),
// $6C2 the sides (gold), $6C3 the fill (colour 8, dark blue) and $6C5 the bottom (red). The game
// lays the same tiles unmirrored at both ends, so they are named here as laid out.
//
// Line 0's colours 1 to 9 held still in every room measured (white $EEE, gold $0EE, orange $08E,
// red $00C, the life orbs' sky $EC6, dark blue $600); colours 10 to 14 change from room to room
// and are not used.

import { contrast, gameStyleWatch, isBlueBack } from "../shared/gamestyle.ts";
import type { GameStyleFacts, GameStyleView } from "../shared/gamestyle.ts";
import { inPlay } from "./panels.ts";

/** Tile before the digit 0: code 1 is "0" at tile $7D4. */
const FONT_TILE = 0x7d3;
const LAST_CODE = 0x2c;
const PUNCTUATION = ".,!?\u0000:\"'";

export const LC_STYLE: GameStyleFacts = {
  fontTile: FONT_TILE,
  lastCode: LAST_CODE,
  charOf(code) {
    if (code >= 1 && code <= 10) return String.fromCharCode(0x2f + code);
    if (code >= 11 && code <= 36) return String.fromCharCode(0x36 + code);
    const p = PUNCTUATION[code - 37];
    return p && p !== "\u0000" ? p : "";
  },
  textColour: 1,
  // The strip's dark blue fill, which the letters are set on in the panels.
  backColour: 8,
  shadowColours: [0],
  frameTiles: [0x6c0, 0x6c1, 0x6c0, 0x6c2, 0x6c3, 0x6c2, 0x6c5, 0x6c5, 0x6c5],
  frameLine: 0,
  // The strip's bevel (gold, orange, red) and the life orbs' sky blue.
  accents: { gold: [0, 2], orange: [0, 3], red: [0, 4], sky: [0, 5] },
  // Line 0's colours 10 to 14 change with the room; the rest of the screen fades on every door.
  stillLines: [0],
  accept: (look) => lcLookFits(look),
};

/** White letters on the strip's dark blue: anything else is a fade or a screen before play. */
export function lcLookFits(look: GameStyleView): boolean {
  return isBlueBack(look.back) && contrast(look.text, look.back) >= 4.5;
}

/**
 * The shared watcher, reading only in play: a screen before play holds other tiles in the font's
 * or the strip's place, and would send another look first.
 */
export const lcStyleWatch = gameStyleWatch(LC_STYLE, (machine) => (inPlay(machine.ram) ? machine.vdp : null));
