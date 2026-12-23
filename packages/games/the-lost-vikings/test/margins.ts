// Holds the far objects to the game's own drawing. When an object wakes, the pieces the game gives it
// are looked up in the pictures of the frames before: each piece that lay in the margins must have
// been there exactly as often as the game draws it, neither missing nor twice. An object the game
// has removed must not come back.
import type { Genesis } from "../../../machine/src/genesis.ts";
import { type MapSource, wideRenderer } from "../../../wideview/render.ts";
import { s16, u16, u32 } from "../../shared/bytes.ts";
import { areaKey } from "../level.ts";

const LOOK_BACK = 90;
// A creature has already moved a little, and may have turned, when its first list is built.
const FIRST_STEP = 14;

interface Shot {
  frame: number;
  x: number;
  y: number;
  drawn: Map<string, number>;
}
interface Drawing {
  x: number;
  y: number;
  width: number;
  height: number;
  key: string;
}
export interface Fault {
  what: "missing" | "twice" | "removed";
  frame: number;
  placement: number;
  type: number;
  frames: number;
}

const LEFT = 1,
  RIGHT = 2,
  UP = 4,
  DOWN = 8;

export class MarginCheck {
  readonly faults: Fault[] = [];
  /** Objects compared with the game's drawing when they woke, by type, and pieces found in the margins. */
  readonly woken = new Map<number, number>();
  /** Placements by number that were compared. */
  readonly compared = new Set<number>();
  pieces = 0;
  /** Extra pieces laid exactly over one of the game's own: place and picture, and the frames it lasted. */
  readonly doubled = new Map<string, number>();
  /** How many of those objects stood still, and were held to the exact place and picture. */
  still = 0;
  wideFrames = 0;
  /** Objects taken, used or killed, and looked for in the margins afterwards. */
  readonly removed = new Set<string>();
  /** Which ways the camera moved: a bit for each of left, right, up and down. */
  directions = 0;
  private readonly machine: Genesis;
  private level = "";
  private shots: Shot[] = [];
  private readonly asleepSince = new Map<number, number>();
  private readonly records = new Map<number, string>();
  private readonly poses = new Map<number, Drawing[]>();
  private readonly waiting = new Map<number, number>();
  private readonly known = new Set<number>();
  /** Creatures compared a step late, when they may have turned already. */
  private readonly late = new Set<number>();
  /** The twelve pictures the game builds for its creatures, as they were a step ago. */
  private pictures = new Uint8Array(0x1800);
  private map: MapSource | null = null;
  private margins = [0, 0, 0, 0];

  constructor(machine: Genesis) {
    this.machine = machine;
  }

  get ways() {
    return ["left", "right", "up", "down"].filter((_, i) => this.directions & (1 << i)).join(" ") || "camera still";
  }

  get allWays() {
    return this.directions === (LEFT | RIGHT | UP | DOWN);
  }

  private tiles(from: Uint8Array, at: number, size: number, attr: number) {
    const bytes = ((((size >> 2) & 3) + 1) * ((size & 3) + 1)) << 5;
    let hash = attr >> 11;
    let blank = true;
    for (let i = 0; i < bytes; i += 4) {
      const v = u32(from, (at + i) & 0xffff);
      if (v) blank = false;
      hash = Math.imul(hash ^ v, 0x01000193) ^ (hash >>> 15);
    }
    return blank ? null : `${size & 15}:${hash}`;
  }

