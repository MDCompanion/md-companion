// Thunder Force II: the ground the player has shot away, kept out of the margins too.
//
// Shots empty cells of Plane A: energy chains in the side views of stages 1 and 4, blocks in the top
// views of stages 2, 3 and 4. The game does it with one instruction for each kind of view (US
// addresses, 6 bytes earlier in the Japanese release): it writes 0 to the chip's plane and to its copy
// of the plane at $FFC000, never to the map, so the map still has them. The cells are noted there.
//
// When the player comes back to a place (top views, and stage 4's side view, which flies back for a
// while) the game draws it whole again: a cell is out of the margins until the picture shows it whole.
// After a loaded state the chip's plane still shows what was shot away just left of a side view's picture.
// After a jump back in time (Rewind) only what was shot away later than that moment stands again.

import type { Genesis } from "../../machine/src/genesis.ts";
import { u16 } from "../shared/bytes.ts";

/** "clr.w (a2)", a2 in the copy of the plane: in the top view's shots, and in the side view's. */
export const EMPTIED = [0x2eac, 0x39ae] as const;
const EMPTY_A2 = [0x42, 0x52];
const COPY = 0xc000;
const ADDR_MODE = 0x9a38;
const ADDR_CAM_AX = 0x999e;
const ADDR_CAM_AY = 0x99a0;
/** Tiles of Plane A above the first are solid; those of them up to the second can be shot away. */
const ADDR_SOLID = 0x9a0c;
const ADDR_SOFT = 0x9a0e;
/** Columns left of a side view's picture that the plane still holds: 64 round, less the 40 shown and those being drawn. */
const HELD_LEFT = 20;

/** The cell of the world, near the picture, that place `at` of the 64-cell plane shows. */
const worldCell = (at: number, corner: number) => corner + ((at - corner + 12) & 63) - 12;

type Cell = (x: number, y: number) => number;

export class RemovedCells {
  /** The cells, each with the frame it was emptied in. */
  private readonly cells = new Map<number, number>();
  private frame = 0;
  /** The view the cells belong to: 0 = top, 1 = side. */
  private mode = 0;

  private readonly machine: Genesis;

  constructor(machine: Genesis, shift: number) {
    this.machine = machine;
    EMPTIED.forEach((at, mode) => {
      if (!EMPTY_A2.every((b, i) => machine.rom[at + shift + i] === b)) return;
      machine.onExec(at + shift, ({ ram, cpu }) => {
        if (u16(ram, ADDR_MODE) !== mode) return;
        this.now();
        if (this.mode !== mode) this.clear();
        this.mode = mode;
        const cell = ((cpu.r[10] & 0xffff) - COPY) >> 1;
        const x = worldCell(cell & 63, u16(ram, ADDR_CAM_AX) >> 3);
        const y = mode === 0 ? worldCell(cell >> 6, u16(ram, ADDR_CAM_AY) >> 3) : cell >> 6;
        this.cells.set(this.key(x, y), machine.frame);
      });
    });
  }

  private key(x: number, y: number): number {
    return this.mode === 0 ? ((y & 511) << 9) | (x & 511) : (y << 11) | x;
  }

  has(x: number, y: number): boolean {
    return this.cells.size !== 0 && this.cells.has(this.key(x, y));
  }

  /** Before each frame: when time has gone back, what was shot away from this frame on stands again. */
  now(): void {
    const { frame } = this.machine;
    if (frame < this.frame) for (const [key, at] of this.cells) if (at >= frame) this.cells.delete(key);
    this.frame = frame;
  }

  /** Forgets the cells the game has drawn again. `x0`, `y0` is the cell at the picture's corner. */
  look(x0: number, y0: number, plane: Cell): void {
    if (this.mode !== 0) {
      for (const key of this.cells.keys()) {
        const x = key & 2047;
        if (x > x0 && x < x0 + 39 && plane(x, key >> 11) !== 0) this.cells.delete(key);
      }
      return;
    }
    for (const key of this.cells.keys()) {
      const x = ((key & 511) - x0) & 511;
      const y = ((key >> 9) - y0) & 511;
      // Not at the picture's edges, where the plane may still hold the ground of another place.
      if (x > 0 && x < 39 && y > 2 && y < 27 && plane(key & 511, key >> 9) !== 0) this.cells.delete(key);
    }
  }

  /**
   * In a side view: what the chip's plane shows as shot away in the columns just left of the picture
   * (`x0` is its first cell). A column that came round from another place, as when the view has
   * flown back, does not agree with the map and says nothing.
   */
  beside(x0: number, plane: Cell, map: Cell): void {
    const { ram, frame } = this.machine;
    const solid = u16(ram, ADDR_SOLID);
    const soft = u16(ram, ADDR_SOFT);
    for (let x = Math.max(0, x0 - HELD_LEFT); x < x0; x++) {
      let agrees = true;
      const gone: number[] = [];
      for (let y = 0; y < 32 && agrees; y++) {
        const entry = plane(x, y);
        const whole = map(x, y);
        const tile = whole & 0x7ff;
        if (entry === 0 && tile > solid && tile <= soft) gone.push(y);
        else agrees = entry === whole;
      }
      if (!agrees || !gone.length) continue;
      if (this.mode !== 1) this.clear();
      this.mode = 1;
      for (const y of gone) if (!this.has(x, y)) this.cells.set(this.key(x, y), frame);
    }
  }

  /** Another stage, or another moment of play. */
  clear(): void {
    this.cells.clear();
  }
}
