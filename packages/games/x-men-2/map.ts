// The map samples the console window, even when Fill is off. One colour
// per visible 8-pixel cell. The panel never gets unseen layout or graphics.
import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { PageObserver } from "../../companion-kit/src/pagepanels.ts";
import { composeCell, cramPaletteRgb } from "../shared/artmap.ts";
import { s16 } from "../shared/bytes.ts";
import { viewCells } from "../shared/explored.ts";
import { isDark } from "../shared/fog.ts";
import { type GameStyleView, gameStyleFromEvent } from "../shared/gamestyle.ts";
import { RAM, xmenView, type XMenView } from "./status.ts";
import { contradictions, mapBlocks, planeCell, shown, stagePlane } from "./wideview.ts";

const EVENT = "xmen_window";
export interface SeenMap {
  stage: string;
  width: number;
  height: number;
  rows: string[];
  left: number;
  top: number;
  x: number;
  y: number;
}
export interface PanelView {
  status: XMenView;
  map: SeenMap | null;
  gameStyle: GameStyleView | null;
}

export function watch(m: Genesis, feed: WatchFeed): GameWatch {
  let stage = "";
  let frame = 0;
  let lastLeft = NaN,
    lastTop = NaN;
  const clear = () => {
    if (stage) feed.push(EVENT, {});
    stage = "";
    lastLeft = lastTop = NaN;
    frame = 0;
  };
  const pixels = new Uint8Array(64);
  return {
    reset: clear,
    afterFrame() {
      if (frame++ % 6) return;
      const { ram, vdp } = m;
      const current = xmenView(ram);
      if (stage && current.stage !== stage) clear();
      if (!current.on || isDark(m)) return;
      // Ignore the dark start of a fade. At least one channel must have
      // reached five out of the chip's seven steps before we keep colours.
      if (!vdp.cram.some((c) => (c & 14) >= 10 || (c & 224) >= 160 || (c & 3584) >= 2560)) return;
      // Even in the falling room, plane A holds the ground. The column
      // scroll there belongs to the backdrop. Only sample verified ground.
      const layer = Math.max(0, stagePlane(ram));
      const size = mapBlocks(ram, layer);
      if (!size) return;
      const width = size[0] * 4,
        height = size[1] * 4;
      const [left, top] = shown(m, layer);
      if (left === lastLeft && top === lastTop) return;
      if (contradictions(m, layer)) return;
      const rect = viewCells(left, top, width, height);
      if (!rect) return;
      const { x0, y0, x1, y1 } = rect;
      const palette = cramPaletteRgb(vdp.cram);
      const data = new Uint8Array((x1 - x0 + 1) * (y1 - y0 + 1) * 2);
      const h = (vdp.reg[13] & 63) << 10;
      const chipX = -s16(vdp.vram, h + layer * 2);
      const colours = new Map<number, number>();
      let index = 0;
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const cell = planeCell(m, layer, x + (chipX >> 3) - (left >> 3), y);
          let colour = colours.get(cell);
          if (colour === undefined) {
            composeCell(vdp.vram, cell, cell, vdp.reg[7], false, pixels, 0);
            let r = 0,
              g = 0,
              b = 0;
            for (const pixel of pixels) {
              r += palette[pixel * 3];
              g += palette[pixel * 3 + 1];
              b += palette[pixel * 3 + 2];
            }
            // One printable character per cell on the panel. A space is unseen.
            colour = 0x1000 | ((r >> 10) << 8) | ((g >> 10) << 4) | (b >> 10);
            colours.set(cell, colour);
          }
          data[index++] = colour >> 8;
          data[index++] = colour;
        }
      stage = current.stage;
      lastLeft = left;
      lastTop = top;
      feed.push(EVENT, { stage, width: String(width), height: String(height), left: String(left), top: String(top) }, data);
    },
  };
}

export function observer(): PageObserver<PanelView> {
  let map: SeenMap | null = null;
  let gameStyle: GameStyleView | null = null;
  let status = xmenView(new Uint8Array(65536));
  let x = 0,
    y = 0;
  return {
    take(_frame, ram, events) {
      if (ram) {
        status = xmenView(ram);
        const p = RAM.player1;
        x = (s16(ram, p + 0x4e) + s16(ram, p + 0x52)) / 16;
        y = (s16(ram, p + 0x4c) + s16(ram, p + 0x50)) / 16;
      }
      for (const e of events) {
        gameStyle = gameStyleFromEvent(e) ?? gameStyle;
        const { kind, fields, data } = e;
        if (kind !== EVENT) continue;
        const stage = fields.stage;
        if (!stage) {
          map = null;
          continue;
        }
        const width = Number(fields.width),
          height = Number(fields.height),
          left = Number(fields.left),
          top = Number(fields.top);
        const rect = viewCells(left, top, width, height);
        if (!rect) continue;
        const { x0, y0, x1, y1 } = rect;
        if (data.length !== (x1 - x0 + 1) * (y1 - y0 + 1) * 2) continue;
        const rows =
          map?.stage === stage && map.width === width && map.height === height ? map.rows.slice() : Array<string>(height).fill("");
        let i = 0;
        for (let row = y0; row <= y1; row++) {
          let strip = "";
          // Keep the first colour. Cycling palettes and fades must not repaint the trail.
          for (let col = x0; col <= x1; col++, i += 2) {
            const old = rows[row][col];
            strip += old && old !== " " ? old : String.fromCharCode((data[i] << 8) | data[i + 1]);
          }
          rows[row] = rows[row].slice(0, x0).padEnd(x0) + strip + rows[row].slice(x1 + 1);
        }
        map = { stage, width, height, rows, left: left / 8, top: top / 8, x, y };
      }
    },
    views: () => ({ status, map: status.on && map?.stage === status.stage ? { ...map, x, y } : null, gameStyle }),
  };
}
