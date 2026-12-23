// Jungle Strike's look for "Second screen theme: Game" (packages/games/shared/gamestyle.ts).
// Like Desert Strike, the game has no RPG windows; its text is on the pause screen (map, Status
// and Mission pages). Measured there in campaign 1: the font sits in video memory at tile $0A0
// plus a code (1 to 26 capitals, 27 to 36 digits, then marks including &, : and #), each letter
// drawn in colour 6 with a lit right edge in 7 and a drop shadow in 8 (5 in the colon). Labels use
// palette line 0 (white on the dark teal boxes), figures, the heading and the standing order use
// line 2 (green), mission states line 1 (orange) and briefings line 3 (yellow), on the screen's
// black (line 0 colour 5). The label boxes on plane B are nine distinct tiles ($151 to $16E with
// fill $0F5, no mirroring).
//
// Because the pause screen's font and boxes enter video memory only while paused, a hidden copy of
// the console (snapshot of the live one, never touching it) presses Start once a flight is under
// way, and again after a loaded state, to read the look without waiting for the player to pause.

import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { Genesis, buttonMask } from "../../machine/src/genesis.ts";
import { u32 } from "../shared/bytes.ts";
import type { GameStyleFacts } from "../shared/gamestyle.ts";
import { GAME_STYLE_EVENT, gameStyleWatch, readGameStyle } from "../shared/gamestyle.ts";

const MARKS: Record<number, string> = {
  37: "!",
  38: "?",
  39: "&",
  47: ":",
  48: "-",
  49: "#",
  50: ".",
  51: ",",
  52: "'",
};

export const JUNGLE_STYLE: GameStyleFacts = {
  fontTile: 0x0a0,
  lastCode: 52,
  charOf(code) {
    if (code >= 1 && code <= 26) return String.fromCharCode(64 + code);
    if (code >= 27 && code <= 36) return String(code - 27);
    return MARKS[code] ?? "";
  },
  textColour: 6,
  backColour: 3,
  edgeColours: [7],
  shadowColours: [0, 5, 8],
  frameTiles: [0x151, 0x152, 0x153, 0x15a, 0x0f5, 0x15b, 0x167, 0x16d, 0x16e],
  // The pause screen's own use of colour (letter colour 6 on each palette line): figures, page
  // heading and standing order in line 2's green, mission states in line 1's orange, briefings in
  // line 3's yellow, all on the black (line 0, colour 5) of its screen. Low figures turn yellow,
  // then orange, at the ROM table in ../desert-strike/pause.ts (JUNGLE_PAUSE.low).
  accents: { value: [2, 6], alert: [1, 6], caution: [3, 6], story: [3, 6], screen: [0, 5] },
};

/** The helicopter object's pointer ($FF29E8): 0 before a flight starts. */
const HELICOPTER = 0x29e8;
/** Retry interval (ms) until the look has been read (briefings and take-off ignore Start). */
const STYLE_EVERY_MS = 3000;
/** Hidden frames run per live frame while opening the pause screen on the copy. */
const PER_FRAME = 4;
/** Start press and settle wait (the pause screen's palette settles by frame 24 after Start). */
const PRESS_FRAMES = 6;
const WAIT_FRAMES = 60;

/**
 * Watches for Jungle Strike's look both on the live console (when the player pauses) and through
 * a hidden copy once a flight is under way, so the second screen wears the theme without pausing.
 */
export function jungleStyleWatch(now: () => number = () => performance.now()) {
  return (machine: Genesis, feed: WatchFeed): GameWatch => {
    const live = gameStyleWatch(JUNGLE_STYLE)(machine, feed);
    let hidden: Genesis | null = null;
    let phase = 0; // 0: idle, 1: pressing Start, 2: waiting for fade-in
    let left = 0;
    let lastStart = -Infinity;
    let sent = "";

    const flightReady = () => (u32(machine.ram, HELICOPTER) & 0xffffff) !== 0;

    return {
      afterFrame() {
        live.afterFrame();
        if (feed.holding) return;
        const t = now();
        if (phase === 0) {
          if (sent !== "" || t - lastStart < STYLE_EVERY_MS || !flightReady()) return;
          if (readGameStyle(JUNGLE_STYLE, machine.vdp)) return;
          lastStart = t;
          if (!hidden) hidden = new Genesis(machine.rom, { render: false });
          hidden.restore(machine.snapshot());
          phase = 1;
          left = PRESS_FRAMES;
        }
        const m = hidden!;
        for (let n = 0; n < PER_FRAME && phase > 0; n++) {
          m.setButtons(0, phase === 1 ? buttonMask("Start") : 0);
          m.runFrame();
          if (--left > 0) continue;
          if (phase === 1) {
            phase = 2;
            left = WAIT_FRAMES;
          } else {
            phase = 0;
            const look = readGameStyle(JUNGLE_STYLE, m.vdp);
            if (!look) break;
            const key = JSON.stringify(look);
            if (key !== sent) {
              sent = key;
              feed.push(GAME_STYLE_EVENT, { ...look });
            }
          }
        }
      },
      reset() {
        live.reset();
        phase = 0;
        left = 0;
        lastStart = -Infinity;
        sent = "";
      },
    };
  };
}
