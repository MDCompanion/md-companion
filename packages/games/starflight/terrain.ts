// Starflight's wide view: the game's own terrain routine, called as a library. Pure.
//
// On a planet's surface the game draws terrain cell by cell: its routine at $003014 takes a
// world cell (x in D6, y in D5) and returns the name-table entry (tile, palette, flips) for it
// in D7. The game calls it only for the cells that fit the screen. Here it is called for any
// cell we like, on a second machine that holds a copy of the live machine's work RAM, so the
// live game is never disturbed. Results are remembered, because a planet's terrain does not
// change while the player is on it.
//
// Addresses come from addresses.ts, per revision. Checked against the game: for every cell on
// screen, the routine's answer equals what the game put in video memory (test/wideview.test.ts, on
// the surface).
//
// The second machine is a whole Genesis made on the first call on a surface (a few megabytes;
// the sound chips are not run). Only its 68000 and work RAM are used.

import { Genesis } from "../../machine/src/genesis.ts";
import { addressesOf, ramAddress } from "./addresses.ts";
import type { Addresses } from "./addresses.ts";

// Addresses (addresses.ts, per revision): the routine and a ROM address it never reaches by itself
// (reaching it means "returned"); the view origin on the surface in world pixels (8 per cell, the
// top-left of the console's picture); the game's copy of plane A's scroll position; the masks the
// game applies to world cell coordinates (the planet wraps); the location class (4 = on a surface).
const SURFACE = 4;
// 1 while the surface is shown zoomed out (landing, the vehicle's Map): one tile per 4 by 4 cells.
const ZOOMED = 0x82eb;

export class SurfaceTerrain {
  private readonly live: Genesis;
  private readonly a: Addresses;
  private scratch: Genesis | null = null;
  private readonly cache = new Map<number, number>();
  private syncedFrame = -1;
  private maskX = 0;
  private maskY = 0;
  private readonly zoomedAt: number;
  /** True while the game shows the surface zoomed out: tiles are 0x600 + the ground kind of every fourth cell. */
  zoomed = false;
  /** World pixel at the top-left of the console's picture, and the scroll position the game had then. */
  worldX = 0;
  worldY = 0;
  scrollX = 0;
  scrollY = 0;
  /** Calls made to the game's routine so far (the rest came from memory). */
  calls = 0;

  constructor(live: Genesis) {
    this.live = live;
    this.a = addressesOf(live.rom);
    this.zoomedAt = ramAddress(this.a.revision, ZOOMED);
  }

  private word(addr: number): number {
    return (this.live.ram[addr] << 8) | this.live.ram[addr + 1];
  }

  /**
   * Call once per frame. Returns true while the game is on a surface (terrain can be asked for),
   * and updates the view origin. Forgets remembered cells when the game leaves the surface.
   */
  update(): boolean {
    if (this.live.ram[this.a.ram.LOCATION_CLASS + 1] !== SURFACE) {
      // low byte only: the high byte is $FF after a load from a save slot (module.ts)
      if (this.cache.size) this.cache.clear();
      return false;
    }
    const maskX = this.word(this.a.ram.MASK_X);
    const maskY = this.word(this.a.ram.MASK_Y);
    const zoomed = this.live.ram[this.zoomedAt] === 1;
    if (maskX !== this.maskX || maskY !== this.maskY || zoomed !== this.zoomed) {
      this.cache.clear();
      this.maskX = maskX;
      this.maskY = maskY;
      this.zoomed = zoomed;
    }
    if (maskX === 0 || maskY === 0) return false;
    // Zoomed out the picture's origin is the same position divided by 4 (checked on the landing view).
    const shift = zoomed ? 2 : 0;
    this.worldX = this.word(this.a.ram.FINE_X) >> shift;
    this.worldY = this.word(this.a.ram.FINE_Y) >> shift;
    this.scrollX = this.word(this.a.ram.SCROLL_X);
    this.scrollY = this.word(this.a.ram.SCROLL_Y);
    return true;
  }

  /** A loaded position may be another planet of the same size: forget the cells remembered. */
  forget(): void {
    this.cache.clear();
  }

  /** Name-table entry for a world cell, as the game would draw it. */
  tile = (cellX: number, cellY: number): number => {
    if (this.zoomed) return this.zoomedTile(cellX, cellY);
    const x = cellX & this.maskX;
    const y = cellY & this.maskY;
    const key = (y << 16) | x;
    let entry = this.cache.get(key);
    if (entry === undefined) {
      entry = this.ask(x, y);
      this.cache.set(key, entry);
    }
    return entry;
  };

  /**
   * The kind of ground at a world cell, as the zoomed-out view (the vehicle's Map) asks for it: the
   * same routine with D7 non-zero. Not remembered (a check; surfacemap.ts reads it on its own).
   */
  kind(cellX: number, cellY: number): number {
    return this.ask(cellX & this.maskX, cellY & this.maskY, 1);
  }

  /** The zoomed-out picture's tile at a cell of it: the ground kind of the fourth cell, as ROM $2EDA draws it. */
  private zoomedTile(cellX: number, cellY: number): number {
    const x = (cellX * 4) & this.maskX;
    const y = (cellY * 4) & this.maskY;
    const key = (y << 16) | x;
    let entry = this.cache.get(key);
    if (entry === undefined) {
      entry = 0x600 + this.ask(x, y, 1);
      this.cache.set(key, entry);
    }
    return entry;
  }

  private ask(x: number, y: number, d7 = 0): number {
    if (!this.scratch) this.scratch = new Genesis(this.live.rom);
    const scratch = this.scratch;
    if (this.syncedFrame !== this.live.frame) {
      scratch.ram.set(this.live.ram);
      this.syncedFrame = this.live.frame;
    }
    const cpu = scratch.cpu;
    const RETURN_TO = this.a.rom.TERRAIN_RETURN;
    cpu.halted = false;
    cpu.stopped = false;
    cpu.irqLevel = 0;
    cpu.setSR(0x2700);
    cpu.r.fill(0);
    cpu.r[5] = y;
    cpu.r[6] = x;
    cpu.r[7] = d7;
    // A stack of its own, well below the game's, with the return address the loop watches for.
    const sp = 0xfff800;
    scratch.ram[sp & 0xffff] = 0;
    scratch.ram[(sp + 1) & 0xffff] = (RETURN_TO >> 16) & 0xff;
    scratch.ram[(sp + 2) & 0xffff] = (RETURN_TO >> 8) & 0xff;
    scratch.ram[(sp + 3) & 0xffff] = RETURN_TO & 0xff;
    cpu.r[15] = sp | 0xff000000;
    cpu.pc = this.a.rom.TERRAIN_ROUTINE;
    for (let steps = 0; cpu.pc !== RETURN_TO && steps < 20000 && !cpu.halted; steps++) cpu.step();
    this.calls++;
    return cpu.r[7] & 0xffff;
  }
}
