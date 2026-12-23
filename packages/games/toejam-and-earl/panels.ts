// ToeJam & Earl: companion observer for the seen-ground Map panel. Pure.
//
// Tracks which cells of the current level have been seen (from Player 1's viewport and the
// game's own visited/revealed cover bits), resets when the level changes or a new game starts,
// and masks every unseen cell to zero before sending views to the panel.

import type { PageObserver, PanelStore } from "../../companion-kit/src/pagepanels.ts";
import { gameStyleFromEvent, type GameStyleView } from "../shared/gamestyle.ts";
import { decodeRuns, encodeRuns, Keeper } from "../shared/keptmap.ts";
import {
  CELL_GROUND,
  CELL_UNSEEN,
  MAP_CELLS,
  MAP_COLS,
  MAP_ROWS,
  cellKind,
  coverBitCount,
  coverSeen,
  readPlayState,
  viewportCells,
} from "./level.ts";

import { readPresents, readStatus, type PresentsView, type StatusView } from "./status.ts";

export interface Marker {
  /** Fractional cell position in the 19 x 26 grid. */
  x: number;
  y: number;
  level: number;
}

export interface MapView {
  /** Level number (0..26), or null while on title/menus. */
  level: number | null;
  columns: number;
  rows: number;
  /**
   * 19 * 26 characters, each '0' (unseen), '1' (sky/void), '2' (ground), or '3' (water).
   * Unseen cells are always '0'; terrain not yet seen never reaches the panel.
   */
  cells: string;
  /** Number of seen ground cells on the current level. */
  seenGround: number;
  p1: Marker | null;
  p2: Marker | null;
  presents: PresentsView | null;
  status: StatusView | null;
  /** The status bar's look, for the Game theme (gamestyle.ts); null until it has been read. */
  gameStyle: GameStyleView | null;
}

const RECORD = "seen-level.json";
const CHAR_ZERO = 48;

interface KeptLevel {
  level: number;
  runs: number[];
}

function emptyView(): MapView {
  return {
    level: null,
    columns: MAP_COLS,
    rows: MAP_ROWS,
    cells: "",
    seenGround: 0,
    p1: null,
    p2: null,
    presents: null,
    status: null,
    gameStyle: null,
  };
}

function statusKey(s: StatusView): string {
  return `${s.shipFound}/${s.players.map((p) => `${p.player}:${p.level},${p.lives},${p.health},${p.rank},${p.points},${p.bucks},${p.activePresent ?? ""},${p.pieceOnLevel ? 1 : 0}`).join("|")}`;
}

function presentsKey(p: PresentsView): string {
  return `${p.knownKinds}/${p.players.map((pl) => `${pl.player}:${pl.slotsUsed}:${pl.items.map((it) => `${it.known ? it.id : it.mystery ? "m" : `w${it.wrap}`}x${it.count}`).join(",")}`).join("|")}`;
}

function decodeKept(bytes: Uint8Array | null): { level: number; seen: Uint8Array } | null {
  if (!bytes) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(bytes)) as Partial<KeptLevel>;
    if (typeof parsed.level !== "number" || !Number.isInteger(parsed.level)) return null;
    const seen = decodeRuns(parsed.runs, MAP_CELLS, 1);
    return seen ? { level: parsed.level, seen } : null;
  } catch {
    return null;
  }
}

