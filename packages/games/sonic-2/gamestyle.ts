// Sonic the Hedgehog 2's look for the second screen ("Second screen theme: Game"): the capitals of
// its title screen and menus, white with a grey edge and a black shadow, in Sonic's own palette
// line, read from the player's own ROM.
//
// The font is packed (Nemesis, shared/nemesis.ts) at $7C43A in the ROM (revision 01): 88 tiles, of which the
// first 40 are 0 to 9, a star and a copyright sign (left out), a colon, a full stop, then A to Z. The
// title screen unpacks them to video memory tiles $680 on (the copy matches the unpacked bytes). Each
// letter is colour 6 with a few pixels of 7 in rows 1 to 6, and a shadow of colour 1 in row 7 that is
// not drawn, so no lift is needed. The status display's lettering is sprites holding only SCORE TIME
// RINGS and the lives' name.
//
// The colours are Sonic's palette line at $29E2 (the palette table's entry at $279A loads it into
// line 0 in every act; the console's line 0 matches it word for word in every dry act): 6 white, 7
// grey, 2 the darkest of Sonic's blues, which the panels stand on. The status display's labels are
// yellow, colour 12 of the level's line 1: Emerald Hill's, at $2A22 (entry $27A2), gives it.
// There is no window frame. The facts are Sonic the Hedgehog's (../sonic-1/gamestyle.ts) with these
// colours.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WatchFeed } from "../../machine/src/game.ts";
import { gameStyleWatch, readGameStyle, romFontVdp } from "../shared/gamestyle.ts";
import type { GameStyleFacts, GameStyleView } from "../shared/gamestyle.ts";
import { sonicStyleFacts, type SonicFont } from "../sonic-1/gamestyle.ts";
import { unpackNemesis as nemesis } from "../shared/nemesis.ts";

/** `fontAt` is where the packed font starts; `lineAt` Sonic's line. */
export const SONIC_2_FONT: SonicFont = {
  fontAt: 0x7c43a,
  codes: "0123456789" + "\0\0:." + "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  lineAt: 0x29e2,
  lift: 0,
};
/** Emerald Hill's palette, loaded from line 1: its word 12 is the status display's yellow. */
export const HILL_LINE_AT = 0x2a22;

export const SONIC_2_STYLE: GameStyleFacts = {
  ...sonicStyleFacts(SONIC_2_FONT),
  // The letters' grey edge is drawn; their black shadow is not.
  edgeColours: [7],
  shadowColours: [1],
  accents: { yellow: [1, 12], blue: [0, 2], sky: [0, 4] },
};

const word = (rom: Uint8Array, at: number) => (rom[at]! << 8) | rom[at + 1]!;

/** The unpacked font, Sonic's line and the yellow, laid out as video memory; null when the ROM does not hold all three. */
export function sonic2FontVdp(rom: Uint8Array): { vram: Uint8Array; cram: Uint16Array; reg: Uint8Array } | null {
  const size = SONIC_2_FONT.codes.length * 32;
  const font = rom.length >= HILL_LINE_AT + 32 ? nemesis(rom, SONIC_2_FONT.fontAt, 128) : null;
  if (!font || font.length < size) return null;
  // Code 0 a blank tile, then the font, then Sonic's line, as romFontVdp lays them out.
  const bytes = new Uint8Array(32 + size + 32);
  bytes.set(font.subarray(0, size), 32);
  bytes.set(rom.subarray(SONIC_2_FONT.lineAt, SONIC_2_FONT.lineAt + 32), 32 + size);
  const { fontTile, lastCode } = SONIC_2_STYLE;
  const vdp = romFontVdp(bytes, { fontAt: 0, fontTile, lastCode, lineAt: 32 + size, line: 0 })!;
  vdp.cram[16 + 12] = word(rom, HILL_LINE_AT + 24);
  // See-through behind white, yellow and blue: anything else is another build's bytes.
  if (vdp.cram[0] !== 0 || vdp.cram[6] !== 0xeee || !vdp.cram[2] || !vdp.cram[28]) return null;
  return vdp;
}

/** Null when this ROM has no such font. */
export function readSonic2Style(rom: Uint8Array): GameStyleView | null {
  const vdp = sonic2FontVdp(rom);
  const look = vdp && readGameStyle(SONIC_2_STYLE, vdp);
  return look && SONIC_2_STYLE.accept!(look) ? look : null;
}

export function sonic2StyleWatch() {
  return (machine: Genesis, feed: WatchFeed) => {
    const vdp = sonic2FontVdp(machine.rom);
    return gameStyleWatch(SONIC_2_STYLE, () => vdp)(machine, feed);
  };
}
