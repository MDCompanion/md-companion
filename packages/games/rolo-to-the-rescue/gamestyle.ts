// Rolo to the Rescue's look for the second screen ("Second screen theme: Game"): the capitals of its
// opening text screen and their colours, read from the player's own ROM.
//
// The opening screen after the publisher's logo (title, maker, copyright and licence lines) is the
// game's only full page of text. Its font is kept whole and uncompressed in the ROM, code c being
// ASCII c with the space at $27040, and the game copies it to video memory tiles $7B4 ($794 + c)
// for that screen; play reuses those tiles, so the letters are read from the ROM, not video memory.
// Codes $21 to $5A are punctuation, the digits and the capitals A to Z; $40 is a copyright sign and
// is left out. Each letter is white (colour 4) with a grey drop shadow (colour 6) on black (colour 7).
//
// The colours are the four palette lines at $4B7EA in the ROM, loaded into lines 0
// to 3 for that screen: the same letters in white (line 0, the licence line), red (line 1, the
// title), green (line 2, the maker) and blue (line 3, the copyright). There is no window frame: the
// letters stand on black.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WatchFeed } from "../../machine/src/game.ts";
import { contrast, gameStyleWatch, readGameStyle, romFontVdp } from "../shared/gamestyle.ts";
import type { GameStyleFacts, GameStyleView } from "../shared/gamestyle.ts";

/** Tile of code 0 in the ROM (the space, code $20, is at $27040), and the first of the four palette lines. */
export const FONT_AT = 0x27040 - 0x20 * 32;
export const LINES_AT = 0x4b7ea;
const FONT_TILE = 0x794;
const LAST_CODE = 0x5a;
const LINE = 0;

export const ROLO_STYLE: GameStyleFacts = {
  fontTile: FONT_TILE,
  lastCode: LAST_CODE,
  charOf: (code) => (code >= 0x21 && code <= LAST_CODE && code !== 0x40 ? String.fromCharCode(code) : ""),
  textColour: 4,
  backColour: 7,
  // The grey drop shadow is not drawn.
  shadowColours: [6],
  // No frame: nine see-through tiles, so the panels' box is the black the letters stand on.
  frameTiles: Array.from({ length: 9 }, (_, i) => 0x100 + i),
  frameLine: LINE,
  // The shadow's grey, and the same letters' colours on the other three lines.
  accents: { grey: [LINE, 6], red: [1, 4], green: [2, 4], blue: [3, 4] },
  accept: (look) => look.back === "#000000" && contrast(look.text, look.back) >= 4.5,
};

/** The ROM's letters and four lines laid out as video memory; null when the ROM does not hold both. */
export function roloVdp(rom: Uint8Array): { vram: Uint8Array; cram: Uint16Array; reg: Uint8Array } | null {
  const vdp = romFontVdp(rom, { fontAt: FONT_AT, fontTile: FONT_TILE, lastCode: LAST_CODE, lineAt: LINES_AT, line: LINE });
  if (!vdp || rom.length < LINES_AT + 128) return null;
  for (let i = 16; i < 64; i++) vdp.cram[i] = (rom[LINES_AT + 2 * i]! << 8) | rom[LINES_AT + 2 * i + 1]!;
  // Each line: black behind letters that are not black. Anything else is another build's bytes.
  for (let l = 0; l < 4; l++) if (vdp.cram[l * 16 + 7] !== 0 || !vdp.cram[l * 16 + 4]) return null;
  return vdp;
}

/** Null when this ROM has no such letters. */
export function readRoloStyle(rom: Uint8Array): GameStyleView | null {
  const vdp = roloVdp(rom);
  const look = vdp && readGameStyle(ROLO_STYLE, vdp);
  return look && ROLO_STYLE.accept!(look) ? look : null;
}

export function roloStyleWatch(machine: Genesis, feed: WatchFeed) {
  const vdp = roloVdp(machine.rom);
  return gameStyleWatch(ROLO_STYLE, () => vdp)(machine, feed);
}
