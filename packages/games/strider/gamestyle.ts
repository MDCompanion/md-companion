// Strider's look for the second screen ("Second screen theme: Game"): the orange capitals of the
// status bar above play and their colours, read from the console while a stage is in play.
//
// In play the status bar is on the window plane, and its 32 tiles stay in video memory at $680 to
// $69F the whole time (the title screen holds the same 32 at $400): the digits 0 to 9, a dash, a
// colon, the capitals T I M E P A U S H R B N, a picture of the hero and four pieces of the health
// bar ($698 to $69C, left out), then C D F. The game has no other letters: it writes O as the zero
// ("TOP", "SCORE", "BUTTON"). Each letter is a one-pixel stroke in colour 12 (light orange) with a
// drop shadow in colour 10 (dark red) on the pixels below and below-right of it, on colour 15
// (dark grey), in palette line 0; tile $6FF is all colour 15, the bar's back.
//
// The panels' words need the whole alphabet, so the reader lays the game's letters out by ASCII in
// a made-up video memory, uses the zero for O, and adds G J K L Q V W X Y Z drawn here in the same
// one-pixel strokes with the same drop shadow (our own drawing, not the game's). Only colours 10,
// 12 and 15 of line 0 are copied, so nothing else on the screen can keep the look from holding still.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { WatchFeed } from "../../machine/src/game.ts";
import { contrast, gameStyleWatch } from "../shared/gamestyle.ts";
import type { GameStyleFacts } from "../shared/gamestyle.ts";
import { playLayout } from "./wideview.ts";

/** The status bar's tiles in play, its back tile, and the palette line and colours of its letters. */
export const BAR_FONT = 0x680;
export const BAR_BACK = 0x6ff;
const LINE = 0;
const TEXT = 12;
const SHADOW = 10;
const BACK = 15;
/** The bar's tiles, by offset from `BAR_FONT`, as characters ("" for the hero and the health bar). */
export const BAR_CHARS = "0123456789-:TIMEPAUSHRBN\0\0\0\0\0CDF";

/** In the made-up video memory: code c is ASCII $20 + c at tile `FONT_TILE` + c; code 0 is the back. */
const FONT_TILE = 0x100;
const LAST_CODE = 0x3a;

/** The letters the game lacks, as their one-pixel strokes (7 rows of 7, leftmost pixel first). */
export const DRAWN: Record<string, string[]> = {
  G: ["..####.", ".#....#", ".#.....", ".#..###", ".#....#", ".#....#", "..####."],
  J: [".....#.", ".....#.", ".....#.", ".....#.", ".....#.", ".#...#.", "..###.."],
  K: [".#...#.", ".#..#..", ".#.#...", ".##....", ".#.#...", ".#..#..", ".#...#."],
  L: [".#.....", ".#.....", ".#.....", ".#.....", ".#.....", ".#.....", ".######"],
  Q: ["..####.", ".#....#", ".#....#", ".#....#", ".#..#.#", ".#...#.", "..###.#"],
  V: ["#.....#", "#.....#", "#.....#", ".#...#.", ".#...#.", "..#.#..", "...#..."],
  W: ["#.....#", "#.....#", "#.....#", "#..#..#", "#..#..#", "#.#.#.#", ".#...#."],
  X: ["#.....#", ".#...#.", "..#.#..", "...#...", "..#.#..", ".#...#.", "#.....#"],
  Y: ["#.....#", ".#...#.", "..#.#..", "...#...", "...#...", "...#...", "...#..."],
  Z: [".######", ".....#.", "....#..", "...#...", "..#....", ".#.....", ".######"],
};

export const STRIDER_STYLE: GameStyleFacts = {
  fontTile: FONT_TILE,
  lastCode: LAST_CODE,
  charOf: (code) => {
    const ch = code >= 1 && code <= LAST_CODE ? String.fromCharCode(0x20 + code) : "";
    return /[0-9A-Z:-]/.test(ch) ? ch : "";
  },
  textColour: TEXT,
  backColour: BACK,
  // The drop shadow is a dark red under the stroke; drawing it would smudge the letters.
  shadowColours: [SHADOW],
  // No boxes: the bar's back tile nine times, so the panels stand on its dark grey.
  frameTiles: Array(9).fill(FONT_TILE),
  frameLine: LINE,
  // The shadow's dark red, behind the chosen tab.
  accents: { shadow: [LINE, SHADOW] },
  accept: (look) => contrast(look.text, look.back) >= 4.5,
};

type Vdp = { vram: Uint8Array; cram: Uint16Array; reg: Uint8Array };

/** A tile of `DRAWN` strokes: the stroke in the text colour, its drop shadow below and below-right. */
function drawnTile(rows: string[]): Uint8Array {
  const at = (x: number, y: number) => rows[y]?.[x] === "#";
  const tile = new Uint8Array(32);
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const colour = at(x, y) ? TEXT : at(x, y - 1) || at(x - 1, y - 1) ? SHADOW : BACK;
      tile[y * 4 + (x >> 1)]! |= x & 1 ? colour : colour << 4;
    }
  return tile;
}
const DRAWN_TILES = Object.entries(DRAWN).map(([ch, rows]) => [ch, drawnTile(rows)] as const);

/**
 * The bar's letters laid out by ASCII with the drawn ones, and its three colours, in a made-up video
 * memory; null outside play. The shared reader refuses the look when the bar's tiles are not letters
 * in those colours (a fade, or another screen).
 */
export function striderFontVdp(vdp: Vdp): Vdp | null {
  if (!vdp.cram[LINE * 16 + TEXT]) return null;
  const vram = new Uint8Array(0x10000);
  const put = (ch: string, from: Uint8Array) => vram.set(from, (FONT_TILE + ch.charCodeAt(0) - 0x20) * 32);
  const tile = (t: number) => vdp.vram.subarray(t * 32, t * 32 + 32);
  vram.set(tile(BAR_BACK), FONT_TILE * 32);
  for (let i = 0; i < BAR_CHARS.length; i++) if (BAR_CHARS[i] !== "\0") put(BAR_CHARS[i]!, tile(BAR_FONT + i));
  put("O", tile(BAR_FONT));
  for (const [ch, t] of DRAWN_TILES) put(ch, t);
  const cram = new Uint16Array(64);
  for (const c of [SHADOW, TEXT, BACK]) cram[LINE * 16 + c] = vdp.cram[LINE * 16 + c]!;
  return { vram, cram, reg: new Uint8Array(24) };
}

/** The shared watcher, reading the status bar's letters only while a stage is in play. */
export function striderStyleWatch(machine: Genesis, feed: WatchFeed) {
  return gameStyleWatch(STRIDER_STYLE, (m) => (playLayout(m) ? striderFontVdp(m.vdp) : null))(machine, feed);
}
