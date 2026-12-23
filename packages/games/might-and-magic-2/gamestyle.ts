// Might and Magic II's window look for "Second screen theme: Game" (packages/games/shared/gamestyle.ts).
//
// The game keeps its full upper- and lower-case serif pixel font and carved wooden nine-slice
// window frame in video memory throughout play (menus, towns, outdoors, dungeons and battles):
//   - Font tiles $0B0 to $10D (relative to $0AF): punctuation ($0B0-$0BE, $0CB-$0CF, $0EA-$0EE),
//     digits 0-9 ($0BF-$0C8), checkmark ($0C9), A-Z ($0D0-$0E9), a-z ($0F0-$109) and arrows
//     ($10A-$10D); $0CA and $0EF are blank blue fill tiles. Every glyph is silver-white (colour 1)
//     with a black drop shadow (colour 2, excluded via shadowColours) on deep royal blue (colour 4).
//   - Carved wooden nine-slice frame: corners $084, $085, $086, $087, edges $08A, $08B, $088, $089
//     and solid blue fill $081 (colours 4 to 7 of palette line 0: #222266, #442200, #886644, #CCAA88).
//   - Palette line 0 also holds gold (colour 8, #EECC44), crimson (colour 9, #EE0044), muted grey
//     (colour 3, #888888) and black (colour 2, #000000).

import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { layoutFrame, steadyStyleWatch, isSolidFill, parseHex, contrast, readGameStyle } from "../shared/gamestyle.ts";
import type { GameStyleFacts, GameStyleView } from "../shared/gamestyle.ts";

/** Base tile before the first glyph ($0B0 = '!'). */
export const FONT_BASE = 0x0af;
/** Solid royal-blue fill tile inside text windows. */
export const FILL_TILE = 0x081;
/** Carved wooden message-window nine-slice frame tiles (Plane A, palette line 0). */
export const FRAME_TILES = [0x084, 0x08a, 0x085, 0x088, 0x081, 0x089, 0x086, 0x08b, 0x087] as const;

const MARKS: Record<number, string> = {
  0x01: "!",
  0x02: '"',
  0x03: "”",
  0x04: "’",
  0x05: "'",
  0x06: "(",
  0x07: ")",
  0x08: "*",
  0x09: "+",
  0x0a: ",",
  0x0b: ".",
  0x0c: "-",
  0x0d: "/",
  0x0e: ":",
  0x0f: ";",
  0x1a: "✓",
  0x1c: "<",
  0x1d: "=",
  0x1e: ">",
  0x1f: "?",
  0x20: "@",
  0x3b: "[",
  0x3c: "\\",
  0x3d: "]",
  0x3e: "^",
  0x3f: "_",
  0x5b: "←",
  0x5c: "→",
  0x5d: "↑",
  0x5e: "↓",
};

function charOf(code: number): string {
  if (code >= 0x10 && code <= 0x19) return String(code - 0x10);
  if (code >= 0x21 && code <= 0x3a) return String.fromCharCode(65 + code - 0x21);
  if (code >= 0x41 && code <= 0x5a) return String.fromCharCode(97 + code - 0x41);
  return MARKS[code] ?? "";
}

export const MM2_STYLE: GameStyleFacts = {
  fontTile: FONT_BASE,
  lastCode: 0x5e,
  charOf,
  textColour: 1,
  backColour: 4,
  shadowColours: [2],
  frameTiles: [...FRAME_TILES],
  accents: {
    gold: [0, 8],
    crimson: [0, 9],
    wood: [0, 6],
    tan: [0, 7],
    dark: [0, 5],
    dim: [0, 3],
    black: [0, 2],
  },
};

/** True when a "#rrggbb" colour is the game's dark royal-blue window fill (blue dominant and dark). */
export function isRoyalBlueBack(hex: string): boolean {
  const rgb = parseHex(hex);
  if (!rgb) return false;
  const [r, g, b] = rgb;
  return b > r && b > g && b >= 0x40 && b <= 0x88;
}

function isWoodFrameTile(vram: Uint8Array, tile: number): boolean {
  let hasWood = false;
  const off = tile * 32;
  for (let i = 0; i < 32; i++) {
    const byte = vram[off + i]!;
    for (const px of [byte >> 4, byte & 15]) {
      if (px < 4 || px > 7) return false;
      if (px >= 5) hasWood = true;
    }
  }
  return hasWood;
}

/**
 * Reads Might and Magic II's window look from a live VDP snapshot, or null when the font, carved
 * wooden frame or royal-blue palette line 0 is not loaded (for example during boot logos or fades).
 */
export function readMm2Style(source: Uint8Array, cram: Uint16Array): GameStyleView | null {
  if (!isSolidFill(source, FILL_TILE, 4)) return null;
  for (const tile of FRAME_TILES) {
    if (tile !== FILL_TILE && !isWoodFrameTile(source, tile)) return null;
  }
  const vram = new Uint8Array(65536);
  // Copy the font range ($0B0..$10D) and the nine frame tiles into a private copy so the reader
  // works on every screen even when no popup box is currently on Plane A.
  const fontStart = (FONT_BASE + 1) * 32;
  const fontEnd = (FONT_BASE + MM2_STYLE.lastCode + 1) * 32;
  vram.set(source.subarray(fontStart, fontEnd), fontStart);
  for (const tile of FRAME_TILES) {
    vram.set(source.subarray(tile * 32, tile * 32 + 32), tile * 32);
  }
  // Lay out the 3x3 carved wooden box on Plane A at (0,0)..(2,2) in palette line 0.
  layoutFrame(vram, FRAME_TILES);
  const look = readGameStyle(MM2_STYLE, { vram, cram, reg: new Uint8Array(24) });
  return look && isRoyalBlueBack(look.back) && contrast(look.text, look.back) >= 4.5 ? look : null;
}

/** Watches live video memory for Might and Magic II's font, wooden frame and palette; sends once steady. */
export function mm2StyleWatch(machine: Genesis, feed: WatchFeed): GameWatch {
  return steadyStyleWatch(machine, feed, readMm2Style, { resetOnRewind: true });
}
