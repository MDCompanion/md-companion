// Phantasy Star IV's window look for "Second screen theme: Game" (packages/games/shared/gamestyle.ts).
// The window font stays in video memory at tile $680 plus the game's own character code, each letter in
// colour 15 on colour 14 of the window's palette line. The codes are the window charset `letter()` in
// panels.ts decodes, with the digits taken from the font's second set (codes 37 to 46), whose strokes
// are as thick as the letters'.

import type { GameStyleFacts } from "../shared/gamestyle.ts";
import { letter } from "./panels.ts";

/** Marks drawn in the window font that `letter()` leaves out. */
const MARKS: Record<number, string> = { 50: "!", 51: "?", 52: ":", 85: "," };

export const PS4_STYLE: GameStyleFacts = {
  fontTile: 0x680,
  lastCode: 85,
  charOf(code) {
    if (code >= 37 && code <= 46) return String(code - 37);
    if (code >= 27 && code <= 36) return "";
    return MARKS[code] ?? letter(code).trim();
  },
  textColour: 15,
  backColour: 14,
};
