// Path finding on the map in memory, with the game's own wall rule (public disassembly,
// Obj_Move and the block lookup after it): a step looks at the 16-pixel quarter it would enter.
// The block byte under it comes from the collision layout (address in $F732, $A800 or $9000);
// the long at $F72E points to one flag byte per block; bit ((y >> 3) & 2) + ((x >> 4) & 1) set is
// a wall. When bit + 4 is also set the game asks a list of exceptions; this walker calls that a
// wall too. The goal cell is always passable, so a door can still be stepped on.

import { u16, u32 } from "../../shared/bytes.ts";

let rom: Uint8Array = new Uint8Array(0);

export function useRom(bytes: Uint8Array): void {
  rom = bytes;
}

export interface Step {
  x: number;
  y: number;
}

export function wall(ram: Uint8Array, cx: number, cy: number): boolean {
  const width = u16(ram, 0xf722);
  const height = u16(ram, 0xf720);
  const x = cx * 16;
  const y = cy * 16;
  if (x < 0 || y < 0 || x >= width || y >= height) return true;
  const block = ram[(u16(ram, 0xf732) + (y >> 5) * (width >> 5) + (x >> 5)) & 0xffff];
  const at = (u32(ram, 0xf72e) & 0xffffff) + block;
  const flags = at >= 0xff0000 ? ram[at & 0xffff] : (rom[at] ?? 0xff);
  return (flags & (1 << (((y >> 3) & 2) + ((x >> 4) & 1)))) !== 0;
}

/** The next 16-pixel cell on a shortest path toward (gx, gy), or null when none is found. */
export function nextCell(ram: Uint8Array, sx: number, sy: number, gx: number, gy: number, blocked?: ReadonlySet<string>): Step | null {
  if (sx === gx && sy === gy) return null;
  const key = (x: number, y: number) => (x + 512) * 1024 + (y + 512);
  const decode = (k: number): Step => ({ x: Math.floor(k / 1024) - 512, y: (k % 1024) - 512 });
  const prev = new Map<number, number>();
  const start = key(sx, sy);
  prev.set(start, -1);
  const q: number[] = [start];
  let head = 0;
  let goalKey = -1;
  while (head < q.length && head < 40000) {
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
      if (!(nx === gx && ny === gy) && wall(ram, nx, ny)) continue;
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
