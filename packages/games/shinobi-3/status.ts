// US cartridge. The counters started from public cheat codes, then were read in the code that draws
// the status window ($A5BC to $A6EC); the player pointer is the long at $FF5EC2 ($A8CA). This
// panel follows play, including the cartridge's demos.
import { u16, u32, s16 } from "../shared/bytes.ts";
import { WINDOW_ROWS } from "./wideview.ts";
export function status(ram: Uint8Array) {
  const round = ram[0x37a6] + 1,
    health = ram[0x37e9],
    max = ram[0x37e8];
  if ((ram[WINDOW_ROWS] !== 3 && ram[WINDOW_ROWS] !== 12) || !max || health > max || round > 7 || ram[0x37e0] > 9) return null;
  return { round, health, max, lives: ram[0x37e0], stars: ram[1] & 128 ? 999 : u16(ram, 0x37e2), magic: ram[0x37e6] };
}

export type Point = { x: number; y: number; hit: boolean };
export type View = {
  ground?: { x: number; y: number; cells: Uint8Array };
  stats: ReturnType<typeof status>;
  trail: Point[];
  camera: { x: number; y: number } | null;
};

// Recent movement through the lift and on the surfboard. Local coordinates reset
// at checkpoints, so never connect two sections or the sides of a time jump.
export function follow() {
  let points: Point[] = [],
    previous = -1,
    lastHealth = 0,
    section = -1,
    lives = -1;
  return (ram: Uint8Array, frame: number): View => {
    const stats = status(ram),
      ptr = u32(ram, 0x5ec2),
      part = (ram[0x37a6] << 16) | (ram[0x37a8] << 8) | ram[0x37aa];
    const known =
      (stats?.round === 1 && ram[0x37a8] <= 2) ||
      (stats?.round === 2 && ((ram[0x37a8] === 0 && ram[0x37aa] === 0) || (ram[0x37a8] === 1 && ram[0x37aa] <= 1))) ||
      (stats?.round === 4 && ram[0x37a8] === 0);
    if (!stats || !known || ptr !== 0xff412e) {
      points = [];
      previous = -1;
      return { stats, trail: [], camera: null };
    }
    const x = s16(ram, (ptr & 65535) + 32),
      y = s16(ram, (ptr & 65535) + 36);
    const camera = { x: s16(ram, 0xe000), y: s16(ram, 0xe004) };
    const last = points.at(-1);
    if (
      previous < 0 ||
      frame < previous ||
      frame - previous > 60 ||
      part !== section ||
      lives !== stats.lives ||
      (last && (Math.abs(last.x - x) > 320 || Math.abs(last.y - y) > 224))
    )
      points = [];
    const hit = points.length > 0 && stats.health < lastHealth;
    if (hit || !points.length || last?.x !== x || last.y !== y) points = [...points.slice(-255), { x, y, hit }];
    section = part;
    previous = frame;
    lastHealth = stats.health;
    lives = stats.lives;
    return { stats, trail: points, camera };
  };
}
