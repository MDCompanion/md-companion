// Castle of Illusion: things the level's own list holds that the game has not started yet, for the
// wide view's margins.
//
// Read from the ROM (US/Europe addresses, disassembled with tools/dev/m68kdis.ts):
//   $06D6B4 unpacks a room's list to $FFCA00: a word (where the groups start), the grid's width
//   and height in squares of 128 pixels, one group number a square, then the groups. A group is a
//   count and nine bytes a thing: the modes that leave it out and its pool (bits 7 and 6), kind,
//   variant, started, how many are left (counted down when bit 5 is set), y and x.
//   $06D52A starts the things of a square when the camera crosses a square's edge: the column 384
//   to 511 pixels right of the camera, or the one that begins up to 127 pixels left of it. So
//   going right most things are up before the wide edge shows them and some are not; going left,
//   none are. The same goes for rows. The square is the one the list names: a few things stand in
//   another, are started too far away to stay, and never appear. $1C94 marks a thing as not started again when it is beaten or left far behind.
// The first picture of a thing is what its own start routine makes of it. That routine ($1904) and
// the game's sprite builder ($1AB6) are run on a second machine, from a copy of the work RAM, so
// nothing is started in the game itself.

import { Genesis } from "../../machine/src/genesis.ts";
import { s16, u16, u32 } from "../shared/bytes.ts";

const LIST = 0xca00;
const GRID = 0xca02;
const OBJECTS = 0xd000;
const OBJECTS_END = 0xe000;
const CAMERA_X = 0xfa84;
const CAMERA_Y = 0xfa80;
const MODE = 0xff0d;
/** Where a thing is put on the second machine's picture, so that all of it is inside. */
const AT_X = 160;
const AT_Y = 96;
/** No picture reaches further than this from its thing's place. */
export const REACH = 64;

/** The object's own routine and the sprite builder, on the two releases. */
const PLACES = [
  { start: 0x1904, build: 0x1ab6 },
  { start: 0x190a, build: 0x1abc },
];
const START_BYTES = [0x0c, 0x40, 0x00, 0xc8, 0x65, 0x12];
const BUILD_BYTES = [0x22, 0x68, 0x00, 0x06, 0x70, 0x00, 0x10, 0x28];

/** What the console's picture and the margins cover, counted from the console's top-left corner. */
export interface Reach {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const put16 = (m: Uint8Array, at: number, v: number) => {
  m[at] = v >> 8;
  m[at + 1] = v;
};

export class Waiting {
  /** Per byte of the list: 1 once the game has started the thing there, or passed it over, until its place is out of view again. */
  private readonly held = new Uint8Array(OBJECTS - LIST);
  private readonly poses = new Map<number, Int16Array>();
  private room = -1;
  private frame = -1;
  /** Set while a room is being set up. */
  private fresh = true;
  private squareX = 0;
  private squareY = 0;
  private scratch: Genesis | null = null;
  private readonly at: { start: number; build: number } | undefined;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    const rom = machine.rom;
    this.at = PLACES.find(
      (p) => START_BYTES.every((v, i) => rom[p.start + i] === v) && BUILD_BYTES.every((v, i) => rom[p.build + i] === v),
    );
  }

  /** The pieces of one thing not started yet, from its place: x, y, size and attribute each. */
  private pose(p: number): Int16Array {
    const live = this.machine;
    // Some things look towards Mickey.
    const side = s16(live.ram, 0xdc10) < u16(live.ram, p + 7) ? 0 : 1;
    const key = p * 2 + side;
    let pose = this.poses.get(key);
    if (!pose) this.poses.set(key, (pose = this.ask(p)));
    return pose;
  }

