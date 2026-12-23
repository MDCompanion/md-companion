// REV01's item box on plane B. The font follows the print routine at
// $4D98 (ASCII minus space). The font runs through underscore.
import type { GameStyleFacts } from "../shared/gamestyle.ts";

export const BART_STYLE: GameStyleFacts = {
  fontTile: 0,
  lastCode: 63,
  charOf: (code) => (code >= 1 && code <= 63 ? String.fromCharCode(32 + code) : ""),
  textColour: 9,
  backColour: 5,
  frameTiles: [0x6e5, 0x6e6, 0xee5, 0x6e7, 0x6e4, 0xee7, 0x16e5, 0x16e6, 0x1ee5],
};
