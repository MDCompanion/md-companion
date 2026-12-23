// Shadowrun's window look for "Second screen theme: Game" (packages/games/shared/gamestyle.ts).
//
// The character screen, Pocket Secretary and dialogue boxes draw a full upper- and lower-case 8 x 8
// pixel font on Plane A from tiles $5AB (space) to $5FE (z): capitals, digits and marks as the ROM
// table at $C1320 maps them; a-z at $5E5-$5FE, read from the running game.
// Every letter, digit and mark is colour 11 (#22CC22 green phosphor on the menus' palette line 3
// and on dialogue screens' palette line 1) over clear colour 0; ')' ($5B3) and '>' ($5C6) are
// horizontally flipped copies of '(' and '<', 'O' shares tile $5BA with '0', and $5AF holds the
// nuyen symbol (¥). Tiles $5E3, $5E4 and $5FF are decorative dividers and a cursor arrow.
//
// The character screen's ribbed metallic nine-slice frame sits on Plane B using corner $139
// (mirrored with flip bits), top edge $13A, side $13F (h-flipped for the right) and bottom edge
// $140; all four tiles use only colours 1 to 5, which match the grey bevels of palette line 3
// (#000000 to #EEEEEE) alongside the green text at colour 11.
//
// While walking an area, area graphics overwrite tiles $5AB to $5E4. When the live console does
// not show the character screen after play is under way, a hidden console ({ render: false })
// snapshots the live machine, presses Start to open the character screen (first read at 30 hidden
// frames, gives up at 90, at most 3 tries 120 frames apart),
// reads the font, frame and palette once steady, and stops immediately.

import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { Genesis, buttonMask } from "../../machine/src/genesis.ts";
import { layoutFrame, parseHex, steadyStyleWatch, contrast, readGameStyle } from "../shared/gamestyle.ts";
import type { GameStyleFacts, GameStyleView } from "../shared/gamestyle.ts";
import { areaLoaded } from "./map.ts";

/** First font tile in video memory (space at $5AB, '!' at $5AC). */
export const FONT_START = 0x5ab;
/** Metallic frame tiles on the character screen (Plane B). */
export const FRAME_CORNER = 0x139;
export const FRAME_TOP = 0x13a;
export const FRAME_SIDE = 0x13f;
export const FRAME_BOTTOM = 0x140;

/** Extra character codes beyond ASCII $21..$7E in the private copy laid out for readGameStyle. */
const CODE_NUYEN = 96;
const CODE_CURLY_APOSTROPHE = 97;

/** Punctuation and letters present in the game's font (excluding $5E3/$5E4 dividers and $5FF cursor). */
const VALID_ASCII = "!\"#%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

function charOf(code: number): string {
  if (code === CODE_NUYEN) return "¥";
  if (code === CODE_CURLY_APOSTROPHE) return "’";
  if (code < 1 || code > 94) return "";
  const ch = String.fromCharCode(0x20 + code);
  return VALID_ASCII.includes(ch) ? ch : "";
}

/**
 * Source tile in Shadowrun's live VRAM for each character code in the private copy, plus whether
 * to horizontally flip it. Capitals, digits and marks follow the ROM character table at $C1320;
 * a-z are tiles $5E5-$5FE, read from the running game.
 */
export function sourceTile(code: number): { tile: number; hflip: boolean } | null {
  if (code === CODE_NUYEN) return { tile: 0x5af, hflip: false };
  if (code === CODE_CURLY_APOSTROPHE) return { tile: 0x5b2, hflip: false };
  const ch = charOf(code);
  if (!ch) return null;
  const ascii = ch.charCodeAt(0);
  if (ascii === 0x29) return { tile: 0x5b3, hflip: true }; // ')' is flipped '('
  if (ascii === 0x3e) return { tile: 0x5c6, hflip: true }; // '>' is flipped '<'
  if (ascii === 0x4f) return { tile: 0x5ba, hflip: false }; // 'O' shares '0'
  if (ascii >= 0x21 && ascii <= 0x28) return { tile: 0x5ab + (ascii - 0x20), hflip: false };
  if (ascii >= 0x2a && ascii <= 0x3d) return { tile: 0x5ab + (ascii - 0x20) - 1, hflip: false };
  if (ascii >= 0x3f && ascii <= 0x4e) return { tile: 0x5ab + (ascii - 0x20) - 2, hflip: false };
  if (ascii >= 0x50 && ascii <= 0x5a) return { tile: 0x5ab + (ascii - 0x20) - 3, hflip: false };
  if (ascii >= 0x61 && ascii <= 0x7a) return { tile: 0x5e5 + (ascii - 0x61), hflip: false };
  return null;
}

export const SHADOWRUN_STYLE: GameStyleFacts = {
  fontTile: 0x200,
  lastCode: CODE_CURLY_APOSTROPHE,
  charOf,
  textColour: 11,
  backColour: 1,
  shadowColours: [0],
  // Metallic nine-slice frame laid out in the private VRAM copy below (palette line 3).
  frameTiles: [0x100, 0x101, 0x100 | 0x800, 0x102, 0x104, 0x102 | 0x800, 0x100 | 0x1000, 0x103, 0x100 | 0x1800],
  // Character screen palette accents: white highlights (line 3), steel blue and dark terminal green
  // chassis colours (line 0), amber highlights (line 1) and danger red (line 3).
  accents: {
    white: [3, 5],
    steel: [0, 10],
    ice: [0, 11],
    screen: [0, 12],
    dim: [0, 14],
    amber: [1, 14],
    red: [3, 8],
  },
};

