// QuackShot's look for the second screen ("Second screen theme: Game"): the capitals of its status
// bar and of the plane's map, and their colours, read from the player's own console. Nothing of the
// game is stored here.
//
// The font stays in video memory from the plane's map through play (the same bytes in every saved
// landing and on the map): tile 0 is blank, tiles 1 to 10 the digits, $0B to $23 the capitals A to Z
// with no O of their own (the game writes the digit 0 for it; drawn, the tiles run N at $18, P at $19,
// Q at $1A, and "DUCKBURG" on the map has its R at $1B), then ? ! . , two kinds of quotation mark, - : ; and an apostrophe at $2D. It is
// packed in the ROM, so it is read from the console, not the ROM; the reader lays the digit 0 in
// once more after the apostrophe as the O, in a copy of the font's tiles. Each
// letter is drawn in palette line 0 in three bands (colour 2 at the top, 5 in the middle, 1 at the
// bottom) with colour 14 as its drop shadow, on colour 15. The map's place name stands in a box of
// mirrored tiles ($35 a corner, $36 the top, $37 the side, $3B the fill), which stays in video
// memory in play too, so the frame is named and read without the box on screen.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WatchFeed } from "../../machine/src/game.ts";
import { contrast, gameStyleWatch } from "../shared/gamestyle.ts";
import type { GameStyleFacts } from "../shared/gamestyle.ts";
import { MAIN_STATE } from "./wideview.ts";

const LINE = 0;
// Code c is tile c; "" where the tile is not a character the panels use (the second quotation mark).
// The last code, after the apostrophe, is the digit 0's tile laid in again as the O.
const CODES = "\0" + "0123456789" + "ABCDEFGHIJKLMNPQRSTUVWXYZ" + "?!.,\"\0-:;'" + "O";
const O_CODE = CODES.length - 1;
/** Tiles read: the font, the O and the frame's ($35 to $3B). */
const TILES = 0x3c;
const H = 0x800;
const V = 0x1000;

export const QUACKSHOT_STYLE: GameStyleFacts = {
  fontTile: 0,
  lastCode: CODES.length - 1,
  charOf: (code) => (code >= 1 && code < CODES.length && CODES[code] !== "\0" ? CODES[code]! : ""),
  textColour: 1,
  backColour: 15,
  // The letters' green top and gold middle; the dark blue shadow is not drawn.
  edgeColours: [2, 5],
  shadowColours: [14],
  // The place name's box on the plane's map: corners and edges mirrored, as laid out there.
  frameTiles: [0x35, 0x36, 0x35 | H, 0x37, 0x3b, 0x37 | H, 0x35 | V, 0x36 | V, 0x35 | H | V],
  frameLine: LINE,
  // Only the letters' line must hold still before a read.
  stillLines: [LINE],
  accents: { green: [LINE, 2], gold: [LINE, 5], shadow: [LINE, 14] },
  accept: (look) => look.back === "#222222" && contrast(look.text, look.back) >= 4.5,
};

/** The plane's map (2) and play (5): the font is resident; the title and the opening keep other tiles there. */
const shown = (m: Genesis) => {
  const state = ((m.ram[MAIN_STATE]! << 8) | m.ram[MAIN_STATE + 1]!) & 0x7fff;
  return state === 2 || state === 5;
};

/** The console's font and frame tiles, with the digit 0 laid in again as the O (the tile there is a blank the font does not use). */
export function quackShotVdp(vdp: { vram: Uint8Array; cram: Uint16Array; reg: Uint8Array }, into = new Uint8Array(TILES * 32)) {
  into.set(vdp.vram.subarray(0, TILES * 32));
  into.copyWithin(O_CODE * 32, 32, 64);
  return { vram: into, cram: vdp.cram, reg: vdp.reg };
}

/** The shared watcher, reading the console's own video memory on the map and in play. */
export function quackShotStyleWatch(machine: Genesis, feed: WatchFeed) {
  const tiles = new Uint8Array(TILES * 32);
  return gameStyleWatch(QUACKSHOT_STYLE, (m) => (shown(m) ? quackShotVdp(m.vdp, tiles) : null))(machine, feed);
}
