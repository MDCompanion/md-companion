// World of Illusion: things the level's own list holds that the game has not started yet, for the
// wide view's margins.
//
// Read from the ROM (US addresses, disassembled with tools/dev/m68kdis.ts):
//   $20B48 unpacks a room's list to $FF8000: a word (where the groups start), the grid's width and
//   height in squares of 128 pixels, one group number a square, then the groups. A group is a
//   count and nine bytes a thing: flags, kind, variant, started, how many are left (counted down
//   when flag bit 5 is set), y and x.
//   $209F0 starts the things of a square when the camera crosses a square's edge: the column 384
//   to 511 pixels right of the camera, or the one that ends at the camera's left edge. So going
//   right most things are up before the wide edge shows them and some are not; going left, none
//   are. The same goes for rows.
//   $F600 drops a thing left more than 128 pixels behind and marks it as not started; $F60E marks
//   one that was beaten the same way, and it comes back when its square is asked for again.
// The first picture of a thing is what its own first turn makes of it. That routine ($B480) and
// the game's sprite builder ($BA34) are run on a second machine, from a copy of the work RAM, so
// nothing is started in the game itself.

import { Genesis } from "../../machine/src/genesis.ts";
import { s16, u16 } from "../shared/bytes.ts";
import { piecesOf } from "./objects.ts";
import type { Reach } from "./objects.ts";

const LIST = 0x8000;
const LIST_END = 0x8500;
const GRID = 0x8002;
/** The game's own 48 places for what the list starts, then the players and 22 more for what those make. */
const FIRST = 0x9000;
const LISTED_END = 0x9c00;
const EXTRA = 0xa100;
const EXTRA_END = 0xa680;
const CAMERA_X = 0x8510;
const CAMERA_Y = 0x8538;
const PLAYER_X = 0xa010;
/** Where the console's stack begins, less a word for the way out. */
const STACK = 0xffbc;
/** The queues of things to draw: where each starts and where its end is kept. */
const QUEUES = [
  [0xf200, 0xfc9e],
  [0xf284, 0xfca0],
] as const;
/** Some things stand a little left of the square that holds them: this much is still past the console's right edge when the game asks for the square. */
const SHORT = 32;
/** No picture reaches further than this from its thing's place. */
export const REACH = 64;
const ANYWHERE: Reach = { left: -0x4000, right: 0x4000, top: -0x4000, bottom: 0x4000 };

/** One turn of a thing ($B480): the first bytes. */
const TURN = [0xd0, 0x40, 0xd0, 0x40, 0x22, 0x78, 0xfd, 0x74, 0x22, 0x71, 0x00, 0xfc, 0x4e, 0x91, 0x08, 0x28, 0x00, 0x00, 0x00, 0x0c];
/** One thing's sprites ($BA34), and how the Japanese cartridge begins the same routine. */
const BUILD = [0x22, 0x68, 0x00, 0x20, 0x70, 0x00, 0x30, 0x28, 0x00, 0x04, 0xd0, 0x40];
const BUILD_JAPAN = [0x20, 0x28, 0x00, 0x20, 0x67, 0x00, 0x01, 0x90, 0x22, 0x40, 0x70, 0x00, 0x30, 0x28, 0x00, 0x04, 0xd0, 0x40];

/** The one place in the game's code with these bytes, or -1. */
function find(rom: Uint8Array, bytes: readonly number[]): number {
  let found = -1;
  for (let a = 0xb000; a < 0xc000; a += 2) {
    if (!bytes.every((v, i) => rom[a + i] === v)) continue;
    if (found >= 0) return -1;
    found = a;
  }
  return found;
}

const put16 = (m: Uint8Array, at: number, v: number) => {
  m[at] = v >> 8;
  m[at + 1] = v;
};

