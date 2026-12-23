// The game's own object and sprite routines, run again on a second machine for what it leaves out.
//
// The game fills its list of objects from a grid of placements, one 128-pixel column or row at a
// time (the pass at $19B78, after the sprites of the frame are built), so a wide picture reaches
// placements it has not made yet. For each of those the second machine gets a copy of the work RAM
// with that one object made as the pass makes it, runs the game's own object loop and sprite
// builder ($95D4) on it, and reads the pieces. The second machine's copy of the ROM differs in two
// ways only: its builder drops no piece, and its loop leaves out Donald and the objects of the
// screen. The game itself is only read.
//
// Such a thing is drawn only when two things are certain. The game will make it wholly outside the
// console's picture: a placement can be listed in another square than the one its place lies in, so
// that it comes from behind Donald or out of the air once he has passed; those stay out. And it is
// at rest: its picture stays the same from the second frame on, or drifts by a pixel at a time as a
// slow walker does. What flies, rolls, swings or rises stays out until the game has made it. The
// picture drawn is the one at rest: an object's very first is often half built.
import { s16, u16, u32 } from "../shared/bytes.ts";
import { Genesis } from "../../machine/src/genesis.ts";

export const SPAWN = 0x19b78;
/** The object loop followed by the sprite builder, and the builder alone. */
const LOOP = 0x95d4;
export const BUILD = 0x99a0;
/** The builder's start for one object (A0 the record). */
const BUILD_ONE = 0x9a26;
const RECORDS = 0x9000;
const DONALD = 0xa2c0;
/** Free for the second machine's stack: below the deepest the game's own reaches in play ($FEE8). */
const STACK = 0xfee0;
/** More instructions than any first frame takes (about 2,000), and than a full list to build. */
const LOOP_LIMIT = 20000;
const BUILD_LIMIT = 90000;
/** Frames a thing must be at rest to be drawn, and how many of them are run in one frame of play. */
const STILL_FRAMES = 24;
const FRAMES_A_TIME = 8;
/** The furthest a slow walker's pieces drift in those frames, a pixel at a time. */
const DRIFT = 10;
/** How far outside the picture pictures are made ready, beyond an object's own reach. */
const LEAD = 192;
/** Numbers a piece: x and y in the area, size, attribute word, and 1 for a part that comes a frame later. */
const PIECE = 5;

/** The picture of a waiting placement at rest, and what it was made from. */
interface Shape {
  readonly sig: number;
  readonly room: number;
  readonly x: number;
  readonly y: number;
  /** Frames run so far; the picture is known when they reach STILL_FRAMES. */
  frames: number;
  /** False when the thing was not at rest, or its picture could not be made: never drawn. */
  still: boolean;
  /** In the list of things the game draws before all others (bit 7 of the record's $0C). */
  front: boolean;
  /** The pieces' outline in the area. */
  box: [number, number, number, number];
  pieces: number[];
}

/** A picture being made: the second machine's work RAM between its frames. */
interface Job {
  readonly shape: Shape;
  readonly first: Group[];
  readonly camX: number;
  readonly camY: number;
  /** The pieces of the second frame and of the last one run. */
  rest: Group[];
  last: Group[];
}

/** Whether two pictures have the same pieces, none further than `most` from its place in the other. */
function alike(a: readonly Group[], b: readonly Group[], most: number): boolean {
  if (a.length !== b.length) return false;
  for (let g = 0; g < a.length; g++) {
    const p = a[g].pieces;
    const q = b[g].pieces;
    if (a[g].record !== b[g].record || p.length !== q.length) return false;
    for (let i = 0; i < p.length; i++) if (Math.abs(p[i] - q[i]) > (i & 2 ? 0 : most)) return false;
  }
  return true;
}

interface Group {
  record: number;
  pieces: number[];
}

export class SpriteTwin {
  private readonly machine: Genesis;
  private readonly shapes = new Map<number, Shape>();
  private readonly work = new Uint8Array(65536);
  private job: Job | null = null;

