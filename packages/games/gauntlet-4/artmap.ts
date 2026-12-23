// Gauntlet IV's maze in the game's own art for the Map panel, and the companion that feeds the
// panel: the picture, plus the maze from work RAM (panels.ts) for the marks drawn over it and for
// the simple map.
//
// In play the planes are 64 x 64 cells, the same size as the 32 x 32 maze of 16-pixel squares, and
// the game keeps the whole maze painted in the name table at $E000 (both planes use it): every cell of
// the plane equals the maze's own painter (maze.ts cellName with the group found on the plane; checked
// on level 1). So the shared builder (shared/artmap.ts) takes the plane's cells as they are, with the
// tiles and colours in video memory. Keys and the things to pick up are sprites, not in the picture:
// the panel marks them from work RAM.
//
// A picture is taken only while a maze is in play (wideview.ts inMaze) and lit. The
// area's key holds a sum of the layout bytes that are painted as walls, doors, exits and fixed
// pieces, so opening a door builds the picture again, while a key or a thing picked up does not.

import type { Genesis } from "../../machine/src/genesis.ts";
import type { HookEvent } from "../../companion-kit/src/memory/source.ts";
import type { WatchFeed } from "../../machine/src/game.ts";
import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import { statusView } from "./status.ts";
import type { G4Status } from "./status.ts";
import { ART_STORE_KEY, artMapWatch, artPictureFromEvent, rememberArtPicture } from "../shared/artmap.ts";
import type { ArtMapFacts } from "../shared/artmap.ts";
import { gameStyleFromEvent } from "../shared/gamestyle.ts";
import type { GameStyleView } from "../shared/gamestyle.ts";
import { isDark } from "../shared/fog.ts";
import { MAZE, MAZE_SIDE, planeName } from "./maze.ts";
import { MAZE_KIND, MAZE_OFF, SQUARE, kindOfByte, mazeView } from "./panels.ts";
import type { MazeView } from "./panels.ts";
import { MODE, inMaze } from "./wideview.ts";

/** The whole maze in pixels, each way. */
export const MAZE_PIXELS = MAZE_SIDE * SQUARE;

/** A sum of the layout bytes painted into the plane for good (walls, doors, exits, fixed pieces), FNV-1a. */
export function layoutStamp(ram: Uint8Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < MAZE_SIDE * MAZE_SIDE; i++) {
    const b = ram[MAZE + i];
    const k = kindOfByte(b);
    const v = k === MAZE_KIND.floor || k === MAZE_KIND.key || k === MAZE_KIND.thing ? 0 : b;
    h = Math.imul(h ^ v, 0x01000193);
  }
  return h >>> 0;
}

export const mazeInPlay = (machine: Genesis): boolean => inMaze(machine) && !isDark(machine);

/** Gauntlet IV's facts for the shared builder: the whole plane, which is the whole maze. */
export function gauntletArtMapFacts(): ArtMapFacts {
  // The builder gives the machine only to inPlay and prepare; cell() reads the plane through it.
  let machine: Genesis | null = null;
  const ready = (m: Genesis) => {
    machine = m;
    return mazeInPlay(m);
  };
  return {
    areaSize: (_rom, ram) => (ram[MODE] !== 0 ? [MAZE_PIXELS, MAZE_PIXELS] : null),
    areaKey: (_rom, ram) => `g4:${layoutStamp(ram).toString(36)}`,
    layoutStamp: (_rom, ram) => layoutStamp(ram),
    inPlay: ready,
    prepare: ready,
    // Plane A and plane B both read the table at $E000 in play, so both layers are the same cell.
    cell: (_rom, _ram, _layer, cellX, cellY) => (machine ? planeName(machine, cellX, cellY) : 0),
  };
}

/** `GameModule.watch` for Gauntlet IV: the maze's picture, built a few rows a frame once play has settled. */
export function watch(machine: Genesis, sink: WatchFeed) {
  return artMapWatch(gauntletArtMapFacts(), { rowsPerFrame: 16 })(machine, sink as never);
}

export interface G4ArtView {
  on: boolean;
  key: string;
  width: number;
  height: number;
  storeKey: string;
  storeReady: boolean;
}

export interface G4Views {
  maze: MazeView;
  art: G4ArtView;
  /** The players in play for the Status panel (status.ts); null outside a maze. */
  status: G4Status | null;
  /** The game look its watcher sends (gamestyle.ts); null until one is read. */
  gameStyle: GameStyleView | null;
}

export const ART_OFF: G4ArtView = { on: false, key: "", width: 0, height: 0, storeKey: ART_STORE_KEY, storeReady: false };

/** Gauntlet IV's companion in the page: work RAM and the builder's pictures in, the Map and Status panels' views out. */
export class G4PanelObserver implements PageObserver<G4Views> {
  private readonly store: PanelStore | null;
  private built: { key: string; areaKey: string } | null = null;
  private storedKey = "";
  private maze: MazeView = MAZE_OFF;
  private stamp = "";
  private status: G4Status | null = null;
  private gameStyle: GameStyleView | null = null;

  constructor(store: PanelStore | null = null) {
    this.store = store;
  }

  take(_frame: number, ram: Uint8Array | null, events: readonly HookEvent[]): void {
    for (const ev of events) {
      this.gameStyle = gameStyleFromEvent(ev) ?? this.gameStyle;
      const pic = artPictureFromEvent(ev);
      if (!pic) continue;
      this.built = { key: pic.key, areaKey: ev.fields.areaKey ?? "" };
      rememberArtPicture(pic.key, pic.bytes);
      if (this.store) {
        const key = pic.key;
        void this.store
          .set(ART_STORE_KEY, pic.bytes)
          .then(() => {
            if (this.built?.key === key) this.storedKey = key;
          })
          .catch(() => {});
      }
    }
    if (!ram) return;
    this.maze = mazeView(ram);
    this.status = statusView(ram);
    this.stamp = this.maze.on ? `g4:${layoutStamp(ram).toString(36)}` : "";
  }

  views(): G4Views {
    const b = this.built;
    // A picture of another maze (or of this one before a door opened) is not shown.
    const art: G4ArtView =
      this.maze.on && b && b.areaKey === this.stamp
        ? { on: true, key: b.key, width: MAZE_PIXELS, height: MAZE_PIXELS, storeKey: ART_STORE_KEY, storeReady: this.storedKey === b.key }
        : ART_OFF;
    return { maze: this.maze, art, status: this.status, gameStyle: this.gameStyle };
  }
}