export class Waiting {
  /** Per byte of the list: 1 once the game has started the thing there, or passed it over, until its place is out of view again. */
  private readonly held = new Uint8Array(LIST_END - LIST);
  /** The same, 1 while the thing there is in our picture: it stays for the one picture between the asking and the start. */
  private readonly shown = new Uint8Array(LIST_END - LIST);
  private readonly poses = new Map<number, Int16Array>();
  private room = -1;
  private frame = -1;
  private squareX = 0;
  private squareY = 0;
  private scratch: Genesis | null = null;
  private readonly turn: number;
  private readonly build: number;
  private readonly machine: Genesis;

  constructor(machine: Genesis) {
    this.machine = machine;
    this.turn = find(machine.rom, TURN);
    this.build = Math.max(find(machine.rom, BUILD), find(machine.rom, BUILD_JAPAN));
  }

  /** The pieces of one thing not started yet, from its place: x, y, size and attribute each. */
  private pose(p: number): Int16Array {
    const { ram } = this.machine;
    // Some things look towards the player.
    const key = p * 2 + (s16(ram, PLAYER_X) < u16(ram, p + 7) ? 0 : 1);
    let pose = this.poses.get(key);
    if (!pose) this.poses.set(key, (pose = this.ask(p)));
    return pose;
  }

  private call(pc: number, slot: number): boolean {
    const m = this.scratch!;
    const { cpu } = m;
    m.ram.fill(0, STACK, STACK + 4);
    cpu.r[15] = 0xffff0000 | STACK | 0;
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
    if (this.turn < 0 || this.build < 0) return none;
    this.scratch ??= new Genesis(this.machine.rom, { sound: false });
    const { ram } = this.scratch;
    ram.set(this.machine.ram);
    let slot = FIRST;
    while (slot < LISTED_END && u16(ram, slot)) slot += 64;
    // All taken for the moment: any will do here, as they come free before the camera gets there.
    if (slot >= LISTED_END) slot -= 64;
    const others = new Set<number>();
    for (let a = FIRST; a < EXTRA_END; a += 64) if (u16(ram, a) && a !== slot) others.add(a);
    ram.fill(0, slot, slot + 64);
    ram[p + 3] |= 1;
    ram[slot + 1] = ram[p + 1];
    ram[slot + 0x30] = ram[p + 2];
    put16(ram, slot + 0x2e, p + 3);
    ram.copyWithin(slot + 0x14, p + 5, p + 7);
    ram.copyWithin(slot + 0x10, p + 7, p + 9);
    for (const [from, end] of QUEUES) put16(ram, end, from);
    const x = s16(ram, p + 7);
    const y = s16(ram, p + 5);
    // The thing, then whatever it makes in a later place, in the game's order.
    for (let a = slot; a < EXTRA_END; a += 64) {
      if (a >= LISTED_END && a < EXTRA) continue;
      if (u16(ram, a) && !others.has(a) && !this.call(this.turn, a)) return none;
    }
    const queue: number[] = [];
    for (const [from, end] of QUEUES) for (let q = from; q < u16(ram, end); q += 2) queue.push(u16(ram, q));
    put16(ram, CAMERA_X, x - 160);
    put16(ram, CAMERA_Y, y - 96);
    put16(ram, 0xfccc, 0);
    put16(ram, 0xfcce, 0);
    const out = new Int16Array(80 * 4);
    let count = 0;
    for (const a of queue) {
      // One held at a fixed place on the picture is not part of the level.
      if (ram[a + 12] & 8) return none;
      ram[0xfc65] = 10;
      ram[0xfc9c] = 0x45;
      put16(ram, 0xfd60, 0xffff);
      put16(ram, 0xfd62, 0xf300);
      // The builder moves the animation on, then leaves it for the reader.
      if (!this.call(this.build, a)) return none;
      count = piecesOf(this.machine.rom, ram, a, out, count, false, ANYWHERE);
    }
    for (let i = 0; i < count * 4; i += 4) {
      out[i] -= 160;
      out[i + 1] -= 96;
    }
    return out.slice(0, count * 4);
  }

  /** Called instead of `add` before a frame in which the game is still busy with the last one. */
  wait(): void {
    this.frame = this.machine.frame;
  }

