// Shining Force's window look for "Second screen theme: Game" (packages/games/shared/gamestyle.ts).
//
// The game keeps its upper- and lower-case 8 x 8 window font, its golden-rimmed frame and palette
// line 2 in video memory in Guardiana and in battle, whether or not a window is open (read on the
// running game from saved states in town, in the castle and at the first battle):
//   - Tile c holds ASCII character c: digits at $030-$039, capitals at $041-$05A, lower case at
//     $061-$07A, white (colour 1, #EEEEEE) on royal blue (colour 13, #002288, contrast 11.4 to 1).
//     A few punctuation slots hold small pictures instead ($024, $03B, $03C, $03E, $05B-$05E) and
//     are left out.
//   - Window frame: mirrored corner $080, top and bottom $081, sides $090 and the blue fill $020,
//     on palette line 2 (black outline 14, bronze 12, gold 11, white 1, blue 13).

import { contrast, isBlueBack } from "../shared/gamestyle.ts";
import type { GameStyleFacts, GameStyleView } from "../shared/gamestyle.ts";

export const FILL_TILE = 0x020;
export const FRAME_CORNER = 0x080;
export const FRAME_TOP = 0x081;
export const FRAME_SIDE = 0x090;

/** Codes whose tile is a small picture rather than the character. */
const PICTURES = new Set([0x24, 0x3b, 0x3c, 0x3e, 0x5b, 0x5c, 0x5d, 0x5e, 0x60]);

function charOf(code: number): string {
  if (code < 0x21 || code > 0x7a || PICTURES.has(code)) return "";
  return String.fromCharCode(code);
}

export const SF_STYLE: GameStyleFacts = {
  fontTile: 0,
  lastCode: 0x7a,
  charOf,
  textColour: 1,
  backColour: 13,
  frameTiles: [
    FRAME_CORNER,
    FRAME_TOP,
    FRAME_CORNER | 0x800,
    FRAME_SIDE,
    FILL_TILE,
    FRAME_SIDE | 0x800,
    FRAME_CORNER | 0x1000,
    FRAME_TOP | 0x1000,
    FRAME_CORNER | 0x1800,
  ],
  frameLine: 2,
  // Line 2 is the windows' line; the others change with the map and in a fight.
  stillLines: [2],
  accept: (look) => sfLookFits(look),
  accents: {
    gold: [2, 11],
    bronze: [2, 12],
    peach: [2, 8],
    black: [2, 14],
  },
};

/** The look is the game's own: blue windows and readable letters (a fade or a boot logo is not). */
export function sfLookFits(look: GameStyleView): boolean {
  return isBlueBack(look.back) && contrast(look.text, look.back) >= 4.5;
}