  private call(pc: number, slot: number): boolean {
    const m = this.scratch!;
    const cpu = m.cpu;
    m.ram.fill(0, 0xfe00, 0xfe04);
    cpu.r[15] = 0xfffffe00 | 0;
    cpu.r[8] = 0xffff0000 | slot | 0;
    cpu.r[0] = u16(m.ram, slot);
    cpu.setSR(0x2700);
    cpu.pc = pc;
    let steps = 0;
    while (cpu.pc !== 0 && steps++ < 20000 && !cpu.halted) cpu.step();
    return cpu.pc === 0;
  }

  private ask(p: number): Int16Array {
    const none = new Int16Array(0);
    if (!this.at) return none;
    const live = this.machine.ram;
    this.scratch ??= new Genesis(this.machine.rom);
    const ram = this.scratch.ram;
    ram.set(live);
    const flags = ram[p];
    const [from, to] = flags & 0x80 ? [0xd000, 0xd800] : flags & 0x40 ? [0xdd80, 0xe000] : [0xd400, 0xdc00];
    let slot = from;
    while (slot < to && u16(ram, slot)) slot += 64;
    // All taken for the moment: any will do here, as they come free before the camera gets there.
    if (slot >= to) slot -= 64;
    const others = new Set<number>();
    for (let a = OBJECTS; a < OBJECTS_END; a += 64) if (u16(ram, a) && a !== slot) others.add(a);
    ram.fill(0, slot, slot + 64);
    ram[p + 3] |= 1;
    ram[slot + 1] = ram[p + 1];
    ram[slot + 0x29] = ram[p + 2];
    put16(ram, slot + 0x24, p + 3);
    ram.copyWithin(slot + 0x14, p + 5, p + 7);
    ram.copyWithin(slot + 0x10, p + 7, p + 9);
    const x = s16(ram, p + 7);
    const y = s16(ram, p + 5);
    put16(ram, 0xf28a, 0xe800);
    put16(ram, 0xf28e, 0xe882);
    // The thing, then whatever it makes in a later place, in the game's order.
    for (let a = slot; a < OBJECTS_END; a += 64) {
      if (a >= 0xdc00 && a < 0xdc40) continue;
      if (u16(ram, a) && !others.has(a) && !this.call(this.at.start, a)) return none;
    }
    const queue: number[] = [];
    for (let q = 0xe800; q < u16(ram, 0xf28a); q += 2) queue.push(u16(ram, q));
    for (let q = 0xe882; q < u16(ram, 0xf28e); q += 2) queue.push(u16(ram, q));
    ram[0x9801] = 0;
    put16(ram, 0xf220, 0xffff);
    put16(ram, 0xf222, 0xf500);
    ram[0xf401] = 0;
    ram[0xf402] = 0x49;
    put16(ram, CAMERA_X, x - AT_X);
    put16(ram, CAMERA_Y, y - AT_Y);
    for (const a of queue) {
      // One held at a fixed place on the picture is not part of the level.
      if (ram[a + 2] & 8 || !u32(ram, a + 6)) return none;
      if (!this.call(this.at.build, a)) return none;
    }
    const n = (u16(ram, 0xf222) - 0xf500) >> 3;
    const out = new Int16Array(n * 4);
    for (let i = 0; i < n; i++) {
      const e = 0xf500 + i * 8;
      out[i * 4] = u16(ram, e + 6) - 128 - AT_X;
      out[i * 4 + 1] = u16(ram, e) - 128 - AT_Y;
      out[i * 4 + 2] = ram[e + 2];
      out[i * 4 + 3] = u16(ram, e + 4);
    }
    return out;
  }

  /** Whether the game has made the object for a started thing but not yet run it. */
  private unborn(p: number): boolean {
    const ram = this.machine.ram;
    for (let a = OBJECTS; a < OBJECTS_END; a += 64) if (u16(ram, a) && u16(ram, a + 0x24) === p + 3) return !u32(ram, a + 6);
    return false;
  }

  /** Called instead of `add` before a frame in which the game is still busy with the last one. */
  wait(): void {
    this.frame = this.machine.frame;
  }

