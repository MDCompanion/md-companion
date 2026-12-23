// Measured on the title menu and the C menu on the first street, outside
// Wyclif and in the first cave. Plane A uses tile $4C0 plus ASCII, with
// gaps among the marks. Colour 4 is a shadow one pixel below the strokes.
import type { GameStyleFacts } from "../shared/gamestyle.ts";

export const SOV_STYLE: GameStyleFacts = {
  fontTile: 0x4c0,
  lastCode: 0x7a,
  charOf(code) {
    const ch = String.fromCharCode(code);
    return /[A-Za-z0-9]/.test(ch) || "!\"'()*+,-./:;?[]_".includes(ch) ? ch : "";
  },
  textColour: 15,
  backColour: 3,
  shadowColours: [4],
  frameTiles: [0x5a0, 0x5a1, 0x5a2, 0x5a3, 0x5a4, 0x5a5, 0x5a6, 0x5a7, 0x5a8],
  accents: { screen: [0, 0], window: [0, 3] },
};
