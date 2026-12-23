import { Genesis, buttonMask } from "../../machine/src/genesis.ts";
import { versionRegister, type GameWatch, type WatchFeed } from "../../machine/src/game.ts";
import { readGameStyle, steadyStyleWatch, type GameStyleFacts } from "../shared/gamestyle.ts";
import { u16 } from "../shared/bytes.ts";
import { region } from "./builds.ts";
import { party } from "./animals.ts";

export const CENTY_STYLE: GameStyleFacts = {
  fontTile: 0x40,
  lastCode: 26,
  charOf: (c) => String.fromCharCode(c + 64),
  textColour: 15,
  backColour: 14,
  shadowColours: [8, 13],
  frameTiles: [0xc0, 0x1a, 0x8c0, 0xc2, 0x20, 0x8c2, 0xd3, 0xd5, 0x8d3],
  frameLine: 2,
  accents: { vine: [2, 12] },
};
function windowOpen(vram: Uint8Array) {
  return u16(vram, 0x2a80) === 0xc0c2 && u16(vram, 0x2d00) === 0xc0d3;
}
export function menuStyle(vram: Uint8Array, cram: Uint16Array) {
  return windowOpen(vram) && cram[47] === 0xeee && cram[46] === 0x442
    ? readGameStyle(CENTY_STYLE, { vram, cram, reg: new Uint8Array(0) })
    : null;
}
export function watch(machine: Genesis, feed: WatchFeed): GameWatch {
  let hidden: Genesis | null = null,
    remaining = 0,
    previous = "";
  const theme = steadyStyleWatch(machine, feed, menuStyle, {
    resetOnRewind: true,
    clearFallback() {
      hidden = null;
      remaining = 0;
    },
    fallback(misses, sample) {
      if (!hidden) {
        if (misses < 2 || remaining < 0 || !u16(machine.ram, 0xac00) || !party(machine.ram)) return;
        hidden = new Genesis(machine.rom, { version: versionRegister(region(machine.rom)) });
        hidden.restore(machine.snapshot());
        hidden.setButtons(0, buttonMask("Start"));
        remaining = 105;
      }
      hidden.runFrame();
      hidden.setButtons(0, 0);
      if ((windowOpen(hidden.vdp.vram) && sample(hidden)) || --remaining <= 0) {
        hidden = null;
        remaining = -1;
      }
    },
  });
  return {
    reset() {
      previous = "";
      theme.reset();
    },
    afterFrame() {
      if (feed.holding) return;
      theme.afterFrame();
      const r = machine.ram;
      const menu = !u16(r, 0xac00) && windowOpen(machine.vdp.vram);
      const key = [
        menu,
        u16(r, 0xfe72),
        u16(r, 0xfe74),
        menu ? u16(r, 0xb648) : -1,
        menu ? u16(r, 0xb646) : -1,
        menu ? u16(r, 0xb64e) : -1,
      ].join();
      if (previous === key) return;
      previous = key;
      feed.push("panel_refresh", { animals: menu ? "1" : "0" });
    },
  };
}