  /** Every sprite of the picture just started: the chip's own list, then the module's extra ones. */
  private take(map: MapSource) {
    const { vdp, frame } = this.machine;
    const drawn = new Map<string, number>();
    const x0 = map.originX[0],
      y0 = map.originY[0];
    const add = (x: number, y: number, key: string | null) => {
      if (key === null) return;
      const at = `${x + x0},${y + y0},${key}`;
      drawn.set(at, (drawn.get(at) ?? 0) + 1);
    };
    const table = (vdp.reg[5] & 0x7e) << 9;
    for (let i = 0, n = 0; n < 80; n++) {
      const at = table + i * 8;
      const attr = u16(vdp.vram, at + 4),
        size = vdp.vram[at + 2];
      if (i >= 8 && u16(vdp.vram, at) > 1 && !map.spriteSet[i]) {
        add(s16(vdp.vram, at + 6) - 128, (u16(vdp.vram, at) & 511) - 128, this.tiles(vdp.vram, (attr & 0x7ff) << 5, size, attr));
      }
      i = vdp.vram[at + 3] & 0x7f;
      if (!i) break;
    }
    const listed = new Set(drawn.keys());
    const extra = map.extraEntry!;
    for (let e = 0; e < map.extraCount! * 4; e += 4) {
      const attr = extra[e + 3] & 0xffff;
      const from = extra[e + 2] & 0x100 ? map.mapTiles! : vdp.vram;
      const key = this.tiles(from, (attr & 0x7ff) << 5, extra[e + 2], attr);
      const at = `${extra[e] + x0},${extra[e + 1] + y0},${key}`;
      if (key !== null && listed.has(at)) this.doubled.set(at, (this.doubled.get(at) ?? 0) + 1);
      add(extra[e], extra[e + 1], key);
    }
    const last = this.shots.at(-1);
    if (last && last.frame === frame - 1) {
      if (x0 < last.x) this.directions |= LEFT;
      if (x0 > last.x) this.directions |= RIGHT;
      if (y0 < last.y) this.directions |= UP;
      if (y0 > last.y) this.directions |= DOWN;
    }
    this.shots.push({ frame, x: x0, y: y0, drawn });
    if (this.shots.length > LOOK_BACK) this.shots.shift();
    this.wideFrames++;
  }

  /** The pieces of an awake actor, where the game has them in the level. */
  private pose(slot: number): Drawing[] {
    const { ram, vdp } = this.machine;
    const from = u16(ram, 0x9566 + slot);
    const out: Drawing[] = [];
    for (let i = from; i < from + u16(ram, 0x958e + slot) * 2; i += 2) {
      if ((ram[0x87be + i] & 0xe1) !== 0x80) continue;
      const size = ram[0x8bbf + i];
      const attr = (u16(ram, 0x814e) + u16(ram, 0x8abe + i)) & 0xffff;
      const key = this.tiles(vdp.vram, (attr & 0x7ff) << 5, size, attr);
      if (key === null) continue;
      const x = s16(ram, 0x88be + i),
        y = s16(ram, 0x89be + i);
      out.push({ x, y, width: (((size >> 2) & 3) + 1) * 8, height: ((size & 3) + 1) * 8, key: `${x},${y},${key}` });
    }
    return out;
  }

  /** In the margins of this picture, or in the rows of the console's picture that its bar covers. */
  private inMargins(p: Drawing, shot: Shot) {
    const x = p.x - shot.x,
      y = p.y - shot.y;
    const [left, right, top, bottom] = this.margins;
    if (x + p.width <= -left || x >= 320 + right || y + p.height <= -top || y >= 224 + bottom) return false;
    return x < 0 || x + p.width > 320 || y < 48 || y + p.height > 224;
  }

  /** A piece of the same size within a step's walk of this one, or one that only comes into view by that step. */
  private near(p: Drawing, shot: Shot) {
    const step = FIRST_STEP;
    for (const key of shot.drawn.keys()) {
      const [x, y, size] = key.split(/[,:]/).map(Number);
      if (size === Number(p.key.split(/[,:]/)[2]) && Math.abs(x - p.x) <= step && Math.abs(y - p.y) <= step) return true;
    }
    const inner = { ...p, x: p.x + step, y: p.y + step, width: Math.max(0, p.width - 2 * step), height: Math.max(0, p.height - 2 * step) };
    return !this.inMargins(inner, shot);
  }

  private report(what: Fault["what"], placement: number, type: number, frames: number) {
    if (frames) this.faults.push({ what, frame: this.machine.frame, placement, type, frames });
  }

  private compare(placement: number, type: number, pose: Drawing[], since: number, moving: boolean) {
    const want = new Map<string, number>();
    for (const p of pose) want.set(p.key, (want.get(p.key) ?? 0) + 1);
    let missing = 0,
      twice = 0,
      seen = 0;
    for (const shot of this.shots) {
      if (shot.frame < since) continue;
      let less = false,
        more = false;
      for (const p of pose) {
        if (!this.inMargins(p, shot)) continue;
        seen++;
        const n = shot.drawn.get(p.key) ?? 0;
        if (n < want.get(p.key)! && !(moving && this.near(p, shot))) less = true;
        if (n > want.get(p.key)!) more = true;
      }
      if (less) missing++;
      if (more) twice++;
    }
    if (!seen) return;
    if (!moving) this.still++;
    // Memory can be a step ahead of the screen, so a creature walking over the bounds may slip one frame.
    if (moving && missing === 1) missing = 0;
    this.pieces += seen;
    this.compared.add(placement);
    this.woken.set(type, (this.woken.get(type) ?? 0) + 1);
    this.report("missing", placement, type, missing);
    this.report("twice", placement, type, twice);
  }