  /** Called before every frame, wide or not. Adds pieces to `out` from entry `count` and returns the new count. */
  add(view: Reach | null, out: Int16Array, count: number): number {
    const { ram, frame } = this.machine;
    const room = (u16(ram, 0xffda) << 16) | (u16(ram, 0xffdc) << 8) | u16(ram, 0xffde);
    const mode = u16(ram, 0xffd0);
    // After a state is loaded nobody knows what was beaten: the squares round the camera count as asked for.
    let first = frame !== this.frame + 1;
    this.frame = frame;
    // Paused, with the picture as it was.
    if (mode !== 3 && mode !== 0x800c && mode !== 0x000c) {
      this.room = -1;
      return count;
    }
    if (room !== this.room) {
      this.held.fill(0);
      this.shown.fill(0);
      this.poses.clear();
      this.room = room;
      first = true;
    }
    const width = ram[GRID];
    const height = ram[GRID + 1];
    const groups = LIST + u16(ram, LIST);
    if (!width || !height || groups < GRID + 2 + width * height || groups >= LIST_END) return count;
    const camX = s16(ram, CAMERA_X);
    const camY = s16(ram, CAMERA_Y);
    const squareX = camX >> 7;
    const squareY = camY >> 7;
    const fromX = this.squareX;
    const fromY = this.squareY;
    this.squareX = squareX;
    this.squareY = squareY;
    const see = view ?? { left: 0, right: 320, top: 0, bottom: 224 };
    const shakeX = s16(ram, 0xfccc);
    const shakeY = s16(ram, 0xfcce);
    for (let i = 0; i < width * height; i++) {
      const id = ram[GRID + 2 + i];
      if (!id) continue;
      let p = groups + u16(ram, groups + id * 2 - 2);
      if (p >= LIST_END) continue;
      const last = ram[p++];
      const column = i % width;
      const row = (i - column) / width;
      const nearX = column >= squareX - 1 && column <= squareX + 3;
      const nearY = row >= squareY - 1 && row <= squareY + 3;
      // The camera has just entered another square: the game has now asked for everything here.
      const asked = first
        ? nearX && nearY
        : (squareX !== fromX && nearY && column === (squareX > fromX ? squareX + 3 : squareX)) ||
          (squareY !== fromY && nearX && row === (squareY > fromY ? squareY + 3 : squareY));
      // What is still to be asked for on the way there, and will be near its square when it is.
      const ahead = column > squareX + 3;
      const behind = column < squareX;
      const above = !ahead && !behind && row < squareY;
      for (let k = 0; k <= last && p + 9 <= LIST_END; k++, p += 9) {
        const x = s16(ram, p + 7) - camX;
        const y = s16(ram, p + 5) - camY;
        const inView = x > see.left - REACH && x < see.right + REACH && y > see.top - REACH && y < see.bottom + REACH;
        const started = ram[p + 3] & 1;
        const h = p - LIST;
        const until = asked && this.shown[h] !== 0;
        this.shown[h] = 0;
        if (started || asked) this.held[h] = 1;
        else if (!inView) this.held[h] = 0;
        if (!view || !inView || started || (this.held[h] && !until) || (ram[p] & 0x20 && !ram[p + 4])) continue;
        const inX = u16(ram, p + 7) - column * 128;
        const inY = u16(ram, p + 5) - row * 128;
        const comes = ahead ? inX >= -SHORT && inX < 128 : behind ? inX >= 0 && inX < 128 : above && inY >= 0 && inY < 128;
        if (!comes && !until) continue;
        this.shown[h] = 1;
        const pose = this.pose(p);
        for (let q = 0; q < pose.length && count < out.length >> 2; q += 4) {
          const at = count++ * 4;
          out[at] = x + shakeX + pose[q];
          out[at + 1] = y + shakeY + pose[q + 1];
          out[at + 2] = pose[q + 2];
          out[at + 3] = pose[q + 3];
        }
      }
    }
    return count;
  }
}