export async function observer(store: PanelStore, now: () => number = Date.now): Promise<PageObserver<MapView>> {
  let level: number | null = null;
  let lastCoverBits = 0;
  let seen: Uint8Array = new Uint8Array(MAP_CELLS);
  let edits = 0;
  let view = emptyView();
  let ver = "0";
  let gameStyle: GameStyleView | null = null;
  let styleVer = 0;

  const restored = decodeKept(await store.get(RECORD).catch(() => null));
  if (restored) {
    level = restored.level;
    seen = restored.seen;
  }

  const keeper = new Keeper(
    {
      now,
      keep(value) {
        void store.set(RECORD, new TextEncoder().encode(JSON.stringify(value))).catch(() => {});
      },
    },
    () => edits,
    () => (level === null ? null : { level, runs: encodeRuns(seen) }),
  );

  function resetLevel(nextLevel: number): void {
    level = nextLevel;
    seen = new Uint8Array(MAP_CELLS);
    lastCoverBits = 0;
    edits++;
  }

  function mark(col: number, row: number): void {
    const idx = row * MAP_COLS + col;
    if (seen[idx] === 0) {
      seen[idx] = 1;
      edits++;
    }
  }

  return {
    take(_frame, ram, events) {
      for (const ev of events ?? []) {
        const look = gameStyleFromEvent(ev);
        if (look) {
          gameStyle = look;
          view = { ...view, gameStyle };
          styleVer++;
        }
      }
      if (!ram) return;
      const play = readPlayState(ram);
      if (!play) {
        if (view.level !== null) view = { ...emptyView(), gameStyle };
        ver = `idle:${styleVer}`;
        return;
      }

      const bits = coverBitCount(ram, play.level);
      // Reset when moving to a new level, or when a new game starts on the same level (fewer cover bits).
      if (level !== play.level || bits < lastCoverBits) {
        resetLevel(play.level);
      }
      lastCoverBits = bits;

      const rect = viewportCells(play.camX, play.camY, play.splitScreen);
      for (let r = rect.y0; r <= rect.y1; r++) {
        for (let c = rect.x0; c <= rect.x1; c++) mark(c, r);
      }
      if (play.p1.active && play.p1.level === play.level) {
        const c = Math.floor(play.p1.cellX);
        const r = Math.floor(play.p1.cellY);
        if (c >= 0 && c < MAP_COLS && r >= 0 && r < MAP_ROWS) mark(c, r);
      }
      if (play.p2.active && play.p2.level === play.level) {
        const c = Math.floor(play.p2.cellX);
        const r = Math.floor(play.p2.cellY);
        if (c >= 0 && c < MAP_COLS && r >= 0 && r < MAP_ROWS) mark(c, r);
      }

      // Build the masked grid: union of viewport-seen cells and game cover bits.
      const codes = new Uint16Array(MAP_CELLS);
      let seenGround = 0;
      for (let r = 0, i = 0; r < MAP_ROWS; r++) {
        for (let c = 0; c < MAP_COLS; c++, i++) {
          if (seen[i] || coverSeen(ram, play.level, c, r)) {
            const k = cellKind(ram, c, r);
            codes[i] = CHAR_ZERO + k;
            if (k === CELL_GROUND) seenGround++;
          } else {
            codes[i] = CHAR_ZERO + CELL_UNSEEN;
          }
        }
      }

      const cells = String.fromCharCode(...codes);
      const p1: Marker | null = play.p1.active
        ? { x: Math.round(play.p1.cellX * 16) / 16, y: Math.round(play.p1.cellY * 16) / 16, level: play.p1.level }
        : null;
      const p2: Marker | null = play.p2.active
        ? { x: Math.round(play.p2.cellX * 16) / 16, y: Math.round(play.p2.cellY * 16) / 16, level: play.p2.level }
        : null;

      const presents = readPresents(ram, play.p1.active, play.p2.active);
      const status = readStatus(ram, play.p1.active, play.p2.active);

      view = { level: play.level, columns: MAP_COLS, rows: MAP_ROWS, cells, seenGround, p1, p2, presents, status, gameStyle };
      ver = `${styleVer}:${play.level}:${edits}:${bits}:${p1 ? `${p1.x},${p1.y},${p1.level}` : "-"}:${p2 ? `${p2.x},${p2.y},${p2.level}` : "-"}:${statusKey(status)}:${presentsKey(presents)}`;
      keeper.tick();
    },
    views: () => view,
    version: () => ver,
    close: () => keeper.flush(),
  };
}