  /** Called before every frame, wide or not. Adds pieces to `out` from entry `count` and returns the new count. */
  add(view: Reach | null, out: Int16Array, count: number): number {
    const ram = this.machine.ram;
    const room = u16(ram, 0xff42);
    const frame = this.machine.frame;
    const jumped = frame !== this.frame + 1;
    this.frame = frame;
    const mode = u16(ram, 0xf300);
    // 12: a room is being set up. 16: Toyland's fold, which leaves everything as it was.
    // After a state is loaded nobody knows what was beaten: the squares round the camera count as asked for.
    const first = this.fresh || jumped;
    if (mode === 12 || room !== this.room) {
      this.held.fill(0);
      this.poses.clear();
      this.room = room;
      this.fresh = true;
    }
    if (mode !== 14) return count;
    this.fresh = false;
    const width = ram[GRID];
    const height = ram[GRID + 1];
    const groups = LIST + u16(ram, LIST);
    if (!width || !height || groups < GRID + 2 + width * height || groups >= OBJECTS) return count;
    const camX = s16(ram, CAMERA_X);
    const camY = s16(ram, CAMERA_Y);
    const squareX = camX >> 7;
    const squareY = camY >> 7;
    const from = this.squareX;
    const over = this.squareY;
    this.squareX = squareX;
    this.squareY = squareY;
    const see = view ?? { left: 0, right: 320, top: 0, bottom: 224 };
    const turned = ram[0x9801] !== 0;
    for (let i = 0; i < width * height; i++) {
      const id = ram[GRID + 2 + i];
      if (!id) continue;
      let p = groups + u16(ram, groups + id * 2 - 2);
      if (p >= OBJECTS) continue;
      const last = ram[p++];
      const column = i % width;
      const row = (i - column) / width;
      // The camera has just entered another square: the game has now asked for everything here.
      const nearX = column >= squareX - 1 && column <= squareX + 3;
      const nearY = row >= squareY - 1 && row <= squareY + 3;
      const asked = first
        ? nearX && nearY
        : (squareX !== from && nearY && column === (squareX > from ? squareX + 3 : squareX)) ||
          (squareY !== over && nearX && row === (squareY > over ? squareY + 3 : squareY));
      // What is still to be asked for on the way there, and will be near its square when it is.
      const ahead = column > squareX + 3;
      const behind = column < squareX;
      const above = !ahead && !behind && row < squareY;
      for (let k = 0; k <= last && p + 9 <= OBJECTS; k++, p += 9) {
        const x = u16(ram, p + 7) - camX;
        const y = u16(ram, p + 5) - camY;
        const inView = x > see.left - REACH && x < see.right + REACH && y > see.top - REACH && y < see.bottom + REACH;
        const born = ram[p + 3] & 1;
        const h = p - LIST;
        if (born || asked) this.held[h] = 1;
        else if (!inView) this.held[h] = 0;
        if (!view || !inView) continue;
        if (born) {
          if (!this.unborn(p)) continue;
        } else {
          const inX = u16(ram, p + 7) - column * 128;
          const inY = u16(ram, p + 5) - row * 128;
          const comes = x > 160 ? ahead && inX >= -80 && inX < 128 : behind ? inX >= 0 && inX < 136 : above && inY >= 0 && inY < 136;
          if (this.held[h] || !comes) continue;
        }
        if (ram[p] & (1 << ram[MODE]) || (ram[p] & 0x20 && !ram[p + 4])) continue;
        const pose = this.pose(p);
        for (let q = 0; q < pose.length && count < out.length >> 2; q += 4) {
          const at = count++ * 4;
          const tall = ((pose[q + 2] & 3) + 1) * 8;
          const top = y + pose[q + 1];
          out[at] = x + pose[q];
          out[at + 1] = turned ? 192 - top - tall : top;
          out[at + 2] = pose[q + 2];
          out[at + 3] = turned ? pose[q + 3] ^ 0x1000 : pose[q + 3];
        }
      }
    }
    return count;
  }
}
