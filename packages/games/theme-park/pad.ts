// The game assembles this byte at $4FB0..$505C. Wait for the game's
// copy, then for release before asking for a second edge.
import { buttonMask } from "../../machine/src/genesis.ts";
import type { Point } from "./objects.ts";
import { camera, mapReady } from "./park.ts";

const masks = { Left: 1, Right: 2, Up: 4, Down: 8, A: 16, B: 32, Start: 128 };
export type Key = keyof typeof masks;
export function toward(p: Point, t: Point): Key | null {
  if (p.x !== t.x) return p.x < t.x ? "Right" : "Left";
  if (p.y !== t.y) return p.y < t.y ? "Down" : "Up";
  return null;
}
export class Press {
  key: Key | null = null;
  private wait = 0;
  private age = 0;
  constructor(key: Key, wait: number) {
    this.key = key;
    this.wait = wait;
  }
  next(r: Uint8Array): number | null {
    if (this.key) {
      if (!(r[0xcda2] & masks[this.key])) {
        if (++this.age > 24) return null;
        return buttonMask(this.key);
      }
      this.key = null;
    }
    return --this.wait >= 0 || r[0xcda2] ? 0 : null;
  }
}
export function valid(p: Point) {
  return Number.isInteger(p.x) && Number.isInteger(p.y) && p.x >= 1 && p.x <= 46 && p.y >= 1 && p.y <= 43;
}
export class Pan {
  target: Point | null = null;
  private press: Press | null = null;
  private left = 0;
  start(p: Point | null) {
    this.target = p && valid(p) ? p : null;
    this.press = null;
    this.left = 850;
  }
  pad(r: Uint8Array, held: { buttons: number; any: boolean }) {
    if (!this.target) return 0;
    if (held.any || held.buttons || !mapReady(r) || --this.left <= 0) {
      this.start(null);
      return 0;
    }
    if (this.press) {
      const next = this.press.next(r);
      if (next !== null) return next;
      this.press = null;
    }
    const dir = toward(camera(r), this.target);
    if (!dir) {
      this.start(null);
      return 0;
    }
    this.press = new Press(dir, 6);
    return this.press.next(r) ?? 0;
  }
}
