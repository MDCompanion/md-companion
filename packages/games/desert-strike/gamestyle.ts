// Desert Strike's look for "Second screen theme: Game" (packages/games/shared/gamestyle.ts). The game has no RPG windows; its text is on the pause screen (map,
// Status and Mission pages). Measured there in campaign 1: the font is in video memory at tile
// $5C1 plus a code (1 to 26 capitals, 27 to 36 digits, then a few marks), each letter drawn in
// colour 6 with a lit right edge in 7 and a drop shadow in 8. The labels use palette line 0 (white
// on the boxes' grey-green), the figures line 2 (green), the mission states line 1 (orange) and the
// briefing line 3 (yellow), those three on the black of the screen inside the frame (seen on the
// Status and Mission pages, and in the palette lines of plane A's cells). The boxes behind the labels are plane B
// tiles $A7 to $BD laid out as a nine-slice with a separate tile for each corner (no mirroring).

import type { GameStyleFacts } from "../shared/gamestyle.ts";

const MARKS: Record<number, string> = { 37: "!", 38: "?", 47: ":", 48: "-", 50: ".", 51: ",", 52: "'" };

export const DESERT_STYLE: GameStyleFacts = {
  fontTile: 0x5c1,
  lastCode: 52,
  charOf(code) {
    if (code >= 1 && code <= 26) return String.fromCharCode(64 + code);
    if (code >= 27 && code <= 36) return String(code - 27);
    return MARKS[code] ?? "";
  },
  textColour: 6,
  backColour: 2,
  edgeColours: [7],
  shadowColours: [0, 8],
  frameTiles: [0xa7, 0xa8, 0xa9, 0xaa, 0xbd, 0xab, 0xac, 0xad, 0xb4],
  // The pause screen's own use of colour, the same letter colour number (6) on each palette line:
  // its figures, its page heading and standing order in line 2's green, its mission states in line
  // 1's orange, its briefing in line 3's yellow, all on the black (line 0, colour 5) of its screen.
  // A figure running low is drawn in the yellow, and one nearly out in the orange (pause.ts lowLevels).
  accents: { value: [2, 6], alert: [1, 6], caution: [3, 6], story: [3, 6], screen: [0, 5] },
};
