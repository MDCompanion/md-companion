// Phantasy Star III's game-art map of a town, a castle, an indoor map or the open field for the Map
// panel (packages/games/shared/artmap.ts, as Phantasy Star II and IV use it). The cells come from
// the wide view's copy of the current map (wideview.ts `LAYOUT`): the whole map is in work RAM as two
// block layouts, so the picture is composed from a copy frozen once the screen has settled.
//
// Settling: this game cycles colours of palette line 0 that differ in brightness (measured on saved
// positions, 600 frames each: entries 8, 9, 10, 12 and 14 on the open field, 4 to 7 and 15 in the
// first town), so the whole brightness sum never holds long. The build waits instead on lines 1 to 3,
// which held still there and still move with every fade. The picture keeps one phase of the cycle.
//
// A picture is built only in free play: the screen is the main game's ($FFD012), plane B at full
// resolution ($FFD222 = 0), no battle or text box (the window routine $FFD284 reads $FFxx), the
// routine word $FFD014 at 4 (0 while a map changes, when the number is new and the rest still old),
// and not the battle scene (562), whose background passes the map test.

import type { Genesis } from "../../machine/src/genesis.ts";
import { artMapWatch, cramBrightnessSum } from "../shared/artmap.ts";
import type { ArtMapFacts } from "../shared/artmap.ts";
import { BlockMapCopy } from "../shared/blockmap.ts";
import { u16 as word } from "../shared/bytes.ts";
import { LAYOUT } from "./wideview.ts";
import { BATTLE_SCENE, ROUTINE, ROUTINE_PLAY, SCENE, WINDOW_ROUTINE } from "./panels.ts";

/** Cell rows composed per frame: the open field (192 rows) in 3 frames. */
const ROWS_PER_FRAME = 64;
/** The first colour the settling sum counts: palette lines 1 to 3 (line 0 cycles). */
const SETTLE_FROM = 16;

/** The art map's key for a map of `columns` x `rows` blocks (the page's observer matches it). */
export function ps3AreaKey(map: number, columns: number, rows: number): string {
  return `ps3:${map}:${columns}x${rows}`;
}

/** True while the game walks a map (free play, nothing over it), so the map in work RAM is whole. */
export function inFreePlay(ram: Uint8Array): boolean {
  return (
    LAYOUT.onMap(ram) &&
    (word(ram, WINDOW_ROUTINE) & 0x8000) !== 0 &&
    word(ram, ROUTINE) === ROUTINE_PLAY &&
    word(ram, SCENE) !== BATTLE_SCENE
  );
}

/** Phantasy Star III's `ArtMapFacts`: the probe answers questions, the frozen copy is the one a build reads. */
export function ps3ArtMapFacts(): ArtMapFacts {
  const probe = new BlockMapCopy(LAYOUT);
  const frozen = new BlockMapCopy(LAYOUT);
  return {
    areaSize(_rom, ram) {
      probe.take(ram);
      return probe.valid ? [probe.columns << 5, probe.rows << 5] : null;
    },
    areaKey(_rom, ram) {
      probe.take(ram);
      return probe.valid ? ps3AreaKey(probe.map, probe.columns, probe.rows) : "";
    },
    inPlay: (machine) => inFreePlay(machine.ram),
    prepare(machine) {
      frozen.take(machine.ram);
      return frozen.valid && inFreePlay(machine.ram);
    },
    layoutStamp(_rom, ram) {
      // The two layouts (FNV-1a): another map's, not the same map scrolled.
      probe.take(ram);
      let h = 0x811c9dc5;
      const bytes = probe.columns * probe.rows;
      for (const layout of probe.layouts) for (let i = 0; i < bytes; i++) h = Math.imul(h ^ layout[i]!, 0x01000193);
      return h >>> 0;
    },
    bgOffset() {
      // Plane B's cells relative to plane A's: the two cameras' difference, in cells.
      return [(frozen.cameraX[1]! - frozen.cameraX[0]!) >> 3, (frozen.cameraY[1]! - frozen.cameraY[0]!) >> 3];
    },
    cell: (_rom, _ram, layer, cellX, cellY) => frozen.tile(layer, cellX, cellY),
    settleSum: (cram) => cramBrightnessSum(cram, SETTLE_FROM),
  };
}

/** `GameModule.watch` for Phantasy Star III: builds the art map of the map walked once settled. */
export function watch(machine: Genesis, sink: Parameters<ReturnType<typeof artMapWatch>>[1]) {
  return artMapWatch(ps3ArtMapFacts(), { rowsPerFrame: ROWS_PER_FRAME })(machine, sink);
}
