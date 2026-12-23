// Shining Force II's window look for "Second screen theme: Game" (packages/games/shared/gamestyle.ts).
//
// The game keeps its upper- and lower-case 8 x 8 window font, its golden-rimmed nine-slice frame
// and palette line 2 resident in video memory from power-on (frame 498) through towns, the world
// map and battles:
//   - Tiles $021 to $05F: ASCII '!' through '_' (digits 0-9 at $030-$039, capitals A-Z at $041-$05A,
//     all punctuation including [ \ ] ^ _) in white (colour 1, #EEEEEE) on royal blue (colour 15,
//     #002288, contrast 11.4 to 1).
//   - Tiles $081 to $09A: lowercase a-z in the same white on royal blue ($066-$080 hold an orange
//     copy of a-z used for highlights).
//   - Window frame: mirrored corner $060, top/bottom $061, left/right $070 and solid blue fill $020
//     on palette line 2 (black outline 2, bronze 12, gold 11, white highlight 1, royal blue 15).

import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { steadyStyleWatch, isSolidFill, contrast, isBlueBack, readGameStyle } from "../shared/gamestyle.ts";
import type { GameStyleFacts, GameStyleView } from "../shared/gamestyle.ts";

/** Base tile before the first glyph ($021 = '!'). */
export const FONT_BASE = 0x020;
/** Solid royal-blue fill tile ($020 = space). */
export const FILL_TILE = 0x020;
/** Golden-rimmed nine-slice frame tiles (Plane A, palette line 2). */
export const FRAME_CORNER = 0x060;
export const FRAME_TOP = 0x061;
export const FRAME_SIDE = 0x070;

/** Extra slot in the private copy for the curly apostrophe (copied from ASCII apostrophe $027). */
const CODE_CURLY_APOSTROPHE = 0x7b;

function charOf(code: number): string {
  if (code === CODE_CURLY_APOSTROPHE) return "’";
  if (code >= 0x01 && code <= 0x3f) return String.fromCharCode(0x20 + code);
  if (code >= 0x61 && code <= 0x7a) return String.fromCharCode(97 + code - 0x61);
  return "";
}

export const SF2_STYLE: GameStyleFacts = {
  fontTile: FONT_BASE,
  lastCode: CODE_CURLY_APOSTROPHE,
  charOf,
  textColour: 1,
  backColour: 15,
  frameTiles: [
    FRAME_CORNER,
    FRAME_TOP,
    FRAME_CORNER | 0x800,
    FRAME_SIDE,
    FILL_TILE,
    FRAME_SIDE | 0x800,
    FRAME_CORNER | 0x1000,
    FRAME_TOP | 0x1000,
    FRAME_CORNER | 0x1800,
  ],
  // The frame stays in video memory with no window on a plane: read it as it is, on palette line 2.
  frameLine: 2,
  accents: {
    gold: [2, 11],
    bronze: [2, 12],
    orange: [2, 7],
    peach: [2, 8],
    green: [2, 5],
    sky: [2, 6],
    crimson: [2, 10],
    black: [2, 2],
  },
};

function isGoldFrameTile(vram: Uint8Array, tile: number): boolean {
  let hasGold = false;
  const off = tile * 32;
  for (let i = 0; i < 32; i++) {
    const byte = vram[off + i]!;
    for (const px of [byte >> 4, byte & 15]) {
      if (px === 11) hasGold = true;
      else if (px !== 0 && px !== 1 && px !== 2 && px !== 12 && px !== 15) return false;
    }
  }
  return hasGold;
}

/**
 * Reads Shining Force II's window look from live video memory, or null when the font, golden
 * frame or royal-blue palette line 2 is not ready (for example during fades or boot logos).
 */
export function readSf2Style(source: Uint8Array, cram: Uint16Array): GameStyleView | null {
  if (
    !isSolidFill(source, FILL_TILE, 15) ||
    !isGoldFrameTile(source, FRAME_CORNER) ||
    !isGoldFrameTile(source, FRAME_TOP) ||
    !isGoldFrameTile(source, FRAME_SIDE)
  ) {
    return null;
  }
  const vram = new Uint8Array(65536);
  // Copy tiles $020..$09A (space, ASCII $21..$5F, frame $60/$61/$70, lowercase $81..$9A).
  vram.set(source.subarray(FILL_TILE * 32, 0x9b * 32), FILL_TILE * 32);
  // Copy ASCII apostrophe ($027) to the curly-apostrophe slot ($09B).
  vram.set(source.subarray(0x27 * 32, 0x28 * 32), (FONT_BASE + CODE_CURLY_APOSTROPHE) * 32);
  const look = readGameStyle(SF2_STYLE, { vram, cram, reg: new Uint8Array(24) });
  return look && isBlueBack(look.back) && contrast(look.text, look.back) >= 4.5 ? look : null;
}

/** Watches live video memory for Shining Force II's window look; sends once two checks agree. */
export function sf2StyleWatch(machine: Genesis, feed: WatchFeed): GameWatch {
  return steadyStyleWatch(machine, feed, readSf2Style, { resetOnRewind: true });
}
