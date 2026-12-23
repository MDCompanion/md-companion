// Sonic 3 & Knuckles' look for the second screen ("Second screen theme: Game"): the capitals of its
// sound test menu, white with a grey lit edge, on that menu's blue, read from the player's own ROM.
//
// The status display's lettering is sprites that spell only its own labels, so the panels take the
// sound test's font: 40 tiles of 8 x 8, the digits 0 to 9, * (c) : . and A to Z, colour 6 (white)
// with 7 (grey) inside the strokes and a drop shadow in 1 (black). It is packed (Nemesis) at $CA5E0
// in the 4 MB locked-on ROM, 88 tiles of which the font is the first 40, the same bytes again at
// $2C3200; the sound test unpacks it to video memory tiles $10 to $37 (byte for byte the same).
// Its colours are the menu's palette line at $A8A7C, which the sound test loads into line 0: colour 0
// is the menu's blue backdrop, the panels' back. The letters stand in rows 1 to 6 with the shadow in
// row 7, so they sit on the panels' baseline unmoved. There is no window frame.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WatchFeed } from "../../machine/src/game.ts";
import { contrast, gameStyleWatch, readGameStyle } from "../shared/gamestyle.ts";
import type { GameStyleFacts, GameStyleView } from "../shared/gamestyle.ts";
import { unpackNemesis } from "../shared/nemesis.ts";

/** ROM addresses of the packed font and of its palette line (the locked-on ROM). */
export const FONT_AT = 0xca5e0;
export const LINE_AT = 0xa8a7c;
/** Tiles in the packed block, and the font's characters from its first tile; "\0" for one the panels do not use. */
const PACKED_TILES = 88;
const CODES = "0123456789" + "*\0:." + "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** Where the font is laid in the made-up video memory: code c at tile FONT_TILE + c. */
const FONT_TILE = 0x100;
const LINE = 0;

export const SONIC_3K_STYLE: GameStyleFacts = {
  fontTile: FONT_TILE,
  lastCode: CODES.length,
  charOf: (code) => (code >= 1 && code <= CODES.length && CODES[code - 1] !== "\0" ? CODES[code - 1]! : ""),
  textColour: 6,
  edgeColours: [7],
  shadowColours: [1],
  backColour: 0,
  // No frame: nine see-through tiles, so the panels' box is the blue they stand on.
  frameTiles: Array.from({ length: 9 }, (_, i) => i),
  frameLine: LINE,
  accents: { gold: [LINE, 14], sky: [LINE, 4], orange: [LINE, 15] },
  accept: (look) => look.text === "#eeeeee" && contrast(look.text, look.back) >= 4.5,
};

/** The ROM's font unpacked, and the menu's line, laid out as video memory; null when the ROM does not hold both. */
export function sonic3kFontVdp(rom: Uint8Array): { vram: Uint8Array; cram: Uint16Array; reg: Uint8Array } | null {
  if (rom.length < LINE_AT + 32 || rom.length < FONT_AT + 2 || ((rom[FONT_AT]! << 8) | rom[FONT_AT + 1]!) !== PACKED_TILES) return null;
  const tiles = unpackNemesis(rom, FONT_AT);
  if (!tiles) return null;
  const vram = new Uint8Array(0x10000);
  vram.set(tiles.subarray(0, CODES.length * 32), (FONT_TILE + 1) * 32);
  const cram = new Uint16Array(64);
  for (let i = 0; i < 16; i++) cram[LINE * 16 + i] = (rom[LINE_AT + 2 * i]! << 8) | rom[LINE_AT + 2 * i + 1]!;
  // Black shadow, white letters, grey edge: anything else is another build's bytes.
  if (cram[1] !== 0 || cram[6] !== 0xeee || cram[7] !== 0xaaa) return null;
  return { vram, cram, reg: new Uint8Array(24) };
}

/** Null when this ROM has no such font. */
export function readSonic3kStyle(rom: Uint8Array): GameStyleView | null {
  const vdp = sonic3kFontVdp(rom);
  const look = vdp && readGameStyle(SONIC_3K_STYLE, vdp);
  return look && SONIC_3K_STYLE.accept!(look) ? look : null;
}

export function sonic3kStyleWatch(machine: Genesis, feed: WatchFeed) {
  const vdp = sonic3kFontVdp(machine.rom);
  return gameStyleWatch(SONIC_3K_STYLE, () => vdp)(machine, feed);
}
