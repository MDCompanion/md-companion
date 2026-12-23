// The opening story has an unframed alphabet. The HUD keeps only digits.
// Read the same alphabet and palette earlier in the intro, before Start
// can skip the story. test/style.test.ts compares it with the story's letters.
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { Genesis } from "../../machine/src/genesis.ts";
import { GAME_STYLE_EVENT, type GameStyleFacts, type GameStyleView, readUnframedStyle } from "../shared/gamestyle.ts";
import { u16 } from "../shared/bytes.ts";
import { GAME_MODE } from "./wideview.ts";

const chars = " ABCDEFGHIJKLMNOPQRSTUVWXYZ·1234567890.',!?";
export const kidStyle: GameStyleFacts = {
  fontTile: 0x7d2,
  lastCode: chars.length - 1,
  charOf: (code) => (code > 0 ? (chars[code] ?? "") : ""),
  textColour: 1,
  backColour: 0,
  edgeColours: [2],
  frameTiles: Array.from({ length: 9 }, (_, i) => 0x100 + i),
};

export function openingStyle(source: Uint8Array, cram: Uint16Array): GameStyleView | null {
  // No border. Give the shared frame reader nine empty tiles on a
  // separate plane, with the palette line of the story's letters.
  return readUnframedStyle(kidStyle, source, cram, 2);
}

export function styleWatch(machine: Genesis, feed: WatchFeed): GameWatch {
  let look: GameStyleView | null | undefined;
  let intro: Genesis | undefined;
  let sent = false;
  return {
    afterFrame() {
      if (sent || feed.holding) return;
      if (look === undefined) {
        // A saved position can start well after the font was overwritten.
        // Advance a separate, untouched boot only when we missed the intro.
        if (!intro && machine.frame < 650) return;
        if (!intro && (machine.frame > 650 || u16(machine.ram, GAME_MODE) !== 0x18)) intro = new Genesis(machine.rom);
        if (intro) {
          intro.runFrame();
          if (intro.frame < 650) return;
        }
        const m = intro ?? machine;
        look = u16(m.ram, GAME_MODE) === 0x18 ? openingStyle(m.vdp.vram, m.vdp.cram) : null;
        intro = undefined;
      }
      if (look) feed.push(GAME_STYLE_EVENT, { ...look });
      sent = true;
    },
    reset() {
      sent = false;
    },
  };
}