  constructor(rom: Uint8Array) {
    const copy = rom.slice();
    const put = (at: number, ...bytes: number[]) => copy.set(bytes, at);
    put(0x95ea, 0x4e, 0x71); // the object at $A300 (the screen's own) is not run
    put(0x960a, 0x60); // nor Donald
    put(0x9bb8, 0x7a, 0x00, 0x4e, 0x75); // no piece is dropped for its y
    put(0x9bce, 0x7a, 0x00, 0x4e, 0x75); // nor for its x
    this.machine = new Genesis(copy);
  }

  /** Runs the routine at `pc` to its return: its pieces by object, or null when it did not finish. */
  private call(pc: number, limit: number): Group[] | null {
    const { cpu, ram } = this.machine;
    cpu.r[15] = 0xffff0000 | STACK;
    ram.fill(0, STACK, STACK + 4);
    cpu.setSR(0x2700);
    cpu.halted = false;
    cpu.stopped = false;
    cpu.pc = pc;
    const groups: Group[] = [];
    let first = 4; // the four entries that mask the status bar
    const close = () => {
      const last = groups.at(-1);
      const end = ram[0xee40];
      for (; last && first < end; first++) {
        const at = 0xf300 + first * 8;
        last.pieces.push(s16(ram, at + 6) - 128, u16(ram, at) - 128, ram[at + 2] & 15, s16(ram, at + 4));
      }
    };
    for (let steps = 0; cpu.pc !== 0; steps++) {
      if (steps > limit || cpu.halted || cpu.stopped) return null;
      if (cpu.pc === BUILD_ONE) {
        close();
        groups.push({ record: cpu.r[8] & 0xffff, pieces: [] });
      }
      cpu.step();
    }
    close();
    return groups;
  }

  /** Forgets every picture: an area was loaded, and a door in it may have changed since. */
  forget(): void {
    this.shapes.clear();
    this.job = null;
  }

  /** The placement at `p`, made alone and run for its first frame. */
  private begin(live: Uint8Array, p: number, col: number, shape: Shape): Job | null {
    const { ram } = this.machine;
    ram.set(live);
    ram.fill(0, RECORDS, DONALD);
    ram.fill(0, 0x8f86, 0x8f8a); // no shake
    ram[p + 3] |= 1;
    ram[RECORDS + 1] = ram[p + 1];
    ram[RECORDS + 0x36] = ram[p + 2];
    ram[RECORDS + 0x2e] = (p + 3) >> 8;
    ram[RECORDS + 0x2f] = (p + 3) & 0xff;
    ram.copyWithin(RECORDS + 0x14, p + 5, p + 7);
    ram.copyWithin(RECORDS + 0x10, p + 7, p + 9);
    // The camera as the pass would find it: an object further out is taken away at once ($9A9A).
    const camX = Math.max(0, col - 3) * 128;
    let camY = u16(ram, 0x8520);
    if (shape.y < camY - 64 || shape.y > camY + 383) camY = Math.max(0, shape.y - 128);
    ram[0x8524] = camX >> 8;
    ram[0x8525] = camX & 0xff;
    ram[0x8520] = camY >> 8;
    ram[0x8521] = camY & 0xff;
    const first = this.call(LOOP, LOOP_LIMIT);
    this.work.set(ram);
    shape.frames = 1;
    return first && { shape, first, camX, camY, rest: [], last: [] };
  }

  /** The job's next frames; its shape is done when it was at rest for all of them, or was not. */
  private go(job: Job, frames: number): void {
    const { shape } = job;
    const { ram } = this.machine;
    ram.set(this.work);
    for (; frames > 0 && shape.frames < STILL_FRAMES; frames--) {
      const groups = this.call(LOOP, LOOP_LIMIT);
      if (!groups || (shape.frames > 1 && !(alike(groups, job.last, 1) && alike(groups, job.rest, DRIFT)))) {
        this.end(shape, false);
        return;
      }
      job.last = groups;
      if (++shape.frames > 2) continue;
      job.rest = groups;
      if (!this.picture(job)) {
        this.end(shape, false);
        return;
      }
    }
    this.work.set(ram);
    if (shape.frames >= STILL_FRAMES) this.end(shape, true);
  }

