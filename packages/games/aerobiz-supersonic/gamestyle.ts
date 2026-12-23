// Aerobiz Supersonic's look for "Second screen theme: Game": the facts the shared reader
// (../shared/gamestyle.ts) needs, measured from the cells of the game's message window. Pure.
//
// The small font is ASCII from tile $3E4 (code c is tile $3E4 + c, the code screen.ts reads), one
// colour: 7 of palette line 0 ($CCC, light grey) on colour 0, over the window's inside tile $77E,
// colour 5 of line 0 (black). The message window (the advisor's speeches, every message of a
// turn) is drawn on plane B in line 0 with no mirrored tiles: top $2E1 $2E2 $2E3, both sides $2E4,
// and a bevel under the text $2E6 $2E7 $2EA (a second row under it, $2EB $2EC $2EF, is left out:
// a nine-slice has one row a side). The letters are on plane A.

import type { GameStyleFacts } from "../shared/gamestyle.ts";

/** True for a code whose tile is a letter, digit or mark. Drawn from the font: & is a copyright
 *  sign, < = > and ` are commas, @ is a solid block, [ to _ are empty and { | } are pictures. */
function isLetter(code: number): boolean {
  return code > 0x20 && code <= 0x7a && code !== 0x26 && (code < 0x3c || code > 0x3e) && code !== 0x40 && (code < 0x5b || code > 0x60);
}

export const AERO_STYLE: GameStyleFacts = {
  fontTile: 0x3e4,
  lastCode: 0x7a,
  charOf: (code) => (isLetter(code) ? String.fromCharCode(code) : ""),
  textColour: 7,
  backColour: 5,
  // The letter tiles are see-through (colour 0) where the window's black shows through.
  shadowColours: [0],
  frameTiles: [0x2e1, 0x2e2, 0x2e3, 0x2e4, 0x77e, 0x2e4, 0x2e6, 0x2e7, 0x2ea],
};
