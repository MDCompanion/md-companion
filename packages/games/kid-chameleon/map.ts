import type { GameWatch, WatchFeed } from "../../machine/src/game.ts";
import type { Genesis } from "../../machine/src/genesis.ts";
import { type EccoMapFacts, eccoMapWatch } from "../shared/eccomap.ts";
import { s16, u16 } from "../shared/bytes.ts";
import { isDark } from "../shared/fog.ts";
import {
  GAME_MODE,
  MODE_PLAY,
  CAMERA_X,
  CAMERA_Y,
  LAYOUT,
  WIDTH_BLOCKS,
  HEIGHT_BLOCKS,
  layoutEntry,
  blankPattern,
  levelReady,
} from "./wideview.ts";

export const LEVEL = 0xfc44;
export const KID_X = 0xfa2c;
export const KID_Y = 0xfa2e;

export const facts: EccoMapFacts = {
  levelSize(r) {
    const w = u16(r, WIDTH_BLOCKS),
      h = u16(r, HEIGHT_BLOCKS);
    if (u16(r, GAME_MODE) !== MODE_PLAY || !w || !h || LAYOUT + w * h * 2 > r.length) return null;
    return [w * 16, h * 16];
  },
  camera: (r) => [s16(r, CAMERA_X), s16(r, CAMERA_Y)],
  cell: (rom, r, _layer, x, y) => layoutEntry(rom, r, x, y),
  ecco: (r) => ({ x: u16(r, KID_X), y: u16(r, KID_Y), angle: 90 }),
  levelKey: (r) => "kid-" + u16(r, LEVEL),
  inPlay: (m) => levelReady(m) && !isDark(m) && !!facts.levelSize(m.ram),
  rockLines: 0,
};

export function watch(machine: Genesis, feed: WatchFeed): GameWatch {
  // Empty plane B must use a transparent pattern. Tile zero holds other data.
  let blank = -1;
  return eccoMapWatch(
    {
      ...facts,
      // A changed block triggers a fresh build. Keep the previous picture of
      // this level on screen until its replacement arrives.
      levelKey(r) {
        const end = Math.min(r.length, LAYOUT + 2 * u16(r, WIDTH_BLOCKS) * u16(r, HEIGHT_BLOCKS));
        let hash = 0;
        for (let i = LAYOUT; i < end; i++) hash = (Math.imul(hash, 31) + r[i]) | 0;
        return facts.levelKey(r) + "-" + hash;
      },
      inPlay(m) {
        blank = -1;
        return facts.inPlay(m);
      },
      cell(rom, r, layer, x, y) {
        if (layer === 0) return layoutEntry(rom, r, x, y);
        if (blank < 0) blank = blankPattern(machine.vdp.vram);
        return blank;
      },
    },
    () => [1, 1],
  )(machine, {
    push(kind, fields, data) {
      if (kind === "ecco_map") fields = { ...fields, key: facts.levelKey(machine.ram) };
      feed.push(kind, fields, data);
    },
  });
}