  /** The shape's pieces from the second frame. False when there are none, or they are placed on the screen and not in the area. */
  private picture({ shape, first, rest, camX, camY }: Job): boolean {
    const { box, pieces } = shape;
    for (const group of rest) {
      const flags = this.machine.ram[group.record + 0x0c];
      if (flags & 8) return false;
      if (flags & 0x80) shape.front = true;
      const before = first.filter((g) => g.record === group.record);
      // A walker is drawn where it starts from.
      const { pieces: from } = alike(before, [group], 1) ? before[0] : group;
      const built = new Set(
        before.flatMap((g) => Array.from({ length: g.pieces.length >> 2 }, (_, i) => g.pieces.slice(i * 4, i * 4 + 4).join())),
      );
      for (let i = 0; i < from.length; i += 4) {
        const piece = from.slice(i, i + 4);
        const [x, y, size, attribute] = [piece[0] + camX, piece[1] + camY, piece[2], piece[3]];
        // Parts the object makes itself, or sets right, come a frame after it.
        pieces.push(x, y, size, attribute, built.has(piece.join()) ? 0 : 1);
        box[0] = Math.min(box[0], x);
        box[1] = Math.min(box[1], y);
        box[2] = Math.max(box[2], x + ((size >> 2) + 1) * 8);
        box[3] = Math.max(box[3], y + ((size & 3) + 1) * 8);
      }
    }
    return pieces.length > 0;
  }

  private end(shape: Shape, still: boolean): void {
    shape.still = still;
    shape.frames = STILL_FRAMES;
    this.job = null;
  }

  /**
   * The picture of the placement at `p`, or null while it is not known yet. With `now` it is made
   * at once; else a few frames at a time, one placement after the other, by `work` below.
   */
  shape(live: Uint8Array, p: number, col: number, now: boolean): Shape | null {
    const sig = u16(live, p + 1);
    const room = u32(live, 0x8f34);
    const y = u16(live, p + 5);
    const x = u16(live, p + 7);
    let shape = this.shapes.get(p);
    if (!shape || shape.sig !== sig || shape.room !== room || shape.x !== x || shape.y !== y) {
      if (this.job && !now) return null;
      shape = { sig, room, x, y, frames: 0, still: false, front: false, box: [0xffff, 0xffff, -1, -1], pieces: [] };
      this.shapes.set(p, shape);
    }
    if (shape.frames >= STILL_FRAMES) return shape;
    if (shape.frames === 0 || (now && this.job?.shape !== shape)) {
      if (this.job && !now) return null;
      if (this.job) this.job.shape.frames = 0; // starts again later
      shape.pieces.length = 0;
      this.job = this.begin(live, p, col, shape);
      if (!this.job) this.end(shape, false);
    }
    if (now && this.job) this.go(this.job, STILL_FRAMES);
    return shape.frames >= STILL_FRAMES ? shape : null;
  }

  /** One frame's share of the picture being made. */
  step(): void {
    if (this.job) this.go(this.job, FRAMES_A_TIME);
  }

  /**
   * The pieces the builder dropped in the frame `live` was left at, from its own list of objects:
   * for a state just loaded, whose frame this machine never ran. Nothing when the kept pieces do
   * not come out as the game's own count of them.
   */
  dropped(live: Uint8Array, out: Int16Array, max: number): number {
    const { ram } = this.machine;
    ram.set(live);
    // The pictures as they were drawn: the builder must not step them on again.
    for (let a = RECORDS; a < 0xa340; a += 64) ram[a + 0x0d] |= 2;
    const groups = this.call(BUILD, BUILD_LIMIT);
    if (!groups) return 0;
    let count = 0;
    let kept = 4;
    for (const { pieces } of groups)
      for (let i = 0; i < pieces.length; i += 4) {
        const [x, y] = [pieces[i], pieces[i + 1]];
        if (x >= -32 && x < 320 && y >= -32 && y < 224) kept++;
        else if (count < max) out.set(pieces.slice(i, i + 4), count++ * 4);
      }
    return kept === live[0xee40] ? count : 0;
  }
}

