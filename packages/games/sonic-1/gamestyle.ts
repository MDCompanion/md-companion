// Sonic the Hedgehog's look for the second screen ("Second screen theme: Game"): the slanted
// capitals of its level select and sound test, in the colours of Sonic's own palette line, read
// from the player's own ROM.
//
// The game's only whole alphabet is that font: 41 tiles of 8 x 8, one colour (6) on see-through,
// kept uncompressed in the ROM at $5F0 (revision 01) and copied to video memory tiles $680 to $6A8
// on the title screen (the copy matches the ROM byte for byte). Tile n is: the digits 0 to 9, then
// $ - =, two arrows (left out), Y, Z, then A to X. Each letter stands in the tile's bottom six rows;
// the reader lifts it one row so it sits on the panels' baseline. The status display's own lettering
// is sprites with only SCORE TIME RINGS and the lives' name, so it cannot spell the panels.
//
// The colours are Sonic's palette line, kept in the ROM at $2380 and loaded into line 0 in every act
// (the console's line 0 matches it word for word): colour 6 white (the font's colour, and the status
// display's figures), 15 yellow (the status display's labels), 2 the darkest of Sonic's blues, which
// the panels stand on. There is no window frame.
import type { Genesis } from "../../machine/src/genesis.ts";
import type { WatchFeed } from "../../machine/src/game.ts";
import { contrast, gameStyleWatch, readGameStyle } from "../shared/gamestyle.ts";
import type { GameStyleFacts, GameStyleView } from "../shared/gamestyle.ts";

/** Where a Sonic ROM keeps its font and palette line, and how the font's tiles map to characters. */
export interface SonicFont {
  /** ROM address of the font's first tile (code 1). */
  fontAt: number;
  /** One character per tile from the first; "\0" for a tile the panels do not use. */
  codes: string;
  /** ROM address of the 16 palette words the font is drawn in. */
  lineAt: number;
  /** Rows to lift each tile by, so its letters end on the baseline row (the seventh). */
  lift: number;
}

export const SONIC_1_FONT: SonicFont = {
  fontAt: 0x5f0,
  codes: "0123456789" + "$-=\0\0" + "YZ" + "ABCDEFGHIJKLMNOPQRSTUVWX",
  lineAt: 0x2380,
  lift: 1,
};

/** Where the font is laid in the made-up video memory: code c at tile FONT_TILE + c. */
const FONT_TILE = 0x100;
const LINE = 0;

/** The facts for a Sonic font: white (6) letters on see-through, the panels on the darkest blue (2). */
export function sonicStyleFacts(font: SonicFont): GameStyleFacts {
  return {
    fontTile: FONT_TILE,
    lastCode: font.codes.length,
    charOf: (code) => (code >= 1 && code <= font.codes.length && font.codes[code - 1] !== "\0" ? font.codes[code - 1]! : ""),
    textColour: 6,
    backColour: 0,
    // No frame: nine see-through tiles, so the panels' box is the blue they stand on.
    frameTiles: Array.from({ length: 9 }, (_, i) => i),
    frameLine: LINE,
    accents: { yellow: [LINE, 15], blue: [LINE, 2], sky: [LINE, 4] },
    // The panels' blue is checked against the letters by the panel style (`backAccent`).
    accept: (look) => look.back === "#000000" && contrast(look.text, look.back) >= 4.5,
  };
}

export const SONIC_1_STYLE = sonicStyleFacts(SONIC_1_FONT);

/** The ROM's font, lifted, and Sonic's line, laid out as video memory; null when the ROM does not hold both. */
export function sonicFontVdp(rom: Uint8Array, font: SonicFont): { vram: Uint8Array; cram: Uint16Array; reg: Uint8Array } | null {
  const end = font.fontAt + font.codes.length * 32;
  if (rom.length < end || rom.length < font.lineAt + 32) return null;
  const vram = new Uint8Array(0x10000);
  for (let code = 1; code <= font.codes.length; code++) {
    const from = font.fontAt + (code - 1) * 32 + font.lift * 4;
    vram.set(rom.subarray(from, font.fontAt + code * 32), (FONT_TILE + code) * 32);
  }
  const cram = new Uint16Array(64);
  for (let i = 0; i < 16; i++) cram[LINE * 16 + i] = (rom[font.lineAt + 2 * i]! << 8) | rom[font.lineAt + 2 * i + 1]!;
  // See-through behind white, yellow and blue: anything else is another build's bytes.
  if (cram[0] !== 0 || cram[6] !== 0xeee || !cram[15] || !cram[2]) return null;
  return { vram, cram, reg: new Uint8Array(24) };
}

/** Null when this ROM has no such font. */
export function readSonicStyle(rom: Uint8Array, font = SONIC_1_FONT): GameStyleView | null {
  const facts = sonicStyleFacts(font);
  const vdp = sonicFontVdp(rom, font);
  const look = vdp && readGameStyle(facts, vdp);
  return look && facts.accept!(look) ? look : null;
}

export function sonicStyleWatch(font = SONIC_1_FONT) {
  const facts = sonicStyleFacts(font);
  return (machine: Genesis, feed: WatchFeed) => {
    const vdp = sonicFontVdp(machine.rom, font);
    return gameStyleWatch(facts, () => vdp)(machine, feed);
  };
}
