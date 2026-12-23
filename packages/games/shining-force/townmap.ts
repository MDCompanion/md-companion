// The game has already loaded the town's tile bank. Build only the cells
// the player has seen, leaving tile zero of our own picture for the void.
import type { Genesis } from "../../machine/src/genesis.ts";
import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import { wideRenderer } from "../../wideview/render.ts";
import { composeCell, cramBrightnessSum, encodeArtMap } from "../shared/artmap.ts";
import { u16 } from "../shared/bytes.ts";
import { areaKey } from "./panels.ts";
import { ForceView } from "./wideview.ts";

export const TOWN_MAP = "force_town";
export interface TownMap {
  key: string;
  art: string;
  x: number;
  y: number;
}

function picture(m: Genesis, view: ForceView, town: NonNullable<ForceView["town"]>) {
  const { columns, rows, key } = town;
  const { cram, vram, reg } = m.vdp;
  const grid = new Uint16Array(columns * rows);
  const seen = view.explored.grid(key)!;
  const ids = new Map<number, number>();
  for (let i = 0; i < grid.length; i++) {
    if (!seen.cells[i]) continue;
    const word = view.tile(1, i % columns, Math.floor(i / columns));
    if (!ids.has(word)) ids.set(word, ids.size + 1);
    grid[i] = ids.get(word)!;
  }
  const tileCount = ids.size + 1;
  const tiles = new Uint8Array(tileCount * 64);
  for (const [word, id] of ids) composeCell(vram, word, word, reg[7], false, tiles, id * 64);
  const colours = cram.slice();
  colours[0] = 0;
  return encodeArtMap({
    key: String(key),
    cellsX: columns,
    cellsY: rows,
    width: columns * 8,
    height: rows * 8,
    grid,
    tileCount,
    tiles,
    cram: colours,
    shadowHighlight: false,
  });
}

export function townWatch(m: Genesis, feed: WatchFeed, style: GameWatch): GameWatch {
  let last = "",
    light = -1,
    still = 0;
  function clear() {
    if (last) feed.push(TOWN_MAP, { key: "" });
    last = "";
    light = -1;
    still = 0;
  }
  return {
    reset() {
      style.reset();
      clear();
    },
    afterFrame() {
      style.afterFrame();
      const view = wideRenderer(m)?.map;
      if (!(view instanceof ForceView) || !view.town || feed.holding) {
        clear();
        return;
      }
      const town = view.town;
      if (town.key !== areaKey(m.ram) || !view.explored.grid(town.key)) {
        clear();
        return;
      }
      const brightness = cramBrightnessSum(m.vdp.cram);
      still = brightness === light ? still + 1 : 0;
      light = brightness;
      // A fade changes the palette while the layout already matches.
      if (still < 5 || m.frame % 6 !== 0) return;
      const stamp = [town.key, town.version, u16(m.ram, 0xf8d2)].join("/");
      if (stamp === last) return;
      last = stamp;
      feed.push(TOWN_MAP, { key: String(town.key) }, picture(m, view, town));
    },
  };
}