/** Placements that are not drawn although they wait: beaten or walked off while in the picture. */
export type Hidden = Set<number>;

const twins = new WeakMap<Uint8Array, SpriteTwin>();
export function spriteTwin(rom: Uint8Array): SpriteTwin {
  let twin = twins.get(rom);
  if (!twin) twins.set(rom, (twin = new SpriteTwin(rom)));
  return twin;
}

/** A placement near the picture: its address, column and row of the grid, and place on the console's picture. */
type Visit = (p: number, col: number, row: number, x: number, y: number) => void;
/** An object's pieces reach up to this far from its place. */
const REACH = 64;

function eachNear(ram: Uint8Array, width: number, height: number, lead: number, visit: Visit): void {
  const columns = ram[0x8002];
  const rows = ram[0x8003];
  const index = 0x8000 + u16(ram, 0x8000);
  if (index < 0x8004 + rows * columns || index >= 0x8500) return;
  const left = u16(ram, 0x8524) - s16(ram, 0x8f86);
  const top = u16(ram, 0x8520) - s16(ram, 0x8f88);
  const outX = ((width - 319) >> 1) + REACH + lead;
  const outY = ((height - 223) >> 1) + REACH + lead;
  const lastCol = Math.min(columns - 1, (left + 320 + outX) >> 7);
  const lastRow = Math.min(rows - 1, (top + 224 + outY) >> 7);
  for (let col = Math.max(0, (left - outX) >> 7); col <= lastCol; col++) {
    for (let row = Math.max(0, (top - outY) >> 7); row <= lastRow; row++) {
      const id = ram[0x8004 + row * columns + col];
      if (!id) continue;
      const group = index + u16(ram, index + 2 * (id - 1));
      const end = group + 1 + (ram[group] + 1) * 9;
      if (end > 0x8500) continue;
      for (let p = group + 1; p < end; p += 9) {
        const x = u16(ram, p + 7) - left;
        const y = u16(ram, p + 5) - top;
        if (x > -outX && x < 320 + outX && y > -outY && y < 224 + outY) visit(p, col, row, x, y);
      }
    }
  }
}

/**
 * Whether the game will make this placement's object wholly outside the console's picture and
 * within its own bounds ($9A9A), by the camera's place when its square comes up. Moving right, column
 * `col` is filled as the camera reaches 128 times (col - 3); moving left, as it goes below 128 times
 * (col + 1); up and down the same. A picture ending on the square's own edge counts as outside.
 */
function comesFromOutside(shape: Shape, col: number, row: number, col0: number, row0: number): boolean {
  const { box, x, y } = shape;
  if (col > col0 + 3) {
    const camera = (col - 3) * 128;
    if (box[0] - camera < 320 + STEP || x - camera >= 512) return false;
  } else if (col < col0) {
    const camera = (col + 1) * 128;
    if (box[2] - camera > 0 || x - camera < -128) return false;
  }
  if (row > row0 + 3) {
    const camera = (row - 3) * 128;
    if (box[1] - camera < 224 + STEP || y - camera >= 512) return false;
  } else if (row < row0) {
    const camera = (row + 1) * 128;
    if (box[3] - camera > 0 || y - camera < -128) return false;
  }
  return true;
}
/** The furthest the camera moves in one frame, rounded up. */
const STEP = 16;

/**
 * For a moment whose past is not known: what waits behind Donald was met on his way here and is
 * gone, so it is hidden; what waits before him is still to come.
 */
export function hideBehind(ram: Uint8Array, width: number, height: number, facesRight: boolean, hidden: Hidden): void {
  eachNear(ram, width, height, 0, (p, _col, _row, x) => {
    if (facesRight ? x < 160 : x >= 160) hidden.add(p);
  });
}

