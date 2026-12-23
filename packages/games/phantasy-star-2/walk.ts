// Directional connections in Shure. ps2.constants.asm MapID_ShureGroundF through
// MapID_ShureF3. Keep this journey apart from the older, shared exploration record.
import { u16, u32 } from "../shared/bytes.ts";
import { MAP_INDEX, MODE_MAP } from "./wideview.ts";
import { GAME_MODE, MODE_BATTLE } from "./panels.ts";
import type { ChestDetail } from "../phantasy-star-4/panels.ts";

export const shure = (map: number) => map >= 0x17 && map <= 0x1a;
export const floorName = (map: number) => "Shure " + (map - 0x16) + "F";
export interface WalkFloor {
  map: number;
  key: string;
  width: number;
  height: number;
  seen: string;
  chests: ChestDetail[];
  // Packed 16px cells. A break never draws across a gap in the observations.
  path: number[];
}
interface End {
  map: number;
  cell: number;
}
interface Crossing {
  from: End;
  to: End;
}
export interface Journey {
  floors: WalkFloor[];
  links: Crossing[];
  current: number;
  revision: number;
}
export const cellX = (cell: number) => (cell & 255) * 16 + 8;
export const cellY = (cell: number) => (cell >>> 8) * 16 + 8;
export const floorKey = (map: number) => "shure-" + map + ".bin";

export class Walk {
  private floors = new Map<number, WalkFloor>();
  private links: Crossing[] = [];
  private last: End | null = null;
  private pointer = 0;
  private frame = -1;
  private revision = 0;
  private pending = 0;
  reset() {
    this.floors.clear();
    this.links = [];
    this.last = null;
    this.pointer = 0;
    this.frame = -1;
    this.pending = 0;
    this.revision++;
  }
  take(frame: number, r: Uint8Array) {
    if (frame < this.frame || (this.frame >= 0 && frame - this.frame > 600)) this.reset();
    this.frame = frame;
    const mode = r[GAME_MODE],
      map = u16(r, MAP_INDEX);
    if (mode === MODE_BATTLE) return;
    if (!shure(map)) {
      if (this.last) this.reset();
      return;
    }
    if (mode !== MODE_MAP || u16(r, 0xf750) !== 0 || u16(r, 0xde10) !== 0) return;
    const pointer = u32(r, 0xf736);
    if (!pointer) return;
    // During a fade the new map ID arrives before the exit table. Require
    // a loaded floor and a stationary leader before committing either end.
    const prior = this.last;
    if (prior && prior.map !== map) {
      if (pointer === this.pointer || u16(r, 0xe428) !== 0) {
        this.pending = 0;
        return;
      }
      if (!this.pending) {
        this.pending = frame;
        return;
      }
      if (frame - this.pending < 8) return;
    }
    const width = u16(r, 0xf722) >> 5,
      height = u16(r, 0xf720) >> 5;
    const x = u16(r, 0xe40a),
      y = u16(r, 0xe40e);
    if (!width || !height || width > 128 || height > 128 || x >= width * 32 || y >= height * 32 || (!x && !y)) return;
    const cell = (x >> 4) + ((y >> 4) << 8);
    let f = this.floors.get(map);
    if (!f) {
      f = { map, width, height, key: "", seen: "", path: [], chests: [] };
      this.floors.set(map, f);
    }
    if (prior?.map === map && prior.cell === cell) return;
    const next = { map, cell };
    if (
      prior &&
      prior.map !== map &&
      !this.links.some((l) => l.from.map === prior.map && l.from.cell === prior.cell && l.to.map === map && l.to.cell === cell)
    )
      this.links.push({ from: prior, to: next });
    this.last = next;
    this.pointer = pointer;
    this.pending = 0;
    const path = f.path;
    if (prior && prior.map === map && Math.abs(cellX(prior.cell) - cellX(cell)) + Math.abs(cellY(prior.cell) - cellY(cell)) === 16) {
      // Extend straight stretches in place.
      const prev = path.at(-2);
      if (
        prev !== undefined &&
        prev >= 0 &&
        (cell - prior.cell === 1 || cell - prior.cell === -1 ? cellY(prev) === cellY(cell) : cellX(prev) === cellX(cell)) &&
        (prior.cell - prev) * (cell - prior.cell) > 0
      )
        path.pop();
    } else if (path.length) path.push(-1);
    path.push(cell);
    if (path.length > 2048) path.splice(0, 512);
  }
  view(map: number, key: string, cells: string, chests: ChestDetail[]): Journey | undefined {
    const f = this.floors.get(map);
    if (!f || this.last?.map !== map || cells.length !== f.width * f.height || !key) return;
    f.key = key;
    f.seen = cells;
    f.chests = chests.filter((c) => cells[(c.y >> 5) * f.width + (c.x >> 5)] !== "0");
    return {
      floors: [...this.floors.values()].filter((a) => a.key).map((a) => ({ ...a, path: a.path.slice() })),
      links: this.links.slice(),
      current: map,
      revision: this.revision,
    };
  }
}
