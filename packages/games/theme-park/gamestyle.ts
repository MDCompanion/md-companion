// Theme Park's look for the second screen ("Second screen theme: Game"): the white capitals with a
// black drop shadow that the game writes over its park, its icons and its menu pictures, read from
// the player's own ROM.
//
// The font stays in video memory all through play at tile $7A0 (code c is tile $7A0 + c, ASCII,
// capitals only), and the ROM holds the same tiles uncompressed at $10DD20, so the look is read
// from there and reaches the panels a second after power-on or any loaded position. Each letter is
// colour 6 with a drop shadow in colour 1, on see-through 0. Codes '&' and '@' hold a low bar, not
// their marks, and are left out; the tiles past 'Z' are solid blocks and a tick.
//
// The colours are palette line 1, which the game keeps loaded in the park and on its menus: colour 6
// white ($EEE), colour 1 black ($000). The ROM holds that line at $70FB4 (and other copies). The
// words stand straight on the park or a menu's picture, with no box of their own, so there is no
// frame and the panels' back is the shadow's black.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WatchFeed } from "../../machine/src/game.ts";
import { contrast, gameStyleWatch, readGameStyle, romFontVdp } from "../shared/gamestyle.ts";
import type { GameStyleFacts, GameStyleView } from "../shared/gamestyle.ts";

/** Tile of code 0 in the ROM, and the palette line of the letters. */
export const FONT_AT = 0x10dd20;
export const LINE_AT = 0x70fb4;
export const FONT_TILE = 0x7a0;
const LAST_CODE = 0x5a;
const LINE = 1;

export const TP_STYLE: GameStyleFacts = {
  fontTile: FONT_TILE,
  lastCode: LAST_CODE,
  charOf: (code) => (code >= 0x21 && code <= LAST_CODE && code !== 0x26 && code !== 0x40 ? String.fromCharCode(code) : ""),
  textColour: 6,
  // The shadow's black is the back, so the letters' shadow pixels are back and need no drawing.
  backColour: 1,
  shadowColours: [0],
  // No frame: nine see-through tiles, so the panels' box is the black the letters' shadow uses.
  frameTiles: Array.from({ length: 9 }, (_, i) => 0x100 + i),
  frameLine: LINE,
  accept: (look) => look.back === "#000000" && contrast(look.text, look.back) >= 7,
};

/** The ROM's letters and line laid out as video memory; null when the ROM does not hold both. */
export function tpVdp(rom: Uint8Array): { vram: Uint8Array; cram: Uint16Array; reg: Uint8Array } | null {
  const vdp = romFontVdp(rom, { fontAt: FONT_AT, fontTile: FONT_TILE, lastCode: LAST_CODE, lineAt: LINE_AT, line: LINE });
  // White letters with a black shadow: anything else is another build's bytes.
  if (!vdp || vdp.cram[16 + 6] !== 0xeee || vdp.cram[16 + 1] !== 0) return null;
  return vdp;
}

/** Null when this ROM has no such letters. */
export function readTpStyle(rom: Uint8Array): GameStyleView | null {
  const vdp = tpVdp(rom);
  const look = vdp && readGameStyle(TP_STYLE, vdp);
  return look && TP_STYLE.accept!(look) ? look : null;
}

export function tpStyleWatch(machine: Genesis, feed: WatchFeed) {
  const vdp = tpVdp(machine.rom);
  return gameStyleWatch(TP_STYLE, () => vdp)(machine, feed);
}
