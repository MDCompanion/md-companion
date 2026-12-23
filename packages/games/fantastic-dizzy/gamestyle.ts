// Fantastic Dizzy's lettering for the Game theme ("Second screen theme: Game").
//
// The text screens (the language choice, the story card, the A button's inventory) draw an 8 x 16
// font on plane A in palette line 1: dark brown letters (colour 3, a lighter brown edge 4, and 6 twice in E) on the
// parchment. The printer at $54EC writes glyph g as tile [$FF8058] + g (+ 40 more for the capitals'
// block, g 40 and up) with its lower half 40 tiles under it; the table at ROM $5626 turns a
// character less $20 into g. The font has every letter, , . ! ' ? and accents, but of the digits
// only 1, 3 and 9 (with a copyright sign on "0"), so the digits come from the status bar's own
// figures (tiles $780 to $789, colour 3 of palette line 2). There is no window frame: the parchment
// and the inventory's boxes are pictures.
//
// The font is in video memory only while a text screen shows, and the figures only in play, so a
// hidden console of its own runs from power-on, pressed by buttons only (the opening's Starts),
// reads the letters on the language screen and the figures once play starts, then stops. Its look is
// laid out in a private copy for the shared reader: code c (ASCII) at tile $200 + c, its lower half
// $80 on, the figures shifted down a row onto the letters' baseline, nine empty tiles as the frame.
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { Genesis, buttonMask } from "../../machine/src/genesis.ts";
import { layoutFrame, GAME_STYLE_EVENT, type GameStyleFacts, type GameStyleView, readGameStyle } from "../shared/gamestyle.ts";
import { u16 } from "../shared/bytes.ts";
import { IN_PLAY } from "./companion.ts";

/** Work RAM: the text font's first tile in video memory (0 while no text screen has loaded it). */
export const FONT_BASE = 0x8058;
/** ROM: character less $20 to glyph number, read by the routine at $561C. */
export const CHAR_TABLE = 0x5626;
/** Video memory: the status bar's figures 0 to 9 (then A to F). */
export const FIGURES_TILE = 0x780;

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz,.!'?";
/** The curly apostrophe of the panels' own words, drawn with the game's apostrophe. */
const CURLY = 0x7b;
const charOf = (code: number): string =>
  code === CURLY
    ? "’"
    : code >= 0x30 && code <= 0x39
      ? String.fromCharCode(code)
      : LETTERS.includes(String.fromCharCode(code))
        ? String.fromCharCode(code)
        : "";

export const dizzyStyle: GameStyleFacts = {
  fontTile: 0x200,
  lowerTile: 0x80,
  lastCode: CURLY,
  charOf,
  textColour: 3,
  // The lighter brown edge, and the two mid-brown pixels of the capital E's serif.
  edgeColours: [4, 6],
  // The panels draw on the parchment's lightest tan; its two darker tans (7 and 8), dithered behind
  // the game's letters, are under 4.5 to 1 with them.
  backColour: 9,
  shadowColours: [0],
  frameTiles: Array.from({ length: 9 }, (_, i) => 0x100 + i),
  // The inventory's item boxes.
  accents: { box: [1, 6] },
};

/** Glyph number of a character from the game's own table, or -1 when the table is not where this ROM keeps it. */
function glyphOf(rom: Uint8Array, ch: number): number {
  if (rom[CHAR_TABLE + 0x41 - 0x20] !== 40 || rom[CHAR_TABLE + 0x61 - 0x20] !== 0) return -1;
  return rom[CHAR_TABLE + ch - 0x20] ?? -1;
}

/**
 * The look from the text font (video memory and colours of a text screen, its font at `base`) and
 * the status bar's figures (video memory in play), or null when either is not there.
 */
export function readDizzyStyle(
  rom: Uint8Array,
  text: { vram: Uint8Array; cram: Uint16Array; base: number },
  figures: Uint8Array,
): GameStyleView | null {
  if (!text.base) return null;
  const vram = new Uint8Array(65536);
  const put = (code: number, from: number, half: number) =>
    vram.set(text.vram.subarray(from * 32, from * 32 + 32), (dizzyStyle.fontTile + code + half * dizzyStyle.lowerTile!) * 32);
  for (let code = 1; code <= dizzyStyle.lastCode; code++) {
    const ch = charOf(code);
    if (!ch || (code >= 0x30 && code <= 0x39)) continue;
    const g = glyphOf(rom, code === CURLY ? 0x27 : code);
    if (g < 0 || g >= 80) return null;
    const top = text.base + g + (g >= 40 ? 40 : 0);
    put(code, top, 0);
    put(code, top + 40, 1);
  }
  for (let d = 0; d < 10; d++) {
    const from = (FIGURES_TILE + d) * 32;
    const to = (dizzyStyle.fontTile + 0x30 + d) * 32;
    // The figure's own colour 3 only (the rest is its black plate and rounded corners), a row lower.
    for (let i = 0; i < 28; i++) {
      const b = figures[from + i]!;
      vram[to + 4 + i] = (b >> 4 === 3 ? 0x30 : 0) | ((b & 15) === 3 ? 3 : 0);
    }
  }
  // Nine empty tiles of palette line 1 on plane A (at 0 in the private copy): no frame.
  layoutFrame(vram, dizzyStyle.frameTiles!, 1);
  return readGameStyle(dizzyStyle, { vram, cram: text.cram, reg: new Uint8Array(24) });
}

/** Frames from power-on of the hidden console's presses (the opening route's Starts), the letters' look and the figures'. */
const STARTS = [300, 504, 708, 912];
const LETTERS_AT = 450;
const FIGURES_AT = 1250;

export function styleWatch(machine: Genesis, feed: WatchFeed): GameWatch {
  let look: GameStyleView | null | undefined;
  let hidden: Genesis | null = null;
  let text: { vram: Uint8Array; cram: Uint16Array; base: number } | null = null;
  let resend = false;
  return {
    afterFrame() {
      if (feed.holding) return;
      if (resend && look) feed.push(GAME_STYLE_EVENT, { ...look });
      resend = false;
      if (look === undefined) {
        // One hidden frame for each frame of play, until both are read (about 21 seconds).
        const m = (hidden ??= new Genesis(machine.rom, { sound: false }));
        const f = m.frame;
        m.setButtons(0, STARTS.some((s) => f >= s && f < s + 8) ? buttonMask("Start") : 0);
        m.runFrame();
        if (m.frame === LETTERS_AT) text = { vram: m.vdp.vram.slice(), cram: m.vdp.cram.slice(), base: u16(m.ram, FONT_BASE) };
        if (m.frame < FIGURES_AT) return;
        look = text && m.ram[IN_PLAY] === 1 ? readDizzyStyle(m.rom, text, m.vdp.vram) : null;
        hidden = text = null;
        if (look) feed.push(GAME_STYLE_EVENT, { ...look });
      }
    },
    reset() {
      // A power cycle or a loaded position: the look is the same, so it is sent again as read.
      resend = true;
    },
  };
}