/**
 * Adds the pictures of the placements the game has yet to make that reach into a picture `width` by
 * `height` round the console's, those the game draws in front of everything first. `hidden`, when
 * given, is kept up to date: a placement whose object is gone stays out of the picture until its
 * place has left it. `justMade`, when given, holds the placements drawn a frame ago: for those made
 * since, the parts that come a frame later are added. With `spread` the pictures are made ready a
 * little in each frame, from well outside the picture; without it at once.
 */
export function waiting(
  rom: Uint8Array,
  ram: Uint8Array,
  width: number,
  out: Int16Array,
  count: number,
  height = 224,
  hidden?: Hidden,
  justMade?: Set<number>,
  spread = false,
): number {
  const twin = spriteTwin(rom);
  const left = u16(ram, 0x8524) - s16(ram, 0x8f86);
  const top = u16(ram, 0x8520) - s16(ram, 0x8f88);
  const marginX = (width - 319) >> 1;
  const marginY = (height - 223) >> 1;
  // The four columns and rows the pass has filled, by the camera it last ran with. In there an
  // empty slot is an enemy beaten or an item taken, not one to come.
  const col0 = u16(ram, 0x852c) >> 7;
  const row0 = u16(ram, 0x8528) >> 7;
  const still: number[] = [];
  const drawn: { p: number; shape: Shape; late: boolean }[] = [];
  // Outlines of what is left out although it may stand in front of something else.
  const missing: (readonly number[])[] = [];
  if (spread) twin.step();
  eachNear(ram, width, height, spread ? LEAD : 0, (p, col, row, x, y) => {
    const near = Math.abs(x - 160) < 160 + marginX + REACH && Math.abs(y - 112) < 112 + marginY + REACH;
    const live = (ram[p + 3] & 1) !== 0;
    const late = live && justMade !== undefined && justMade.has(p);
    const kept = live || hidden?.has(p);
    if (kept && near) still.push(p);
    if ((kept || (col >= col0 && col < col0 + 4 && row >= row0 && row < row0 + 4)) && !late) return;
    // $19C80: mode exclusion and exhausted pickup.
    if (ram[p] & (1 << ram[0xff0d]) || (ram[p] & 0x20 && !ram[p + 4])) return;
    const shape = twin.shape(ram, p, col, !spread);
    if (!near) return;
    if (shape?.still && (late || comesFromOutside(shape, col, row, col0, row0))) drawn.push({ p, shape, late });
    else if (!shape) missing.push([x + left - 32, y + top - 48, x + left + 32, y + top + 16]);
    else if (shape.front) missing.push(shape.box);
  });
  const start = count;
  for (const front of [true, false]) {
    for (const { shape, late } of drawn) {
      if (shape.front !== front) continue;
      const { box, pieces } = shape;
      // What the game hides behind a thing that is left out is left out with it.
      if (!front && !late && missing.some((m) => box[0] < m[2] && box[2] > m[0] && box[1] < m[3] && box[3] > m[1])) continue;
      for (let i = 0; i < pieces.length; i += PIECE) {
        if (late && !pieces[i + 4]) continue;
        const sx = pieces[i] - left;
        const sy = pieces[i + 1] - top;
        if (sx <= -marginX - 32 || sx >= 320 + marginX || sy <= -marginY - 32 || sy >= 224 + marginY) continue;
        if (sx >= 0 && sx + 32 <= 320 && sy >= 0 && sy + 32 <= 224) continue; // wholly on the console's picture
        if ((count + 1) * 4 > out.length) break;
        const k = count++ * 4;
        out[k] = sx;
        out[k + 1] = sy;
        out[k + 2] = pieces[i + 2];
        out[k + 3] = pieces[i + 3];
      }
    }
    // The game's own list has the things in front first: so has this one.
    if (front && start > 0 && count > start) {
      const added = out.slice(start * 4, count * 4);
      out.copyWithin(added.length, 0, start * 4);
      out.set(added, 0);
    }
  }
  if (hidden) {
    hidden.clear();
    for (const p of still) hidden.add(p);
  }
  if (justMade) {
    justMade.clear();
    for (const { p, late } of drawn) if (!late) justMade.add(p);
  }
  return count;
}
