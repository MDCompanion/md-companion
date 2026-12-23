// Wonder Boy in Monster World's look for the second screen ("Second screen theme: Game"), read
// from video memory by the shared reader (../shared/gamestyle.ts).
//
// Measured in play on the US/Europe file (buttons only, the status bar in every room):
// - The font is plain ASCII at tile 0: code c is tile c (the bar's "GOLD" is tiles $47 $4F $4C
//   $44, its digits $30 on). Letters, digits and marks from $21 to $7A are drawn in colour 15 on
//   colour 1 and nothing else; $3C, $3E, $5C-$60 and $7C-$7F hold other pictures.
// - Palette line 0 holds white (15, $EEE), black (1, $000) and the hearts' reds (10 $006, 11 $00C);
//   line 1's colour 15 ($0EE) is the yellow of the bar's "GOLD".
// - The bar's message box (the empty box under the hearts) is a thin round-cornered frame of
//   tiles $78F (corner, mirrored to the other three), $7B6 (top and bottom), $78E (sides), on the
//   window plane in line 0, filled with the space tile. The bar's outer copper frame has a corner
//   two tiles wide, which a nine-slice cannot hold, so the message box is the frame used.
// The bar is there in every room in play, so the look arrives on the first second of play.
//
// The Japanese build has the same bar, colours and frame, but its font holds no small letters: other
// pictures lie at $61-$7A. There the capitals are sent in their places. The things' Japanese names
// are drawn in the device's own font.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { base64ToBytes, bytesToBase64 } from "../shared/artmap.ts";
import { gameStyleWatch } from "../shared/gamestyle.ts";
import type { GameStyleFacts } from "../shared/gamestyle.ts";
import { buildOf } from "./builds.ts";

/** True for a code whose tile is a letter, digit or mark of the font (see above). */
function isLetter(code: number): boolean {
  return code >= 0x21 && code <= 0x7a && code !== 0x3c && code !== 0x3e && (code < 0x5c || code > 0x60);
}

export const WB_STYLE: GameStyleFacts = {
  fontTile: 0,
  lastCode: 0x7a,
  charOf: (code) => (isLetter(code) ? String.fromCharCode(code) : ""),
  textColour: 15,
  backColour: 1,
  frameTiles: [0x878f, 0x87b6, 0x8f8f, 0x878e, 0x8020, 0x8f8e, 0x978f, 0x97b6, 0x9f8f],
  accents: { heart: [0, 11], gold: [1, 15] },
};

const isSmall = (code: number) => code >= 0x61 && code <= 0x7a;

/** The Japanese build's font: the small letters are not read. */
export const WB_CAPITALS: GameStyleFacts = { ...WB_STYLE, charOf: (code) => (isSmall(code) ? "" : WB_STYLE.charOf(code)) };

/** A look's letters with the capitals in the small letters' places too. */
export function capitalsForSmall(glyphs: string): string {
  const bytes = base64ToBytes(glyphs);
  if (!bytes) return glyphs;
  // Eight rows a letter, from code 1.
  bytes.copyWithin((0x61 - 1) * 8, (0x41 - 1) * 8, 0x5a * 8);
  return bytesToBase64(bytes);
}

/** Sends the look of whichever build is running. */
export function styleWatch(machine: Genesis, sink: WatchFeed): GameWatch {
  if (buildOf(machine.rom)?.text !== "kana") return gameStyleWatch(WB_STYLE)(machine, sink);
  return gameStyleWatch(WB_CAPITALS)(machine, {
    push: (kind, fields, data) => sink.push(kind, fields.glyphs ? { ...fields, glyphs: capitalsForSmall(fields.glyphs) } : fields, data),
    get holding() {
      return sink.holding;
    },
  });
}
