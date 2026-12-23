// What of each map the player has been shown: one mark per map square, set when the square was inside
// the picture the console drew. Pure, so the same file serves the companion's host (which keeps it per
// playthrough and stores it in the log), the companion's pages, and the wide view (which covers what is
// not seen when unexplored areas are hidden).
//
// A map is at most 64 x 64 squares (map.ts). A square counts as seen when any of its pixels was
// on screen. The screen is 256 x 224 pixels and its top-left corner is the camera
// (decode.ts `camera`, in map pixels).
//
// Stored form (for the log): `encodeSquares` writes rows of runs, "y:x0-x1,x2;y:..." with
// numbers in base 36. It holds square numbers only, never anything of the map's contents.
//
// Who may mark: the caller decides when the picture really showed the map (not during a map
// load, the side-view attack scene or the title). `SEEN_SCENES` is the rule the host uses.

import { BLOCK_PIXELS, MAP_BLOCKS } from "./map.ts";

const SCREEN_W = 256;
const SCREEN_H = 224;
/** The game hides the leftmost pixels of the screen; nothing under them is seen. */
export const HIDDEN_COLUMNS = 8;
const SQUARES = MAP_BLOCKS * MAP_BLOCKS;

/** Scene kinds (scene.ts) during which the screen shows the current map under the camera. */
export const SEEN_SCENES: readonly string[] = ["exploring", "conversation", "scripted", "menu", "shop", "church", "battle-map"];

/** A rectangle of map squares, both corners included. */
export interface SquareRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** The squares the screen shows with its corner at `camera` (map pixels), the hidden columns left out, clipped to the map. With `to`, every view between the two cameras. */
export function viewSquares(camera: { x: number; y: number }, to = camera): SquareRect | null {
  const x0 = Math.max(0, Math.floor((Math.min(camera.x, to.x) + HIDDEN_COLUMNS) / BLOCK_PIXELS));
  const y0 = Math.max(0, Math.floor(Math.min(camera.y, to.y) / BLOCK_PIXELS));
  const x1 = Math.min(MAP_BLOCKS - 1, Math.floor((Math.max(camera.x, to.x) + SCREEN_W - 1) / BLOCK_PIXELS));
  const y1 = Math.min(MAP_BLOCKS - 1, Math.floor((Math.max(camera.y, to.y) + SCREEN_H - 1) / BLOCK_PIXELS));
  return x0 > x1 || y0 > y1 ? null : { x0, y0, x1, y1 };
}

/** Square numbers as rows of runs ("y:x0-x1,x2;..."), base 36. Sorted, so equal sets give equal text. */
export function encodeSquares(squares: Iterable<number>): string {
  const sorted = Array.from(new Set(squares))
    .filter((s) => s >= 0 && s < SQUARES)
    .sort((a, b) => a - b);
  const rows: string[] = [];
  let i = 0;
  while (i < sorted.length) {
    const y = Math.floor(sorted[i] / MAP_BLOCKS);
    const runs: string[] = [];
    while (i < sorted.length && Math.floor(sorted[i] / MAP_BLOCKS) === y) {
      const start = sorted[i] % MAP_BLOCKS;
      let end = start;
      while (i + 1 < sorted.length && sorted[i + 1] === sorted[i] + 1 && Math.floor(sorted[i + 1] / MAP_BLOCKS) === y) {
        i++;
        end++;
      }
      i++;
      runs.push(start === end ? start.toString(36) : `${start.toString(36)}-${end.toString(36)}`);
    }
    rows.push(`${y.toString(36)}:${runs.join(",")}`);
  }
  return rows.join(";");
}

/** The reverse of `encodeSquares`. Anything malformed is skipped, never thrown. */
export function decodeSquares(text: string): number[] {
  const out: number[] = [];
  if (typeof text !== "string") return out;
  for (const row of text.split(";")) {
    const [ys, runs] = row.split(":");
    const y = parseInt(ys, 36);
    if (!(y >= 0 && y < MAP_BLOCKS) || !runs) continue;
    for (const run of runs.split(",")) {
      const [a, b] = run.split("-");
      const x0 = parseInt(a, 36);
      const x1 = b === undefined ? x0 : parseInt(b, 36);
      if (!(x0 >= 0 && x1 >= x0 && x1 < MAP_BLOCKS)) continue;
      for (let x = x0; x <= x1; x++) out.push(y * MAP_BLOCKS + x);
    }
  }
  return out;
}

/** What has been seen of every map, for one playthrough. */
export class SeenArea {
  private maps = new Map<number, Uint8Array>();
  /** Squares seen since the last `takeNew`, per map. */
  private fresh = new Map<number, Set<number>>();
  /** Counts up whenever anything new is seen (a cheap "has it changed" for pictures). */
  version = 0;

  private grid(map: number): Uint8Array {
    let g = this.maps.get(map);
    if (!g) this.maps.set(map, (g = new Uint8Array(SQUARES)));
    return g;
  }

  /** Forgets everything (another playthrough). */
  clear(): void {
    this.maps.clear();
    this.fresh.clear();
    this.version++;
  }

  /** Marks a rectangle of squares on a map. Returns how many were new. */
  markRect(map: number, r: SquareRect): number {
    const g = this.grid(map);
    let added = 0;
    for (let y = Math.max(0, r.y0); y <= Math.min(MAP_BLOCKS - 1, r.y1); y++) {
      for (let x = Math.max(0, r.x0); x <= Math.min(MAP_BLOCKS - 1, r.x1); x++) {
        const s = y * MAP_BLOCKS + x;
        if (g[s]) continue;
        g[s] = 1;
        added++;
        let f = this.fresh.get(map);
        if (!f) this.fresh.set(map, (f = new Set()));
        f.add(s);
      }
    }
    if (added) this.version++;
    return added;
  }

  /** Marks squares given by number (y * 64 + x), as read back from the log. Not counted as fresh. */
  merge(map: number, squares: Iterable<number>): number {
    const g = this.grid(map);
    let added = 0;
    for (const s of squares) {
      if (s < 0 || s >= SQUARES || g[s]) continue;
      g[s] = 1;
      added++;
    }
    if (added) this.version++;
    return added;
  }

  has(map: number, x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= MAP_BLOCKS || y >= MAP_BLOCKS) return false;
    const g = this.maps.get(map);
    return !!g && g[y * MAP_BLOCKS + x] === 1;
  }

  /** 64 x 64 marks (1 = seen), row by row, or null when nothing of the map has been seen. A copy. */
  mask(map: number): Uint8Array | null {
    const g = this.maps.get(map);
    return g ? g.slice() : null;
  }

  count(map: number): number {
    const g = this.maps.get(map);
    let n = 0;
    if (g) for (const v of g) n += v;
    return n;
  }

  /** The maps of which anything has been seen. */
  mapsSeen(): number[] {
    return Array.from(this.maps.keys())
      .filter((m) => this.count(m) > 0)
      .sort((a, b) => a - b);
  }

  /** The squares newly seen since the last call, per map, encoded for the log; clears them. */
  takeNew(): { map: number; squares: string; count: number }[] {
    const out: { map: number; squares: string; count: number }[] = [];
    for (const [map, set] of this.fresh) if (set.size) out.push({ map, squares: encodeSquares(set), count: set.size });
    this.fresh.clear();
    return out;
  }

  /** Everything seen of one map, encoded. */
  encode(map: number): string {
    const g = this.maps.get(map);
    if (!g) return "";
    const list: number[] = [];
    for (let s = 0; s < SQUARES; s++) if (g[s]) list.push(s);
    return encodeSquares(list);
  }
}