  /** One frame of the game with this check round it. */
  runFrame(view: { beforeFrame(): boolean }) {
    const m = this.machine,
      r = m.ram;
    view.beforeFrame();
    const renderer = wideRenderer(m)!;
    const map = renderer.map;
    if (map && map !== this.map) {
      this.map = map;
      const ready = map.ready;
      map.ready = (chip) => {
        const ok = ready.call(map, chip);
        if (ok) this.take(map);
        return ok;
      };
    }
    this.margins = [renderer.left, renderer.right, renderer.top, renderer.bottom];
    const level = areaKey(m.rom, r);
    if (level !== this.level) {
      this.level = level;
      this.shots = [];
      for (const o of [this.asleepSince, this.records, this.poses, this.waiting, this.known, this.late]) o.clear();
    }
    // The first of the three sprite lists of a step was built from the actors as they are now.
    const first = u16(r, 0x8304) === 2;
    m.runFrame();
    if (first) this.step();
  }

  private step() {
    const m = this.machine,
      r = m.ram,
      now = m.frame;
    const awake = new Map<number, number>();
    for (let s = u16(r, 0x830c); s < u16(r, 0x834c); s += 2) if (u16(r, 0x8de6 + s)) awake.set(u16(r, 0x91a6 + s), s);
    for (let id = 0, at = 0x9ae8; !(r[at] & 0x80); id++, at += 14) {
      const type = u16(r, at + 8);
      const record = r.subarray(at, at + 14).join();
      if (record !== this.records.get(id)) {
        this.records.set(id, record);
        this.poses.delete(id);
        if (this.known.has(id) && !awake.has(id)) this.asleepSince.set(id, now);
      }
      const slot = awake.get(id);
      if (slot === undefined) {
        this.waiting.delete(id);
        this.late.delete(id);
        if (!this.asleepSince.has(id)) this.asleepSince.set(id, this.known.has(id) ? now : 0);
        this.known.add(id);
        if (r[0x832c + (id >> 3)] & (1 << (id & 7))) {
          // Taken, used or dead: nothing of it is left where the game first drew it.
          const shot = this.shots.at(-1);
          const place = shot ? (this.poses.get(id)?.filter((p) => this.inMargins(p, shot)) ?? []) : [];
          if (!place.length || now - this.asleepSince.get(id)! <= 3) continue;
          this.removed.add(`${this.level} ${id}`);
          if (place.some((p) => shot!.drawn.has(p.key))) this.report("removed", id, type, 1);
        }
        continue;
      }
      this.known.add(id);
      const since = this.asleepSince.get(id);
      if (since === undefined) continue;
      // The first step places an object; a few get their picture on the second.
      const cls = 0x18000 + u16(r, 0x91ce + slot) * 20;
      const steps = (this.waiting.get(id) ?? 0) + 1;
      this.waiting.set(id, steps);
      if (u16(r, 0x8dbe + slot) === ((u16(m.rom, cls + 4) + 3) & 0xffff)) continue;
      const pose = this.pose(slot);
      // Until its own is sent, a creature shows what the last one in its place left there.
      const own = u16(r, 0x9336 + slot) * 32;
      const drawsOwn = u16(m.rom, cls) === 0xfffe;
      const sent = !drawsOwn || this.pictures.subarray(own, own + 512).some((b, i) => b !== r[0xa112 + own + i]);
      if (steps < 3 && (!pose.length || !sent)) {
        this.late.add(id);
        continue;
      }
      const home = u16(r, 0x921e + slot) === u16(r, at) && u16(r, 0x9246 + slot) === u16(r, at + 2);
      const still = !u16(r, 0x9426 + slot) && !u16(r, 0x944e + slot);
      this.compare(id, type, pose, since, !home || !still || this.late.delete(id));
      this.poses.set(id, pose);
      this.waiting.delete(id);
      this.asleepSince.delete(id);
    }
    this.pictures = r.slice(0xa112, 0xa112 + 0x1800);
  }
}

/** Draws nothing but asks the wide view for each frame's sprites all the same: several times faster. */
export function listOnly(m: Genesis) {
  const renderer = wideRenderer(m)!;
  m.vdp.onLine = (line) => {
    if (line === 0) renderer.renderLine(0);
  };
}
