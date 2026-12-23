import { BTN } from "./pilot-read.ts";

/** The shorter way round a list whose ends are joined: the button to press, or 0 when there. */
export function stepToward(row: number, want: number, rows: number): number {
  if (row === want) return 0;
  const down = (want - row + rows) % rows;
  return down <= rows - down ? BTN.Down : BTN.Up;
}

/** East per heading of 16, times 64: the game's thrust ($00BC8A, / 16) and cap ($007FE6) tables; south is the east of heading + 4, negated. */
const EAST = [0, 24, 45, 59, 64, 59, 45, 24, 0, -24, -45, -59, -64, -59, -45, -24];

/**
 * In hyperspace, whether a frame of Up on this heading would add its whole push to some axis
 * ($00BBBE) without the cap taking it back ($008026). vx is east, vy south; cap the word at $FF85C8.
 */
export function roomToPush(heading: number, vx: number, vy: number, cap: number): boolean {
  const room = (v: number, c: number) => {
    const push = c >> 4,
      limit = (c * cap) >> 6;
    return push > 0 ? v + push <= limit : push < 0 && v + push >= limit;
  };
  return room(vx, EAST[heading & 15]) || room(vy, -EAST[(heading + 4) & 15]);
}

/** The compass direction (0 north, 4 east, of 16) nearest to a course of dx east and dy north. */
export function directionTo(dx: number, dy: number): number {
  return ((Math.round(Math.atan2(dx, dy) / (Math.PI / 8)) % 16) + 16) % 16;
}

/** How far a course is off a direction, in sixteenths of a turn (0 to 8). */
export function offCourse(dx: number, dy: number, direction: number): number {
  const exact = (Math.atan2(dx, dy) / (Math.PI / 8) + 16) % 16;
  const d = Math.abs(exact - direction);
  return Math.min(d, 16 - d);
}

/** The button that turns the ship toward a direction, or 0 when its heading is already in it. */
export function turnToward(heading: number, direction: number): number {
  if (heading >> 3 === direction) return 0;
  const diff = (direction * 8 + 4 - heading + 128) % 128;
  return diff <= 64 ? BTN.Right : BTN.Left;
}

/** Inside a system: a pull reaches this far (table units, whole-number distance below 8). Clear means this far from every body. */
export const WELL = 8;
export const CLEAR = 9;
/** A course keeps this far from a body it passes; a way round one aims this far out from it. */
const AVOID = 12;
const ROUND = 16;

/** Per heading band (0 north, 4 east), the thrust the game adds to the velocity each frame, x east and y north ($00BC8A and $00BCAA, each shifted right by 4). */
export const THRUST: readonly (readonly [number, number])[] = [
  [0, 4],
  [1, 4],
  [2, 3],
  [3, 2],
  [4, 0],
  [3, -1],
  [2, -2],
  [1, -3],
  [0, -4],
  [-2, -3],
  [-3, -2],
  [-4, -1],
  [-4, 0],
  [-4, 2],
  [-3, 3],
  [-2, 4],
];

/** The body (not `skip`) whose pull is nearest, with its squared whole-unit distance, or null when none is within reach. */
export function pullOf(
  bodies: readonly { index: number; x: number; y: number }[],
  at: { x: number; y: number },
  skip = -1,
): { index: number; r2: number } | null {
  let best: { index: number; r2: number } | null = null;
  for (const b of bodies) {
    if (b.index === skip) continue;
    const r2 = (b.x - at.x) ** 2 + (b.y - at.y) ** 2;
    if (r2 < CLEAR * CLEAR && (!best || r2 < best.r2)) best = { index: b.index, r2 };
  }
  return best;
}

/**
 * The heading band (0 to 15) to leave a pull by: near the way wanted, with strong thrust (the game's
 * diagonals are weaker, the south-east ones most), and not straight into another body's pull.
 */
export function escapeBand(
  bodies: readonly { index: number; x: number; y: number }[],
  at: { x: number; y: number },
  want: { x: number; y: number },
  dest = -1,
  from = -1,
): number {
  const leaving = from >= 0 ? bodies.find((b) => b.index === from) : null;
  let best = 0,
    score = -Infinity;
  for (let band = 0; band < 16; band++) {
    const a = (band * Math.PI) / 8;
    const u = { x: Math.sin(a), y: Math.cos(a) };
    const [tx, ty] = THRUST[band];
    let s = u.x * want.x + u.y * want.y + 0.3 * (Math.hypot(tx, ty) - 3.6);
    if (leaving) {
      const ax = at.x - leaving.x,
        ay = at.y - leaving.y,
        len = Math.hypot(ax, ay) || 1;
      s += 1.5 * ((u.x * ax + u.y * ay) / len);
    }
    for (const b of bodies) {
      if (b.index === dest || b.index === from) continue;
      if (Math.hypot(b.x - at.x, b.y - at.y) < WELL) continue; // the one being left
      // Along the first 30 units of this heading, does the ship pass within a pull of b?
      const bx = b.x - at.x,
        by = b.y - at.y,
        t = bx * u.x + by * u.y;
      if (t > 0 && t < 30 && Math.abs(bx * u.y - by * u.x) < AVOID) s -= 3;
    }
    if (s > score) (score = s), (best = band);
  }
  return best;
}

/**
 * Where to steer for on the way from `at` to `to` so as to keep AVOID units from every body on
 * the way: `to` itself when the line is clear, else a point ROUND units out from the first body
 * in the way, on the side the line already leans to unless that side is nearer another body.
 */
export function courseRound(
  at: { x: number; y: number },
  to: { x: number; y: number },
  bodies: readonly { x: number; y: number }[],
): { x: number; y: number } {
  const dx = to.x - at.x,
    dy = to.y - at.y,
    len = Math.hypot(dx, dy);
  if (len < 1) return to;
  const ux = dx / len,
    uy = dy / len;
  let first: { x: number; y: number; side: number } | null = null,
    firstT = Infinity;
  for (const b of bodies) {
    const bx = b.x - at.x,
      by = b.y - at.y,
      t = bx * ux + by * uy;
    const across = by * ux - bx * uy; // > 0: the body is to the left of the line
    if (t <= 0 || t > len + AVOID || Math.abs(across) >= AVOID) continue;
    if (Math.hypot(to.x - b.x, to.y - b.y) < AVOID) continue; // the place itself is beside it
    if (t < firstT) (firstT = t), (first = { x: b.x, y: b.y, side: across > 0 ? -1 : 1 });
  }
  if (!first) return to;
  const nx = -uy,
    ny = ux; // to the left of the line
  const room = (p: { x: number; y: number }) =>
    Math.min(...bodies.filter((b) => b.x !== first!.x || b.y !== first!.y).map((b) => Math.hypot(b.x - p.x, b.y - p.y)), Infinity);
  const near = { x: first.x + first.side * nx * ROUND, y: first.y + first.side * ny * ROUND };
  const far = { x: first.x - first.side * nx * ROUND, y: first.y - first.side * ny * ROUND };
  return room(near) < WELL && room(far) > room(near) ? far : near;
}
