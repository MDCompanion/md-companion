// Starflight's look for "Second screen theme: Game" (packages/games/shared/gamestyle.ts). Measured on the saved positions in flight, in a fight and on a
// planet: the game prints text as plane B tiles at a font base it keeps in three RAM words
// (menus.ts fontBase: $201 in flight, $556 in the starport), glyph 1 to 10 the digits, 11 to 36
// the capitals, then marks named by the ROM's own table (core/screen/text.ts findFont). Letters are
// colour 2 on colour 1 of palette line 3 (white on blue in flight). Every box is one corner
// (glyph $25), one top edge ($26) and one side ($27) mirrored with the flip bits, filled with the
// blank glyph 0: the coordinates box in flight and on a planet is always on screen, the message box
// while a message shows.

import type { GameStyleFacts } from "../shared/gamestyle.ts";

/** Marks the font holds (the ROM's table; $3A is drawn as an apostrophe). Other codes are symbols or not drawn. */
const MARKS: Record<number, string> = {
  0x28: "!",
  0x29: "+",
  0x2a: "=",
  0x2b: "-",
  0x2c: ":",
  0x2d: "?",
  0x2e: "%",
  0x2f: "#",
  0x32: ".",
  0x33: ",",
  0x38: "(",
  0x39: ")",
  0x3a: "'",
  0x3b: ";",
};

const CORNER = 0x25;
const EDGE = 0x26;
const SIDE = 0x27;
const H = 0x800;
const V = 0x1000;

/** The style facts for a font whose glyph 0 is video-memory tile `font`. */
export function starflightStyle(font: number): GameStyleFacts {
  return {
    fontTile: font,
    lastCode: 0x3b,
    charOf(code) {
      if (code >= 1 && code <= 10) return String(code - 1);
      if (code >= 11 && code <= 36) return String.fromCharCode(54 + code);
      return MARKS[code] ?? "";
    },
    textColour: 2,
    backColour: 1,
    // The screen around the boxes: the backdrop (VDP register 7 points at line 0 colour 0, black, in
    // flight, on a planet, in hyperspace, in a fight and in the starport). The panels sit on it.
    // The boxes' own back (line 3 colour 1, blue in flight) colours the panels' one main button.
    accents: { screen: [0, 0], box: [3, 1] },
    // The left side is the side tile flipped across; the right corners and the bottom are flipped too.
    frameTiles: [
      font + CORNER,
      font + EDGE,
      font + CORNER + H,
      font + SIDE + H,
      font,
      font + SIDE,
      font + CORNER + V,
      font + EDGE + V,
      font + CORNER + H + V,
    ],
  };
}

/** The facts at the flight screens' font base, for what does not depend on where the font is (letters, guide page). */
export const STARFLIGHT_STYLE = starflightStyle(0x201);
