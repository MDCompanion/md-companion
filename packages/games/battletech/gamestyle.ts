// BattleTech's look for the second screen ("Second screen theme: Game"): the green capitals of
// its password page and their colours, read from the player's own ROM.
//
// The font is kept whole and uncompressed in the ROM at $BE460, 32 bytes a tile, the same bytes
// the console holds at video memory tiles $7A0 to $7DF on that page: code c is ASCII $20 + c,
// so $7A0 is a space (all see-through) and the capitals A to Z are codes $21 to $3A. Each letter
// is colour 8 with a one-pixel outline in colour 1, on see-through 0. Capitals only; '@' and the
// two arrows at codes $3E and $3F are left out. The tiles stay in video memory in play, but the
// colours do not, so both are read from the ROM.
//
// The colours are the palette line at $49AFE in the ROM, which the password page loads as palette
// line 3: colour 1 black (the outline and the back), colour 8 green ($4E4), colour 3 white ($EEE).
// The page draws no boxes: the letters stand on black.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WatchFeed } from "../../machine/src/game.ts";
import { contrast, gameStyleWatch, readGameStyle, romFontVdp } from "../shared/gamestyle.ts";
import type { GameStyleFacts, GameStyleView } from "../shared/gamestyle.ts";

/** Tile of code 0 (a space) in the ROM, and the palette line of the green lettering. */
export const FONT_AT = 0xbe460;
export const LINE_AT = 0x49afe;
const FONT_TILE = 0x7a0;
const LAST_CODE = 0x3d;
const LINE = 3;
const SKIP = new Set([0x20]);

export const BATTLETECH_STYLE: GameStyleFacts = {
  fontTile: FONT_TILE,
  lastCode: LAST_CODE,
  charOf: (code) => (code >= 1 && code <= LAST_CODE && !SKIP.has(code) ? String.fromCharCode(0x20 + code) : ""),
  textColour: 8,
  // The outline: black, as the screens behind the letters are.
  backColour: 1,
  shadowColours: [0],
  // No frame: nine see-through tiles, so the panels' box is the black the letters stand on.
  frameTiles: Array.from({ length: 9 }, (_, i) => 0x100 + i),
  frameLine: LINE,
  // The line's white, for headings and the objective under way.
  accents: { white: [LINE, 3] },
  accept: (look) => look.back === "#000000" && contrast(look.text, look.back) >= 4.5,
};

/** The ROM's letters and green line laid out as video memory; null when the ROM does not hold both. */
export function battletechVdp(rom: Uint8Array): { vram: Uint8Array; cram: Uint16Array; reg: Uint8Array } | null {
  const vdp = romFontVdp(rom, { fontAt: FONT_AT, fontTile: FONT_TILE, lastCode: LAST_CODE, lineAt: LINE_AT, line: LINE });
  // Black outline under coloured letters: anything else is another build's bytes.
  if (!vdp || vdp.cram[LINE * 16 + 1] !== 0 || !vdp.cram[LINE * 16 + 8]) return null;
  return vdp;
}

/** Null when this ROM has no such letters. */
export function readBattletechStyle(rom: Uint8Array): GameStyleView | null {
  const vdp = battletechVdp(rom);
  const look = vdp && readGameStyle(BATTLETECH_STYLE, vdp);
  return look && BATTLETECH_STYLE.accept!(look) ? look : null;
}

export function battletechStyleWatch(machine: Genesis, feed: WatchFeed) {
  const vdp = battletechVdp(machine.rom);
  return gameStyleWatch(BATTLETECH_STYLE, () => vdp)(machine, feed);
}
