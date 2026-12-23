import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { Genesis } from "../../machine/src/genesis.ts";
import { GAME_STYLE_EVENT, readGameStyle } from "../shared/gamestyle.ts";
import type { GameStyleFacts } from "../shared/gamestyle.ts";
import { enemyMeter } from "./status.ts";

export const STYLE: GameStyleFacts = {
  fontTile: 0,
  lastCode: 36,
  charOf: (code) => " 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"[code] ?? "",
  textColour: 13,
  backColour: 1,
  shadowColours: [0],
  // The small box round the special item, mirrored horizontally and vertically.
  frameTiles: [0x522, 0x523, 0xd22, 0x524, 0x500, 0xd24, 0x1522, 0x1523, 0x1d22],
  accents: { life: [0, 11], metal: [0, 2] },
};

const end = 37 * 32;
export function titleFont(vram: Uint8Array): Uint8Array | null {
  // Only the opening and menus have the whole alphabet. Check every tile,
  // including the empty last row, before holding it for the status window.
  for (let at = 32; at < end; at += 32) {
    let ink = false;
    for (let i = at; i < at + 32; i++) {
      const b = vram[i];
      if (!b) continue;
      if (i >= at + 28 || (b !== 13 && b !== 0xd0 && b !== 0xdd)) return null;
      ink = true;
    }
    if (!ink) return null;
  }
  return vram.slice(32, end);
}

/** The title font from a second machine run from power-on (it is in video memory by frame 91), for a game loaded from a saved position before the title showed. */
export function fontFromPowerOn(rom: Uint8Array): Uint8Array | null {
  const scratch = new Genesis(rom);
  for (let f = 1; f <= 200; f++) {
    scratch.runFrame();
    const font = f % 10 ? null : titleFont(scratch.vdp.vram);
    if (font) return font;
  }
  return null;
}

export function windowStyle(vdp: Genesis["vdp"], font: Uint8Array) {
  if (vdp.reg[18] !== 4 || vdp.vram[0xb001] !== 0x1f || vdp.cram[13] !== 0xeee) return null;
  const vram = vdp.vram.slice();
  vram.set(font, 32);
  return readGameStyle(STYLE, { vram, reg: vdp.reg, cram: vdp.cram });
}

export const METER = "bloodlines_enemy";
export function watch(machine: Genesis, feed: WatchFeed): GameWatch {
  let font: Uint8Array | null = null;
  let sent = false;
  let booted = false;
  let previous = -1;
  const vdp = machine.vdp;
  return {
    afterFrame() {
      if (!font && machine.frame % 10 === 0) font = titleFont(vdp.vram);
      if (feed.holding || vdp.reg[18] !== 4) return;
      if (!font && !booted) {
        booted = true;
        font = fontFromPowerOn(machine.rom);
      }
      const enemy = enemyMeter(vdp.vram);
      if (previous !== enemy) {
        previous = enemy;
        feed.push(METER, { enemy: String(enemy) });
      }
      if (!sent && font && machine.frame % 10 === 0) {
        const style = windowStyle(vdp, font);
        if (style) {
          feed.push(GAME_STYLE_EVENT, { ...style });
          sent = true;
        }
      }
    },
    reset() {
      sent = false;
      previous = -1;
    },
  };
}
