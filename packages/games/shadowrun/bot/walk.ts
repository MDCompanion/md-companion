// Walking an area by the pad, for the route follower: a shortest way round the game's own
// rectangles (areamap.ts, record +$26), then held directions with the position read back.
// Reads memory only. Pure.
//
// The walker's point is the player character's record ($FF0100: x +$00, y +$04, 1/16 pixel).
// The walker does not turn on the spot: a held direction turns its heading (+$17) 45 degrees
// every four frames or so while it walks on, so a turn is an arc and half a turn a wide one.
// The game stops it about 8 pixels short of a solid rectangle (kind $7F) and of the other
// blocking kinds (1 to $7E); walking into a way in ($C0 to $DE, $80) or a terminal ($DF) opens it.

import { areaRects, type AreaRect } from "../areamap.ts";
import { areaSize, word } from "../map.ts";

/** One cell of the search, in area pixels. */
export const CELL = 4;
/** Room kept from anything solid, in pixels: the game's 8 and a little more. */
export const SOLID_MARGIN = 12;
/** Room kept from ways in and terminals that are not the goal: the game takes the walker in from 9 pixels below one. */
export const MARK_MARGIN = 20;
/** What a step within a margin costs, against 1 in the open. */
export const SOFT = 12;
/** What a turn costs in the search, in cells. */
export const TURN_COST = 16;

export interface Point {
  x: number;
  y: number;
}

/** The heading of steps [up, down, left, right] as the game keeps it (record +$17). */
const HEADINGS = [0, 16, 24, 8];

/** The walker's heading: 0 up, 4 up-right, 8 right and so on round to 28 up-left (record +$17, low 5 bits). */
export function heading(ram: Uint8Array): number {
  return ram[0x117] & 0x1f;
}

export function playerAt(ram: Uint8Array): Point {
  return { x: word(ram, 0x100) >> 4, y: word(ram, 0x104) >> 4 };
}

const same = (a: AreaRect, b: AreaRect) =>
  a.left === b.left && a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.kind === b.kind;
const mid = (r: AreaRect): Point => ({ x: (r.left + r.right + 1) >> 1, y: (r.top + r.bottom + 1) >> 1 });
const inside = (r: AreaRect, x: number, y: number, m: number) => x >= r.left - m && x <= r.right + m && y >= r.top - m && y <= r.bottom + m;

/**
 * The way from the player to `goal` (one of the area's rectangles): turning points in area
 * pixels, the last inside the goal. Empty when there is none.
 */
export function pathTo(rom: Uint8Array, ram: Uint8Array, goal: AreaRect): Point[] {
  const rects = areaRects(rom, ram);
  const size = areaSize(ram);
  // The grid covers the area and any rectangle beyond it (a building's way out may lie below its floor).
  const w = Math.ceil(Math.max(size.right, ...rects.map((r) => r.right + 1)) / CELL);
  const h = Math.ceil(Math.max(size.bottom, ...rects.map((r) => r.bottom + 1)) / CELL);
  // What a step into each cell costs: 1 in the open, SOFT within a margin, 0 never (inside
  // something solid, or outside the area).
  const stepCost = new Uint8Array(w * h);
  const isGoal = new Uint8Array(w * h);
  for (let cy = 0; cy < h; cy++) {
    for (let cx = 0; cx < w; cx++) {
      const x = cx * CELL + CELL / 2;
      const y = cy * CELL + CELL / 2;
      const c = cy * w + cx;
      // The goal is its middle lines: the game opens a way in for a walker at its middle.
      // A terminal opens only for a walker facing up into it, so its goal is the upright line.
      const across = goal.kind !== 0xdf && Math.abs(y - mid(goal).y) <= CELL;
      if (inside(goal, x, y, 0) && (Math.abs(x - mid(goal).x) <= CELL || across)) {
        isGoal[c] = 1;
        stepCost[c] = 1;
        continue;
      }
      const outside = x < size.left || y < size.top || x >= size.right || y >= size.bottom;
      if (outside || rects.some((r) => !same(r, goal) && inside(r, x, y, r.kind < 0x80 ? 0 : 2))) continue;
      const nearGoal = inside(goal, x, y, SOLID_MARGIN + 2);
      // Next to the goal a way in is set into a wall: only the wall itself counts there.
      const tight =
        !nearGoal &&
        (x < size.left + 8 ||
          y < size.top + 8 ||
          x >= size.right - 8 ||
          y >= size.bottom - 8 ||
          rects.some((r) => !same(r, goal) && inside(r, x, y, r.kind < 0x80 ? SOLID_MARGIN : r.kind < 0x100 ? MARK_MARGIN : 4)));
      stepCost[c] = tight ? SOFT : 1;
    }
  }
  const start = playerAt(ram);
  const s = Math.min(h - 1, Math.max(0, Math.floor(start.y / CELL))) * w + Math.min(w - 1, Math.max(0, Math.floor(start.x / CELL)));
  // Fewest steps with a cost for each turn (the walker turns through the diagonal, drifting a
  // few pixels), over states (cell, heading); a bucket queue, as every cost is a whole number.
  const steps = [-w, w, -1, 1];
  const n4 = w * h * 4;
  const cost = new Int32Array(n4).fill(0x7fffffff);
  const from = new Int32Array(n4).fill(-1);
  const buckets: number[][] = [];
  const push = (state: number, c: number) => (buckets[c] ??= []).push(state);
  // Start in the heading the walker has: it turns 45 degrees every few frames while it walks,
  // so starting the other way round costs an arc (half a turn the most).
  const now = heading(ram);
  for (let d = 0; d < 4; d++) {
    const diff = Math.abs(HEADINGS[d] - now) % 32;
    const eighths = Math.min(diff, 32 - diff) >> 2;
    const c = eighths <= 1 ? 0 : eighths <= 3 ? TURN_COST : 3 * TURN_COST;
    cost[s * 4 + d] = c;
    push(s * 4 + d, c);
  }
  let end = -1;
  for (let c = 0; c < buckets.length && end < 0; c++) {
    for (const state of buckets[c] ?? []) {
      if (cost[state] !== c) continue;
      const cell = state >> 2;
      if (isGoal[cell]) {
        end = state;
        break;
      }
      const cx = cell % w;
      for (let d = 0; d < 4; d++) {
        if ((d === 2 && cx === 0) || (d === 3 && cx === w - 1)) continue;
        const n = cell + steps[d];
        if (n < 0 || n >= w * h || stepCost[n] === 0) continue;
        const nc = c + stepCost[n] + (d === (state & 3) ? 0 : TURN_COST);
        const ns = n * 4 + d;
        if (nc < cost[ns]) {
          cost[ns] = nc;
          from[ns] = state;
          push(ns, nc);
        }
      }
    }
  }
  if (end < 0) return [];
  const cells: number[] = [];
  for (let st = end; st >= 0 && st >> 2 !== s; st = from[st]) cells.push(st >> 2);
  cells.reverse();
  const out: Point[] = [];
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    const next = cells[i + 1];
    const prev = i > 0 ? cells[i - 1] : s;
    if (next === undefined || next - c !== c - prev) out.push({ x: (c % w) * CELL + CELL / 2, y: Math.floor(c / w) * CELL + CELL / 2 });
  }
  return out;
}