function copyTile(src: Uint8Array, srcTile: number, dst: Uint8Array, dstTile: number, hflip: boolean): void {
  const sOff = srcTile * 32;
  const dOff = dstTile * 32;
  if (!hflip) {
    dst.set(src.subarray(sOff, sOff + 32), dOff);
    return;
  }
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 4; x++) {
      const b = src[sOff + y * 4 + (3 - x)]!;
      dst[dOff + y * 4 + x] = ((b & 15) << 4) | (b >> 4);
    }
  }
}

function isMetallicFrameTile(vram: Uint8Array, tile: number): boolean {
  let nonZero = false;
  const off = tile * 32;
  for (let i = 0; i < 32; i++) {
    const b = vram[off + i]!;
    for (const px of [b >> 4, b & 15]) {
      if (px > 5) return false;
      if (px > 1) nonZero = true;
    }
  }
  return nonZero;
}

/** True when a "#rrggbb" colour is the game's green terminal text (green channel clearly dominant). */
export function isGreenText(hex: string): boolean {
  const rgb = parseHex(hex);
  if (!rgb) return false;
  const [r, g, b] = rgb;
  return g > r && g > b && g >= 0x80;
}

/**
 * Reads Shadowrun's character-screen look (font, metallic frame and palette) from a VDP snapshot,
 * or null when the character screen's font, metallic frame or readable green palette is not present.
 */
export function readShadowrunStyle(source: Uint8Array, cram: Uint16Array): GameStyleView | null {
  if (
    !isMetallicFrameTile(source, FRAME_CORNER) ||
    !isMetallicFrameTile(source, FRAME_TOP) ||
    !isMetallicFrameTile(source, FRAME_SIDE) ||
    !isMetallicFrameTile(source, FRAME_BOTTOM)
  ) {
    return null;
  }
  const vram = new Uint8Array(65536);
  for (let code = 1; code <= SHADOWRUN_STYLE.lastCode; code++) {
    const src = sourceTile(code);
    if (!src) continue;
    copyTile(source, src.tile, vram, SHADOWRUN_STYLE.fontTile + code, src.hflip);
  }
  copyTile(source, FRAME_CORNER, vram, 0x100, false);
  copyTile(source, FRAME_TOP, vram, 0x101, false);
  copyTile(source, FRAME_SIDE, vram, 0x102, false);
  copyTile(source, FRAME_BOTTOM, vram, 0x103, false);
  // Tile $104 stays all colour 0 (transparent over black backColour 1).
  // Place the 3x3 box at Plane A (0,0)..(2,2) with palette line 3 (0x6000).
  layoutFrame(vram, SHADOWRUN_STYLE.frameTiles!, 3);
  const look = readGameStyle(SHADOWRUN_STYLE, { vram, cram, reg: new Uint8Array(24) });
  return look && isGreenText(look.text) && contrast(look.text, look.back) >= 4.5 ? look : null;
}

const HIDDEN_PER_FRAME = 4;
const HIDDEN_PRESS_FRAMES = 6;
const HIDDEN_MAX_FRAMES = 90;
const MAX_HIDDEN_TRIES = 3;

/**
 * Watches for Shadowrun's look on the live console (when the player opens the character screen or
 * Pocket Secretary). If the live console does not show the character screen after play is under
 * way, opens it once on a hidden `{ render: false }` snapshot by pressing Start, sends the look,
 * and stops the hidden console.
 */
export function shadowrunStyleWatch(machine: Genesis, feed: WatchFeed): GameWatch {
  let hidden: Genesis | null = null;
  let hiddenFrames = 0;
  let tries = 0;
  let cooldown = 0;

  const loaded = () => areaLoaded(machine.ram, machine.rom.length);
  return steadyStyleWatch(machine, feed, readShadowrunStyle, {
    resetOnRewind: true,
    countMiss: loaded,
    clearFallback() {
      hidden = null;
      tries = cooldown = 0;
    },
    fallback(misses, sample) {
      if (cooldown > 0) {
        cooldown--;
        return;
      }
      if (!hidden) {
        // Wait until live play has genuinely failed to show the character screen (not in the first second).
        if (misses < 2 || tries >= MAX_HIDDEN_TRIES || !loaded()) return;
        hidden = new Genesis(machine.rom, { render: false });
        hidden.restore(machine.snapshot());
        hiddenFrames = 0;
        tries++;
      }

      for (let i = 0; i < HIDDEN_PER_FRAME && hidden && hiddenFrames < HIDDEN_MAX_FRAMES; i++) {
        hidden.setButtons(0, hiddenFrames < HIDDEN_PRESS_FRAMES ? buttonMask(["Start"]) : 0);
        hidden.runFrame();
        hiddenFrames++;
        if (hiddenFrames >= 24 && hiddenFrames % 10 === 0 && sample(hidden)) {
          hidden = null;
          return;
        }
      }
      if (hidden && hiddenFrames >= HIDDEN_MAX_FRAMES) {
        hidden = null;
        cooldown = 120;
      }
    },
  });
}
