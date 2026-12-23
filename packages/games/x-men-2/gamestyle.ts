// X-Men 2: Clone Wars' look for the second screen ("Second screen theme: Game"): the yellow
// capitals of the game's own text screens (the credits page that follows the opening stage) and
// their colours, read from the console.
//
// The font is at video memory tiles $6C0 to $6FF while a text screen shows: code c is tile
// $6C0 + c and ASCII $20 + c, capitals only. Codes 8 and 9 are the two halves of a copyright sign,
// code $0A a bullet and code $20 a blank, so those are left out. Each letter is colour 15 with a
// one-pixel edge in colour 14 on its right, on see-through 0, in palette line 3: yellow and a
// darker yellow on black. The screen draws no boxes.
//
// In play the stage's graphics take those tiles, and the font is packed in the ROM, so a player
// who never sits through the text screens never has it in video memory. When the live game has
// not shown it after a while, a hidden console runs from power-on with no buttons pressed: the
// opening stage ends by itself and the credits page shows the font a little over half a minute of
// game time later. The hidden console runs a bounded number of frames, a few per frame of play,
// and is dropped as soon as the look is read.

import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { Genesis } from "../../machine/src/genesis.ts";
import { GAME_STYLE_EVENT, contrast, gameStyleWatch } from "../shared/gamestyle.ts";
import type { GameStyleFacts } from "../shared/gamestyle.ts";

const FONT_TILE = 0x6c0;
const LAST_CODE = 0x3a;
const LINE = 3;
const TEXT = 15;
const EDGE = 14;
const SKIP = new Set([0x08, 0x09, 0x0a, 0x20]);

export const XMEN2_STYLE: GameStyleFacts = {
  fontTile: FONT_TILE,
  lastCode: LAST_CODE,
  charOf: (code) => (code >= 1 && code <= LAST_CODE && !SKIP.has(code) ? String.fromCharCode(0x20 + code) : ""),
  textColour: TEXT,
  backColour: 0,
  // The darker yellow down each stroke's right side is part of the letter's shape.
  edgeColours: [EDGE],
  // No frame: nine see-through tiles, so the panels' box is the black the letters stand on.
  frameTiles: Array.from({ length: 9 }, (_, i) => 0x100 + i),
  frameLine: LINE,
  // The edge's darker yellow, for outlines of tabs and buttons.
  accents: { gold: [LINE, EDGE] },
  accept: (look) => look.back === "#000000" && contrast(look.text, look.back) >= 4.5,
};

type Vdp = { vram: Uint8Array; cram: Uint16Array; reg: Uint8Array };

/**
 * The font's tiles and the three colours of its line, copied into a made-up video memory, or null
 * while the line's text colour is black (a fade, or a screen without the font). The shared reader
 * then refuses anything in those tiles that is not a letter in those colours (play's graphics).
 */
export function xmenFontVdp(vdp: Vdp): Vdp | null {
  if (!vdp.cram[LINE * 16 + TEXT]) return null;
  const vram = new Uint8Array(0x10000);
  vram.set(vdp.vram.subarray(FONT_TILE * 32, (FONT_TILE + LAST_CODE + 1) * 32), FONT_TILE * 32);
  // Only the colours the letters use: the line's others pulse on the same screen.
  const cram = new Uint16Array(64);
  for (const c of [0, EDGE, TEXT]) cram[LINE * 16 + c] = vdp.cram[LINE * 16 + c]!;
  return { vram, cram, reg: new Uint8Array(24) };
}

/** Frames of play with no font before the hidden console starts (not the first seconds after power-on). */
export const WAIT_FRAMES = 600;
/** Frames the hidden console runs for each frame of play, and the most it runs in all. */
const STEPS = 2;
export const HIDDEN_FRAMES = 3600;

/** The shared watcher on the live console, or on a hidden one from power-on when play never shows the font. */
export function xmenStyleWatch(machine: Genesis, feed: WatchFeed): GameWatch {
  let found: Vdp | null = null;
  let last: Vdp | null = null;
  let hidden: Genesis | null = null;
  let waited = 0;
  let tried = false;
  const inner = gameStyleWatch(XMEN2_STYLE, (m) => found ?? (last = xmenFontVdp((hidden ?? m).vdp)))(machine, {
    get holding() {
      return feed.holding;
    },
    push(kind, fields, data) {
      if (kind === GAME_STYLE_EVENT && !found) {
        // Kept, so the look is sent again a second after a loaded position, with no second run.
        found = last;
        hidden = null;
      }
      feed.push(kind, fields, data);
    },
  });
  return {
    afterFrame() {
      if (!found && !tried && ++waited > WAIT_FRAMES) {
        hidden = new Genesis(machine.rom, { render: false, battery: false });
        tried = true;
      }
      if (hidden) {
        for (let i = 0; i < STEPS; i++) hidden.runFrame();
        if (hidden.frame >= HIDDEN_FRAMES) hidden = null;
      }
      inner.afterFrame();
    },
    reset() {
      inner.reset();
    },
  };
}
