// Read only the information on display. In particular a node name or rating
// hidden by the Matrix is left hidden. Nothing here is put into the run log.
import type { Genesis } from "../../machine/src/genesis.ts";
import type { WatchFeed, GameWatch } from "../../machine/src/game.ts";
import { bytesToBase64 } from "../shared/artmap.ts";
import { u16 } from "../shared/bytes.ts";
import { currentScreen, readCounter } from "./fieldguide.ts";
import { shadowrunStyleWatch, sourceTile, SHADOWRUN_STYLE } from "./gamestyle.ts";

export const READOUT_EVENT = "shadowrun-screen";
export interface Readout {
  screen: string;
  image: string;
  item: string;
  lines: string[];
}

const letters = new Map<number, string>();
for (let code = 1; code <= 96; code++) {
  const glyph = sourceTile(code);
  if (!glyph || letters.has(glyph.tile)) continue;
  letters.set(glyph.tile, SHADOWRUN_STYLE.charOf(code));
}
export function displayLine(vram: Uint8Array, y: number, left: number, right: number): string {
  let line = "";
  for (let x = left; x < right; x++) {
    const tile = u16(vram, 0xc000 + y * 128 + x * 2) & 0x7ff;
    line += letters.get(tile) ?? " ";
  }
  return line.trim().replace(/ +/g, " ");
}

// The shop's illustration and the fixer's portrait are flat, single-palette
// rectangles. Reorder and unflip tiles into the same format as the crew.
function picture(m: Genesis, plane: number, x: number, y: number, w: number, h: number, line: number): string {
  const { vram, cram } = m.vdp;
  const bytes = new Uint8Array(32 + w * h * 32);
  for (let i = 0; i < 16; i++) {
    const colour = cram[16 * line + i];
    bytes[i * 2] = colour >> 8;
    bytes[i * 2 + 1] = colour;
  }
  for (let r = 0; r < h; r++)
    for (let c = 0; c < w; c++) {
      const e = u16(vram, plane + (y + r) * 128 + (x + c) * 2);
      if (((e >> 13) & 3) !== line) return "";
      for (let v = 0; v < 8; v++)
        for (let u = 0; u < 4; u++) {
          const b = vram[(e & 2047) * 32 + (e & 4096 ? 7 - v : v) * 4 + (e & 2048 ? 3 - u : u)];
          bytes[32 + (r * w + c) * 32 + v * 4 + u] = e & 2048 ? (b >> 4) | (b << 4) : b;
        }
    }
  return bytesToBase64(bytes);
}
export function readDisplay(m: Genesis): Readout | null {
  const screen = currentScreen(m.ram);
  const v = m.vdp.vram;
  const text = (y: number, l: number, r: number) => displayLine(v, y, l, r);
  if (screen === "matrix") {
    const node = text(1, 23, 38),
      alert = text(4, 3, 17);
    if (!node && !alert) return null;
    return { screen, image: "", item: "", lines: [node, text(2, 23, 38), text(3, 23, 38), alert] };
  }
  if (screen === "programs") {
    const lines = [3, 5, 6, 7, 9, 10].map((y) => text(y, 19, 39));
    // The header uses pre-rendered tiles. The description below it
    // starts with the program name in the normal terminal font.
    const description = text(12, 19, 39);
    lines.push(description.match(/^([A-Za-z-]+) (?:is|can|will) /)?.[1] ?? "");
    return { screen, image: picture(m, 0xc000, 23, 3, 3, 1, 3), item: "", lines };
  }
  if (screen === "shop") {
    const counter = readCounter(m.ram);
    if (!counter || counter.row < 0) return null;
    const item = [counter.shop, counter.section, counter.row].join("/");
    return { screen, item, lines: [text(18, 7, 28), text(19, 7, 28)], image: picture(m, 0xc000, 13, 4, 8, 4, 1) };
  }
  if (screen === "fixer") return { screen, item: "", lines: [], image: picture(m, 0xe000, 2, 4, 7, 9, 3) };
  return null;
}
export function shadowrunWatch(m: Genesis, feed: WatchFeed): GameWatch {
  const theme = shadowrunStyleWatch(m, feed);
  let previous = "";
  return {
    afterFrame() {
      theme.afterFrame();
      if (feed.holding || m.frame % 6 !== 0) return;
      const view = readDisplay(m);
      const key = view ? JSON.stringify(view) : "";
      if (previous !== key) {
        previous = key;
        feed.push(READOUT_EVENT, { view: key });
      }
    },
    reset() {
      theme.reset();
      previous = "";
    },
  };
}
