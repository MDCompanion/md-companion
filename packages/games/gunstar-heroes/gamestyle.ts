import type { Genesis } from "../../machine/src/genesis.ts";
import { layoutFrame, GAME_STYLE_EVENT, type GameStyleFacts, readGameStyle, contrast } from "../shared/gamestyle.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { watch } from "./map.ts";
import { playing } from "./wideview.ts";
import { u16 } from "../shared/bytes.ts";

// The top strip has no frame. Use its actual fill cell on every side.
// The join prompt has A at $5E0, the score has zero at $7ED ($ADDE).
export const facts: GameStyleFacts = {
  fontTile: 0x5df,
  lastCode: 38,
  charOf: (i) =>
    i > 0 && i <= 26 ? String.fromCharCode(64 + i) : i === 27 ? "?" : i === 28 ? "!" : i >= 29 && i <= 38 ? String(i - 29) : "",
  textColour: 15,
  backColour: 8,
  shadowColours: [7],
  frameTiles: Array.from({ length: 9 }, (_, i) => 0x700 + i),
};
export function readLook(rom: Uint8Array, source: Uint8Array, cram: Uint16Array) {
  // Place the two disjoint ranges side by side for the shared font reader.
  const vram = new Uint8Array(65536);
  // With two players there is no join prompt. Its letters still
  // come from the same cartridge, including the final question and exclamation marks.
  vram.set(rom.subarray(0xd5c1e, 0xd5c1e + 28 * 32), 0x5e0 * 32);
  vram.set(source.subarray(0x7ed * 32, 0x7f7 * 32), 0x5fc * 32);

  layoutFrame(vram, facts.frameTiles!, 7);
  for (const tile of facts.frameTiles!) vram.set(source.subarray(0x7eb * 32, 0x7ec * 32), tile * 32);
  return readGameStyle(facts, { vram, cram, reg: new Uint8Array(24) });
}
export function panelsWatch(m: Genesis, feed: WatchFeed): GameWatch {
  const map = watch(m, feed);
  let previous = "",
    sent = false;
  return {
    afterFrame() {
      map.afterFrame();
      if (sent || feed.holding || m.frame % 20 || !playing(m.ram) || u16(m.vdp.vram, 0xd000) !== 0xe7eb) return;
      const style = readLook(m.rom, m.vdp.vram, m.vdp.cram);
      const key = style ? style.text + style.back + style.glyphs : "";
      if (style && key === previous && contrast(style.text, style.back) >= 4.5) {
        feed.push(GAME_STYLE_EVENT, { ...style });
        sent = true;
      }
      previous = key;
    },
    reset() {
      map.reset();
      previous = "";
      sent = false;
    },
  };
}
