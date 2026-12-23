// Phantasy Star II's window look for "Second screen theme: Game" (packages/games/shared/gamestyle.ts).
// The window font is at tile $500 plus the code the party's names are kept in (panels.ts `letter`: $26
// a space, $27 to
// $40 the capitals), followed by the small letters ($41 to $5A), marks, and the digits ($97 to
// $A0). Each letter is colour 1 on colour 11 of the window's palette line. The windows are boxes of
// different tiles with no flip bits ($5B8 to $5BF), filled with the space.

import type { GameStyleFacts } from "../shared/gamestyle.ts";

/** Marks in the window font, by code (drawn as text from video memory). */
const MARKS: Record<number, string> = { 0x5b: ",", 0x5c: ".", 0x5d: ";", 0x5e: '"', 0x5f: "?", 0x60: "!", 0x61: "'", 0x64: "/", 0x96: "-" };

export const PS2_STYLE: GameStyleFacts = {
  fontTile: 0x500,
  lastCode: 0xa0,
  charOf(code) {
    if (code >= 0x27 && code <= 0x40) return String.fromCharCode(65 + code - 0x27);
    if (code >= 0x41 && code <= 0x5a) return String.fromCharCode(97 + code - 0x41);
    if (code >= 0x97) return String(code - 0x97);
    return MARKS[code] ?? "";
  },
  textColour: 1,
  backColour: 11,
  frameTiles: [0x5b8, 0x5b9, 0x5ba, 0x5bb, 0x526, 0x5bc, 0x5bd, 0x5be, 0x5bf],
};
