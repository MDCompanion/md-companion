// Path finding on the map in memory. A 16-pixel cell is a wall when two or more of its four
// 8-pixel tiles have the collision bit set (bit 6 of the chunk word). The goal cell is always
// passable, so a door the layout calls a wall can still be stepped on.

import { MapCopy, WorldTables } from "../map.ts";

const map = new MapCopy();
let world: WorldTables | null = null;

export function useRom(rom: Uint8Array): void {
  world = new WorldTables(rom);
}

function wall(cx: number, cy: number): boolean {
  if (!map.valid) return false;
  if (!map.inside(cx * 2, cy * 2) || !map.inside(cx * 2 + 1, cy * 2 + 1)) return true;
  let bits = 0;
  for (let dy = 0; dy < 2; dy++) {
    for (let dx = 0; dx < 2; dx++) if (map.tile(0, cx * 2 + dx, cy * 2 + dy) & 0x40) bits++;
  }
  return bits >= 2;
}

export interface Step {
  x: number;
  y: number;
}

/**
 * The next 16-pixel cell on a shortest path toward (gx, gy), or null when none is found.
 * Layouts are read from `ram` once per call.
 */
export function nextCell(ram: Uint8Array, sx: number, sy: number, gx: number, gy: number, blocked?: ReadonlySet<string>): Step | null {
  if (sx === gx && sy === gy) return null;
  if (world) map.take(ram, world);
  else map.take(ram);
  const key = (x: number, y: number) => (x + 512) * 1024 + (y + 512);
  const decode = (k: number): Step => ({ x: Math.floor(k / 1024) - 512, y: (k % 1024) - 512 });
  const prev = new Map<number, number>();
  const start = key(sx, sy);
  prev.set(start, -1);
  const q: number[] = [start];
  let head = 0;
  let goalKey = -1;
  while (head < q.length && head < 20000) {
    const cur = q[head++];
    const here = decode(cur);
    if (here.x === gx && here.y === gy) {
      goalKey = cur;
      break;
    }
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nx = here.x + dx;
      const ny = here.y + dy;
      const k = key(nx, ny);
      if (prev.has(k)) continue;
      if (blocked?.has(`${nx},${ny}`)) continue;
      if (!(nx === gx && ny === gy) && wall(nx, ny)) continue;
      prev.set(k, cur);
      q.push(k);
    }
  }
  if (goalKey < 0) return null;
  let k = goalKey;
  let parent = prev.get(k)!;
  while (parent !== start) {
    k = parent;
    parent = prev.get(k)!;
  }
  return decode(k);
}
