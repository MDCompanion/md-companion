// Shining in the Darkness's window look for "Second screen theme: Game"
// (packages/games/shared/gamestyle.ts). Measured in the labyrinth with the menu open (C) and in a
// battle: the window font is at tile 0 plus the code the party's names are kept in (panels.ts
// `decodeName`: $01 to $0A the digits, $25 to $3E the capitals), then marks at $3F to $45. The small
// letters' tiles ($0B to $24) are blank while the windows show: capitals only. Each letter is colour
// 1 of palette line 2, its other pixels colour 0 (see-through). The windows are nine-slices of tiles
// $8D (corner), $8E (top and bottom) and $8F (sides), mirrored by flip bits; their inside is
// see-through too, and the screen shows colour 15 of line 2 there (the blue of every window), so that
// is the back colour. The labyrinth view's own border is another mirrored frame (tiles $150, $160,
// line 3), so the window's tiles are named rather than found. Around the windows the screen is the
// backdrop, colour 0 of line 0 (register 7 is 0): black.

import type { GameStyleFacts } from "../shared/gamestyle.ts";

/** Marks in the window font, by code (drawn as text from video memory). */
const MARKS: Record<number, string> = { 0x3f: "'", 0x40: ",", 0x41: "!", 0x42: "?", 0x43: "-", 0x45: "/" };

export const SITD_STYLE: GameStyleFacts = {
  fontTile: 0,
  lastCode: 0x45,
  charOf(code) {
    if (code >= 0x01 && code <= 0x0a) return String(code - 1);
    if (code >= 0x25 && code <= 0x3e) return String.fromCharCode(65 + code - 0x25);
    return MARKS[code] ?? "";
  },
  textColour: 1,
  backColour: 15,
  shadowColours: [0],
  frameTiles: [0x8d, 0x8e, 0x88d, 0x8f, 0, 0x88f, 0x108d, 0x108e, 0x188d],
  accents: { screen: [0, 0], window: [2, 15] },
};