/** The directions to hold to go from `at` towards `to`: "" when within `near` pixels. */
export function towards(at: Point, to: Point, near = 2): string[] {
  const out: string[] = [];
  if (to.y < at.y - near) out.push("Up");
  else if (to.y > at.y + near) out.push("Down");
  if (to.x < at.x - near) out.push("Left");
  else if (to.x > at.x + near) out.push("Right");
  return out;
}

/**
 * Follows a way to one of the area's rectangles: call `buttons` once a frame with the work RAM;
 * it gives the directions to hold, or null when the walker has not moved for `STUCK_FRAMES`.
 * The last stretch is walked straight (one direction): the game opens a way in only for a walker
 * facing it.
 */
export class Walker {
  path: Point[] = [];
  private planned = false;
  private readonly rom: Uint8Array;
  private i = 0;
  private still = 0;
  private best = -Infinity;
  private clearing = 0;
  readonly goal: AreaRect;
  constructor(rom: Uint8Array, goal: AreaRect) {
    this.goal = goal;
    this.rom = rom;
  }
  buttons(ram: Uint8Array): string[] | null {
    const at = playerAt(ram);
    if (!this.planned) {
      // First step clear of a way in or terminal next to the walker (one just left, usually):
      // a turn is an arc, and an arc that touches one opens it.
      const near = areaRects(this.rom, ram).find(
        (r) =>
          r.kind >= 0x80 &&
          !same(r, this.goal) &&
          at.x >= r.left - CLEAR &&
          at.x <= r.right + CLEAR &&
          at.y >= r.top - CLEAR &&
          at.y <= r.bottom + CLEAR,
      );
      if (near && this.clearing++ < CLEAR_FRAMES)
        return [near.bottom < at.y ? "Down" : near.top > at.y ? "Up" : near.right < at.x ? "Right" : "Left"];
      this.path = pathTo(this.rom, ram, this.goal);
      this.planned = true;
    }
    if (this.path.length === 0) return null;
    while (this.i < this.path.length - 1 && towards(at, this.path[this.i]).length === 0) this.i++;
    const to = this.path[this.i];
    // Progress is a new nearest approach to the point walked to now (or a new point).
    const gap = this.i * 100000 - Math.abs(at.x - to.x) - Math.abs(at.y - to.y);
    if (gap > this.best) {
      this.best = gap;
      this.still = 0;
    } else if (++this.still > STUCK_FRAMES) return null;
    if (this.i === this.path.length - 1) {
      // The last stretch: walk at the goal's middle, put right across the way on the way.
      const g = this.goal;
      const m = mid(g);
      if (g.bottom < at.y || g.top > at.y)
        return [g.bottom < at.y ? "Up" : "Down", ...(Math.abs(m.x - at.x) > 3 ? [m.x < at.x ? "Left" : "Right"] : [])];
      return [g.right < at.x ? "Left" : "Right", ...(Math.abs(m.y - at.y) > 3 ? [m.y < at.y ? "Up" : "Down"] : [])];
    }
    const dirs = towards(at, to);
    return dirs.length
      ? dirs
      : [this.goal.bottom < at.y ? "Up" : this.goal.top > at.y ? "Down" : this.goal.right < at.x ? "Left" : "Right"];
  }
}

/** How far from a way in or terminal the walker steps before it plans, in pixels. */
export const CLEAR = 40;
/** The most frames that first step takes (a wall may be in the way). */
export const CLEAR_FRAMES = 16;
/** Frames without moving before a walk gives up. */
export const STUCK_FRAMES = 120;
