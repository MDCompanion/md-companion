// Aladdin's look for the second screen ("Second screen theme: Game"): the gold capitals of its
// opening and story screens and their colours, read from the player's own ROM. Nothing of the
// game is stored here.
//
// The font is kept whole and uncompressed in the US ROM at $129F00, 32 bytes a tile, and the game
// copies it to video memory tiles $7C0 to $7FA by the fifth frame after power-on: code c is ASCII
// $20 + c (the copy in video memory matches the ROM byte for byte). Codes 1 to $3A are punctuation,
// the digits ($10 to $19) and the capitals A to Z ($21 to $3A); code 3 is a trademark sign, $1C and
// $1E are a second pair of brackets and $20 a copyright sign, so they are left out. Each letter is
// drawn in a four-shade gold ramp, colours 1 to 4 on see-through 0; all four make its shape.
// In play the levels reuse those tiles, so the letters are read from the ROM, not video memory.
//
// The colours are the palette line at $129012 in the ROM: black, then the ramp from bronze (1) to
// pale gold (4). The opening screen loads exactly this line into palette line 2 for its lettering.
// There is no window frame: the letters stand on black.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WatchFeed } from "../../machine/src/game.ts";
import { contrast, gameStyleWatch, readGameStyle, romFontVdp } from "../shared/gamestyle.ts";
import type { GameStyleFacts, GameStyleView } from "../shared/gamestyle.ts";

/** Tile of code 0 (a space) in the ROM, and the palette line of the gold lettering. */
export const FONT_AT = 0x129f00;
export const LINE_AT = 0x129012;
const FONT_TILE = 0x7c0;
const LAST_CODE = 0x3a;
const LINE = 2;
const SKIP = new Set([0x03, 0x1c, 0x1e, 0x20]);

export const ALADDIN_STYLE: GameStyleFacts = {
  fontTile: FONT_TILE,
  lastCode: LAST_CODE,
  charOf: (code) => (code >= 1 && code <= LAST_CODE && !SKIP.has(code) ? String.fromCharCode(0x20 + code) : ""),
  textColour: 4,
  backColour: 0,
  edgeColours: [1, 2, 3],
  // No frame: nine see-through tiles, so the panels' box is the black the letters stand on.
  frameTiles: Array.from({ length: 9 }, (_, i) => 0x100 + i),
  frameLine: LINE,
  // The ramp's middle and darkest shades, for labels and spent marks.
  accents: { sand: [LINE, 2], bronze: [LINE, 1] },
  accept: (look) => look.back === "#000000" && contrast(look.text, look.back) >= 4.5,
};

/** The ROM's letters and gold line laid out as video memory; null when the ROM does not hold both. */
export function aladdinVdp(rom: Uint8Array): { vram: Uint8Array; cram: Uint16Array; reg: Uint8Array } | null {
  const vdp = romFontVdp(rom, { fontAt: FONT_AT, fontTile: FONT_TILE, lastCode: LAST_CODE, lineAt: LINE_AT, line: LINE });
  // Black behind a ramp that is not black: anything else is another build's bytes.
  if (!vdp || vdp.cram[LINE * 16] !== 0 || !vdp.cram[LINE * 16 + 1] || !vdp.cram[LINE * 16 + 4]) return null;
  return vdp;
}

/** Null when this ROM has no such letters. */
export function readAladdinStyle(rom: Uint8Array): GameStyleView | null {
  const vdp = aladdinVdp(rom);
  const look = vdp && readGameStyle(ALADDIN_STYLE, vdp);
  return look && ALADDIN_STYLE.accept!(look) ? look : null;
}

export function aladdinStyleWatch(machine: Genesis, feed: WatchFeed) {
  const vdp = aladdinVdp(machine.rom);
  return gameStyleWatch(ALADDIN_STYLE, () => vdp)(machine, feed);
}
