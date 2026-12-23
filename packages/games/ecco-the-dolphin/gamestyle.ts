// Ecco the Dolphin's look for "Second screen theme: Game" (packages/games/shared/gamestyle.ts).
//
// The game's capitals-and-digits font lives in video memory at tile $5C0 + (ASCII - $20):
// digits 0 to 9 at $5D0-$5D9, capitals A to Z at $5E1-$5FA, and punctuation (! " ' * + , - . : ?).
// Each glyph is bright white (colour 4) outlined in deep ocean blue (colour 15) on clear (0),
// drawn with palette line 0 (#EEEEEE on #000044, contrast 16.7 to 1). There is no nine-slice
// window frame: text cards sit over deep sea blue with horizontal rules only, so the shared reader
// receives nine empty tiles of palette line 0 in a private video-memory copy.
//
// Early levels (Home Bay, Undercaves, The Lagoon) keep the font in video memory during play, and
// power-on loads it with its ocean-blue palette by frame 420 without any button press. Later
// levels (Ice Zone, The Marble Sea, Welcome to the Machine) overwrite or recolour those tiles, so
// when the live console does not carry the font (for example after loading a saved state there),
// a hidden console runs from power-on at four frames per live frame until it reads the font and
// ocean palette, then stops.

import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { Genesis, buttonMask } from "../../machine/src/genesis.ts";
import { contrast, steadyStyleWatch, readUnframedStyle } from "../shared/gamestyle.ts";
import type { GameStyleFacts, GameStyleView } from "../shared/gamestyle.ts";

const MARKS: Record<number, string> = {
  1: "!",
  2: '"',
  7: "'",
  10: "*",
  11: "+",
  12: ",",
  13: "-",
  14: ".",
  26: ":",
  31: "?",
};

export const ECCO_STYLE: GameStyleFacts = {
  fontTile: 0x5c0,
  lastCode: 58,
  charOf(code) {
    if (code >= 16 && code <= 25) return String(code - 16);
    if (code >= 33 && code <= 58) return String.fromCharCode(65 + code - 33);
    return MARKS[code] ?? "";
  },
  textColour: 4,
  backColour: 15,
  // Colour 15 is the font's dark-blue outline; excluding it keeps the 2-pixel strokes crisp.
  shadowColours: [0, 15],
  // Nine empty tiles of palette line 0 placed in the private VDP copy below (no nine-slice frame).
  frameTiles: Array.from({ length: 9 }, (_, i) => 0x100 + i),
  // Palette line 0's ocean gradient: Ecco's air meter lavender-blue (8), silver-lavender for the
  // health bar (6), bright ocean blue for borders (9), deep sea blue for tracks/buttons (14),
  // and soft periwinkle for secondary notes (7).
  accents: { air: [0, 8], health: [0, 6], border: [0, 9], deep: [0, 14], muted: [0, 7] },
};

/** Reads Ecco the Dolphin's look from a VDP snapshot, or null when the font or readable palette is absent. */
export function readEccoStyle(source: Uint8Array, cram: Uint16Array): GameStyleView | null {
  const look = readUnframedStyle(ECCO_STYLE, source, cram, 0);
  return look && contrast(look.text, look.back) >= 4.5 ? look : null;
}

/** Hidden frames run per live frame when booting a clean copy to read the font from power-on. */
const PER_FRAME = 4;
const MAX_BOOT_FRAMES = 600;

/**
 * Watches for Ecco the Dolphin's look on the live console; if the current level has overwritten
 * the font tiles (such as a loaded state in Ice Zone or Marble Sea), reads the font and ocean
 * palette from a hidden copy booted from power-on with no buttons pressed.
 */
export function eccoStyleWatch(machine: Genesis, feed: WatchFeed): GameWatch {
  return oceanStyleWatch(machine, feed, 16, [[MAX_BOOT_FRAMES, ""]]);
}

/** Both games can overwrite the alphabet in play. Read it from the opening sequence if needed. */
export function oceanStyleWatch(machine: Genesis, feed: WatchFeed, wait: number, presses: [number, string][]): GameWatch {
  let hidden: Genesis | null = null;
  let step = 0;
  let left = 0;
  let frames = 0;
  return steadyStyleWatch(machine, feed, readEccoStyle, {
    clearFallback() {
      hidden = null;
      step = left = frames = 0;
    },
    fallback(misses, sample) {
      if (misses < wait || step >= presses.length) return;
      hidden ??= new Genesis(machine.rom, { render: false });
      for (let i = 0; i < PER_FRAME && step < presses.length; i++) {
        if (!left) {
          const [duration, buttons] = presses[step]!;
          left = duration;
          hidden.setButtons(0, buttonMask(buttons));
        }
        hidden.runFrame();
        if (--left === 0) step++;
        if (++frames % 30 === 0 && sample(hidden)) {
          hidden = null;
          return;
        }
      }
      if (step >= presses.length) hidden = null;
    },
  });
}
