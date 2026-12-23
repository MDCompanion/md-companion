// Phantasy Star II's game-art map of a town, the open field or a dungeon floor for the Map panel
// (packages/games/shared/artmap.ts, as Phantasy Star IV uses it). The cells come from the wide
// view's copy of the current map (wideview.ts `MapCopy`): the whole map is in work RAM, dungeon
// floors as towns, so the picture is composed from it once the
// screen has settled. A floor's own record (dungeon.ts) still says which blocks have been seen.
//
// On a dungeon floor the floor is plane B's layout ($FF9000) scrolled by the words that are plane
// A's camera in a town ($FFF71E, $FFF71C), while the words read as plane B's camera stay 0, and
// plane A holds an overlay (pipes, catwalk rails) that matches neither layout at any offset
// (measured on Shure's first floor, map 23: the floor layout agrees with the console's plane B
// name table on every cell on screen). So a floor's picture is that layout alone, overlay left out.

import type { Genesis } from "../../machine/src/genesis.ts";
import { artMapWatch } from "../shared/artmap.ts";
import type { ArtMapFacts } from "../shared/artmap.ts";
import { isDungeon } from "./dungeon.ts";
import { MapCopy } from "./wideview.ts";

/** Cell rows composed per frame: Paseo (64 rows) in one frame, the open field (256) in 4. */
const ROWS_PER_FRAME = 64;

/** True while `copy` holds a map on screen (a town, the field or a dungeon floor). */
export function onPlayMap(copy: MapCopy): boolean {
  return copy.valid && copy.onMap;
}

/** Phantasy Star II's `ArtMapFacts`: the probe answers questions, the frozen copy is the one a build reads. */
export function ps2ArtMapFacts(): ArtMapFacts {
  const probe = new MapCopy();
  const frozen = new MapCopy();
  return {
    areaSize(_rom, ram) {
      probe.take(ram);
      return probe.valid ? [probe.columns << 5, probe.rows << 5] : null;
    },
    areaKey(_rom, ram) {
      probe.take(ram);
      return probe.valid ? `ps2:${probe.map}:${probe.columns}x${probe.rows}` : "";
    },
    inPlay(machine) {
      probe.take(machine.ram);
      return onPlayMap(probe);
    },
    prepare(machine) {
      frozen.take(machine.ram);
      return onPlayMap(frozen);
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
      // Plane B's cells relative to plane A's: the two cameras' difference, in cells (a floor is drawn from one layout).
      if (isDungeon(frozen.map)) return [0, 0];
      return [(frozen.cameraX[1]! - frozen.cameraX[0]!) >> 3, (frozen.cameraY[1]! - frozen.cameraY[0]!) >> 3];
    },
    cell(_rom, _ram, layer, cellX, cellY) {
      // A floor: its one layout for both layers, so the picture is that layout whatever tile 0 holds.
      return frozen.tile(isDungeon(frozen.map) ? 1 : layer, cellX, cellY);
    },
  };
}

/** `GameModule.watch` for Phantasy Star II: builds the art map of a town, the field or a floor once settled. */
export function watch(machine: Genesis, sink: Parameters<ReturnType<typeof artMapWatch>>[1]) {
  return artMapWatch(ps2ArtMapFacts(), { rowsPerFrame: ROWS_PER_FRAME })(machine, sink);
}
