// Herzog Zwei's look for the second screen ("Second screen theme: Game"), read from video memory by
// the shared reader (../shared/gamestyle.ts).
//
// Measured in a one-player battle on the US/Europe file (buttons only, the order menu open):
// - The font is loaded with the battlefield and stays in video memory. The game's text printer
//   (the routine at $C68) writes code c as tile $6A0 + c in palette line 1, so the order menu's
//   words are on plane A from tile $6A0. Capitals are at their ASCII codes ($41-$5A) and "-" at
//   $5F, in colour 8 with a lit right edge in colour 3. The digits in those colours are not at
//   ASCII: "0" is $40, "1" to "8" are $18 to $1F and "9" is $3F. ASCII $30-$39 hold larger digits
//   in colours 13 and 12 (the menu's prices); $24-$29 a second, smaller set of letters; the other
//   codes arrows, bars and pictures.
// - Palette line 1: colour 8 the letters' cyan ($EE0), 3 their blue edge ($E60), 13 the prices'
//   yellow ($0EE), 0 black behind them (see-through, the battlefield's own black around the menu).
// - The menu's own box has rules above and below and no sides, so the frame is the radar box under
//   it: tiles $5FC (corner, mirrored to the other three), $5FD (top and bottom), $5FE (sides,
//   unflipped on the right), line 1. It shows only while the order menu is open: the look arrives
//   the first time the player opens it, and is kept on the device after that.

import type { GameStyleFacts } from "../shared/gamestyle.ts";

/** The character of a code of the font (see above), or "" for a code the panels cannot use. */
function charOf(code: number): string {
  if (code >= 0x41 && code <= 0x5a) return String.fromCharCode(code);
  if (code >= 0x18 && code <= 0x1f) return String(code - 0x17);
  if (code === 0x40) return "0";
  if (code === 0x3f) return "9";
  return code === 0x5f ? "-" : "";
}

export const HZ_STYLE: GameStyleFacts = {
  fontTile: 0x6a0,
  lastCode: 0x5f,
  charOf,
  textColour: 8,
  backColour: 0,
  edgeColours: [3],
  frameTiles: [0x25fc, 0x25fd, 0x2dfc, 0x2dfe, 0, 0x25fe, 0x35fc, 0x35fd, 0x3dfc],
  accents: { figure: [1, 13], white: [1, 15] },
  // Line 0's colours 2 and 11 change all through a battle; the look's colours are all in line 1.
  stillLines: [1],
};
