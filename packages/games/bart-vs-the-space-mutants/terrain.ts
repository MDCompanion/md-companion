import { artMapWatch } from "../shared/artmap.ts";
import { u16, u32 } from "../shared/bytes.ts";
import { gameStyleWatch } from "../shared/gamestyle.ts";
import { BART_STYLE } from "./gamestyle.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import type { WatchFeed } from "../../machine/src/game.ts";
import {
  CAMERA_X,
  LAYOUT_POINTER,
  levelColumns,
  streetEntry,
  streetRows,
  streetTables,
  streetMismatches,
  MISMATCH_LIMIT,
} from "./wideview.ts";

export const area = (r: Uint8Array) => "bart-" + u32(r, LAYOUT_POINTER);
export const camera = (r: Uint8Array) => u16(r, CAMERA_X);
const terrain = artMapWatch(
  {
    inPlay: (m) => !m.ram[5] && streetTables(m),
    prepare: (m) => streetMismatches(m, MISMATCH_LIMIT) <= MISMATCH_LIMIT,
    areaKey: (_, r) => area(r),
    areaSize: (_, r) => [levelColumns(r) * 8, streetRows(r) * 8],
    cell: (rom, r, _, x, y) => streetEntry(rom, r, x, y),
  },
  { rowsPerFrame: 4 },
);
export function watch(m: Genesis, sink: WatchFeed) {
  const a = terrain(m, sink),
    b = gameStyleWatch(BART_STYLE)(m, sink);
  return {
    afterFrame() {
      a.afterFrame();
      b.afterFrame();
    },
    reset() {
      a.reset();
      b.reset();
    },
  };
}
