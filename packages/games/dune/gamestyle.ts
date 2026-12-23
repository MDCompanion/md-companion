// Dune: The Battle for Arrakis's look for the second screen ("Second screen theme: Game"): the white
// capitals of its menus and password page and the sand browns they stand on, read from the player's own
// ROM.
//
// The game never keeps a whole font in video memory: each screen copies in only the letters its
// words use, one tile each in order of use, and recolours their shadow on the way. The font it
// copies from is kept whole and uncompressed in the ROM at $50C34, 32 bytes a tile, code c being
// ASCII c: each letter is colour 8 with a drop shadow in colour 15, on see-through 0. Capitals
// only (the lower-case codes repeat them). The codes for '#', '$', '%', '&', '*', '<' to '>', '?'
// and '@' hold small coloured pictures, not letters, and are left out.
//
// The colours are the palette line at $88214 in the ROM, which the Start menu and the password
// page load as palette line 0: colour 8 white ($EEE), colours 1 to 6 the browns of the menus'
// sandy backdrop from light ($4AC) to dark ($024), 11 yellow ($0EE) and 13 sky blue ($EC4), the
// password box's frame. The menus draw their words straight on the backdrop, so there is no frame.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WatchFeed } from "../../machine/src/game.ts";
import { contrast, gameStyleWatch, readGameStyle, romFontVdp } from "../shared/gamestyle.ts";
import type { GameStyleFacts, GameStyleView } from "../shared/gamestyle.ts";

/** Tile of code 0 in the ROM, and the palette line of the menus' letters. */
export const FONT_AT = 0x50c34;
export const LINE_AT = 0x88214;
const FONT_TILE = 0x600;
const LAST_CODE = 0x5a;
const LINE = 0;
const SKIP = new Set([0x23, 0x24, 0x25, 0x26, 0x2a, 0x3c, 0x3d, 0x3e, 0x3f, 0x40]);

export const DUNE_STYLE: GameStyleFacts = {
  fontTile: FONT_TILE,
  lastCode: LAST_CODE,
  charOf: (code) => (code >= 0x21 && code <= LAST_CODE && !SKIP.has(code) ? String.fromCharCode(code) : ""),
  textColour: 8,
  // The backdrop's deep brown: the game's letters stand on its lighter browns with a black shadow,
  // which the panels do not draw, so they take a dark shade of the same sand.
  backColour: 5,
  shadowColours: [0, 15],
  // No frame: nine see-through tiles, so the panels' box is the brown the letters stand on.
  frameTiles: Array.from({ length: 9 }, (_, i) => 0x100 + i),
  frameLine: LINE,
  // The backdrop's light sand for outlines and headings, the password box's sky blue for figures,
  // and the yellow for what is lit.
  accents: { sand: [LINE, 1], sky: [LINE, 13], yellow: [LINE, 11] },
  accept: (look) => look.back === "#442200" && contrast(look.text, look.back) >= 4.5,
};

/** The ROM's letters and the menus' line laid out as video memory; null when the ROM does not hold both. */
export function duneVdp(rom: Uint8Array): { vram: Uint8Array; cram: Uint16Array; reg: Uint8Array } | null {
  const vdp = romFontVdp(rom, { fontAt: FONT_AT, fontTile: FONT_TILE, lastCode: LAST_CODE, lineAt: LINE_AT, line: LINE });
  // White letters on the deep brown: anything else is another build's bytes.
  if (!vdp || vdp.cram[8] !== 0xeee || vdp.cram[5] !== 0x024) return null;
  return vdp;
}

/** Null when this ROM has no such letters. */
export function readDuneStyle(rom: Uint8Array): GameStyleView | null {
  const vdp = duneVdp(rom);
  const look = vdp && readGameStyle(DUNE_STYLE, vdp);
  return look && DUNE_STYLE.accept!(look) ? look : null;
}

export function duneStyleWatch(machine: Genesis, feed: WatchFeed) {
  const vdp = duneVdp(machine.rom);
  return gameStyleWatch(DUNE_STYLE, () => vdp)(machine, feed);
}
