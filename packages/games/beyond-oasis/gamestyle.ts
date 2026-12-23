// Beyond Oasis's look for the second screen ("Second screen theme: Game"): its letters and its
// colours, read from the player's own ROM while the game runs.
//
// This game keeps no font in video memory: it draws each line of text as it is needed, from 96
// letter tiles (character codes $20 to $7F, the plain character set) that are packed in the ROM
// at $16943C and unpacked by its routine at $3820 (both named in the public disassembly,
// github.com/tylerphotos/beyondoasis-disasm, docs/compression.md and docs/graphics.md). So the
// letters are made by running that routine once on a second machine (a0 the packed font, a1 a
// place in that machine's own work RAM), never by copying them. A letter tile uses three colour
// numbers: 15 the face, 13 the shaded side of each stroke, 14 the outline; 0 is clear.
//
// The builds keep the font and the routine at other addresses (builds.ts; the US ones are named
// here). Four of them draw accented letters in place of some signs: the apostrophe is Í in the
// Spanish font, and is made from the comma there; the semicolon is ï in the French one, so the panels'
// own words use none.
//
// The colours are palette line 0, which the game keeps the same in every room for Ali, the bars
// and its text; its 16 words lie plain in the ROM at $474 (equal to the line in play in three
// rooms). The game writes its menu text straight over the picture, with
// no window and no frame, so the panels have none: white letters on the outline's black, the
// health bar's red, the spirit bar's blue and the bars' gold as the named colours.
//
// Because font and colours both come from the ROM, the look is ready at the first frame, before
// any screen of the game has shown text, and is the same after a loaded state or a power cycle.

import { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { layoutFrame, GAME_STYLE_EVENT, readGameStyle } from "../shared/gamestyle.ts";
import type { GameStyleFacts, GameStyleView } from "../shared/gamestyle.ts";
import { BUILDS, buildOf } from "./builds.ts";

/** The packed font and the routine that unpacks it (US build). */
export const FONT_PACKED = BUILDS[0].font[1];
export const UNPACK_AT = BUILDS[0].unpack;
/** What the unpacked font is: 96 tiles of 32 bytes. */
export const FONT_BYTES = 96 * 32;
/** Palette line 0 as the game sets it in play: 16 words. */
export const PALETTE_AT = BUILDS[0].palette;

/** Where the look is laid out for the shared reader: tiles of a made-up video memory. */
const FONT_TILE = 0x100;
const FRAME_TILE = 0x200;

export const OASIS_STYLE: GameStyleFacts = {
  fontTile: FONT_TILE,
  lastCode: 0x5e,
  // Code c is the character $20 + c: the plain character set, capitals and small letters.
  charOf: (code) => (code >= 1 && code <= 0x5e ? String.fromCharCode(0x20 + code) : ""),
  textColour: 15,
  backColour: 14,
  edgeColours: [13],
  shadowColours: [0],
  // No window in the game: a plain box of the back colour.
  frameTiles: Array.from({ length: 9 }, (_, i) => FRAME_TILE + i),
  accents: { health: [0, 2], spirit: [0, 6], gold: [0, 4] },
};

/** The 96 letter tiles, unpacked by the game's own routine on a second machine; null for another ROM, or when it does not end as it should. */
export function unpackFont(rom: Uint8Array): Uint8Array | null {
  const build = buildOf(rom);
  if (!build || rom.length < build.font[1] + 0x4c4) return null;
  const scratch = new Genesis(rom);
  const cpu = scratch.cpu;
  const to = 0x2fa8;
  cpu.r[8] = build.font[1];
  cpu.r[9] = 0xffff0000 | to;
  // A return address of 0 on a stack of the second machine's own.
  cpu.r[15] = 0xffff0afc | 0;
  cpu.setSR(0x2700);
  cpu.pc = build.unpack;
  for (let steps = 0; cpu.pc !== 0 && steps < 100000 && !cpu.halted; steps++) cpu.step();
  if (cpu.pc !== 0 || (cpu.r[9] & 0xffff) !== to + FONT_BYTES) return null;
  const font = scratch.ram.slice(to, to + FONT_BYTES);
  if (build.version === "Spain") {
    const tile = (char: string) => (char.charCodeAt(0) - 0x20) * 32;
    // The comma's three lines, from the bottom of its tile to the top.
    font.fill(0x11 * OASIS_STYLE.backColour, tile("'"), tile("'") + 32);
    font.copyWithin(tile("'"), tile(",") + 5 * 4, tile(",") + 8 * 4);
  }
  return font;
}

/** The game's look from its ROM, or null when this is none of the six builds. */
export function oasisStyle(rom: Uint8Array): GameStyleView | null {
  const font = unpackFont(rom);
  const palette = buildOf(rom)?.palette;
  if (!font || palette === undefined) return null;
  const cram = new Uint16Array(64);
  for (let i = 0; i < 16; i++) {
    cram[i] = (rom[palette + i * 2] << 8) | rom[palette + i * 2 + 1];
    // A colour word has three levels of 0 to 7 in bits 1-3, 5-7 and 9-11 and nothing else.
    if (cram[i] & 0xf111) return null;
  }
  const vram = new Uint8Array(0x10000);
  vram.set(font, FONT_TILE * 32);
  vram.fill(0x11 * OASIS_STYLE.backColour, FRAME_TILE * 32, (FRAME_TILE + 9) * 32);
  // One box of the nine frame tiles on plane A at $C000 (64 cells a row), palette line 0.
  const reg = new Uint8Array(24);
  reg[2] = 0x30;
  reg[4] = 0x07;
  reg[16] = 0x01;
  layoutFrame(vram, OASIS_STYLE.frameTiles!, 0, 0xc000, 64);
  return readGameStyle(OASIS_STYLE, { vram, cram, reg });
}

/** Sends the look once the game runs, and again after a loaded state or a rewind (it cannot change). */
export function oasisStyleWatch(machine: Genesis, feed: WatchFeed): GameWatch {
  let style: GameStyleView | null | undefined;
  let sent = false;
  return {
    afterFrame() {
      if (sent || feed.holding) return;
      if (style === undefined) style = oasisStyle(machine.rom);
      sent = true;
      if (style) feed.push(GAME_STYLE_EVENT, { ...style });
    },
    reset() {
      sent = false;
    },
  };
}
