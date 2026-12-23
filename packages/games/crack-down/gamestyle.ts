import type { Genesis } from "../../machine/src/genesis.ts";
import type { WatchFeed } from "../../machine/src/game.ts";
import { GAME_STYLE_EVENT, readGameStyle, type GameStyleFacts } from "../shared/gamestyle.ts";

export const CRACK_STYLE: GameStyleFacts = {
  fontTile: 0,
  lastCode: 0x44,
  charOf(code) {
    if (code >= 1 && code <= 10) return String(code - 1);
    if (code >= 11 && code <= 36) return String.fromCharCode(code + 54);
    if (code >= 37 && code <= 62) return String.fromCharCode(code + 60);
    return ({ 64: ".", 66: "!", 67: ",", 68: "-" } as Record<number, string>)[code] ?? "";
  },
  textColour: 14,
  backColour: 15,
  // The lower counter box on the window plane. Its foot spans two
  // rows. Keep the inner corners and take the rail from the next row.
  frameTiles: [0xba, 0xbb, 0xbc, 0xb7, 0x3f, 0xb8, 0xc4, 0xcb, 0xc5],
};

// The other half of the same palette line cycles even when standing
// still. Only wait for the inks actually used by the letters and frame.
export function counterWatch(machine: Genesis, sink: WatchFeed) {
  let frames = 0,
    previous = "",
    sent = "";
  return {
    afterFrame() {
      if (++frames % 30 || sink.holding) return;
      const colours = machine.vdp.cram.subarray(56, 64).join(",");
      if (colours !== previous) {
        previous = colours;
        return;
      }
      if (colours === sent) return;
      const view = readGameStyle(CRACK_STYLE, machine.vdp);
      if (!view || view.text !== "#cccccc" || view.back !== "#000000") return;
      sink.push(GAME_STYLE_EVENT, { ...view });
      sent = colours;
    },
    reset() {
      frames = 0;
      previous = sent = "";
    },
  };
}
