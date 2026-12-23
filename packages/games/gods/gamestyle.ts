import type { Genesis } from "../../machine/src/genesis.ts";
import { layoutFrame, GAME_STYLE_EVENT, type GameStyleFacts, readGameStyle, contrast } from "../shared/gamestyle.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { level, word, watch } from "./wideview.ts";

// The shop's message box starts at $781, with 0 at $7AA and A at $7B4.
// The counters overwrite those tiles, so take their source from the cartridge.
export const facts: GameStyleFacts = {
  fontTile: 0x7a9,
  lastCode: 36,
  charOf: (i) => (i > 0 && i <= 36 ? String.fromCharCode(i <= 10 ? 47 + i : 54 + i) : ""),
  textColour: 14,
  edgeColours: [10, 11, 12],
  shadowColours: [8, 9, 13, 15],
  backColour: 1,
  frameTiles: [0x781, 0x782, 0x78a, 0x78b, 0x79a, 0x78d, 0x790, 0x791, 0x799],
};
export function readLook(rom: Uint8Array, cram: Uint16Array, line: number) {
  const vram = new Uint8Array(65536);
  const start = 0xbed94;
  vram.set(rom.subarray(start, start + 32 * (0x7ce - 0x781)), 0x781 * 32);
  // The top and bottom of the real box each repeat an eight-tile motif.
  // Present a single repeat to the shared nine-tile reader.
  layoutFrame(vram, facts.frameTiles!, line);
  return readGameStyle(facts, { vram, cram, reg: new Uint8Array(24) });
}
export function panelsWatch(m: Genesis, feed: WatchFeed): GameWatch {
  const map = watch(m, feed);
  let previous = "",
    sent = "",
    shop = "";
  return {
    afterFrame() {
      map.afterFrame();
      if (feed.holding) return;
      const w = m.vdp.vram;
      const buying = word(w, 0xdc00) === 0xe781 && word(w, 0xdc4e) === 0xe78a;
      const now = buying ? "1" : "0";
      if (now !== shop) {
        feed.push("gods_shop", { on: now });
        shop = now;
      }
      if (m.frame % 20 || (!buying && !level(m.ram))) return;
      const look = readLook(m.rom, m.vdp.cram, buying ? 3 : 1);
      const key = look?.palette ?? "";
      if (look && key === previous && key !== sent && contrast(look.text, look.back) >= 4.5) {
        feed.push(GAME_STYLE_EVENT, { ...look });
        sent = key;
      }
      previous = key;
    },
    reset() {
      map.reset();
      previous = sent = shop = "";
    },
  };
}
