// Thunder Force II, top view: the ground enemies the game has not woken yet, for the margins.
//
// Read from the ROM (US addresses; the data from $010000 on is the same in the Japanese release):
//   Each top view has a list of up to 256 ground enemies at $FFB000, 8 bytes each: x and y in cells of
//   8 pixels in Plane B's world (2,048 by 2,048 pixels, going round), kind (0 = none), strength, two
//   bytes for its shots, a spare, and the number of its record while it is awake (0 = not awake).
//   Every turn $3AC0 wakes those within 48 pixels left of and above the console's picture, 16 right
//   of it or just under it: a record at $FF8F00 on, its place from the list. It puts away those that
//   leave, and shot ones stay in the list as a wreck kind. None of them ever moves.
//   A kind's record at $010260 (16 bytes) gives its sprites, tile word and size. Its routine, at
//   $010110, may choose another tile word: kind 2, a turret that opens and shuts, by the turn counter
//   ($FF9800) and its strength; kind 9 by the direction to the ship. The others keep the first.
// So for one that waits, both the place and the picture are the ones it has the moment it wakes. The
// test compares them with the game's own records for every one that is awake.
// Nothing is woken, and flying enemies are not here: the game makes them at the picture's edge.

import { s8, u16 } from "../shared/bytes.ts";

/** The list in work RAM. */
export const GROUND_LIST = 0xb000;
export const GROUND_ENTRIES = 256;
const LIST_BYTES = GROUND_ENTRIES * 8;
const KINDS = 0x10260;
/** Kinds 1 to 9 are enemies, 14 to 18 wrecks. 10 to 13 have no sprites, and 19 is an explosion, which never waits. */
const LAST_KIND = 18;
const TURRET = 2;
const AIMING = 9;
const TURRET_POSES = 0x10b46;
const AIMING_POSES = 0x10c0c;
const AIM_TABLE = 0x1093c;
/** The ship's place in the picture, always the same in the top view. */
const SHIP_X = 0x94;
const SHIP_Y = 0x5c;
const ADDR_TURN = 0x9800;
const ADDR_CAM_BX = 0x99a2;
const ADDR_CAM_BY = 0x99a4;

/** The first tile word and the size in cells of a kind, from its record in the ROM. */
export function kindOf(rom: Uint8Array, kind: number): { tile: number; wide: number; tall: number } {
  const at = KINDS + kind * 16;
  return { tile: u16(rom, at + 2), wide: rom[at + 4], tall: rom[at + 5] };
}

/** The nearest copy of a place in the world, 2,048 pixels round, to the middle of the console's picture. */
export const near = (v: number, middle: number) => ((v - middle + 1024) & 2047) - 1024 + middle;

/** The game's own direction, 0 to 15, from a place to the ship ($0108A2). */
export function direction(rom: Uint8Array, dx: number, dy: number): number {
  const quadrant = (dx < 0 ? 1 : 0) | (dy < 0 ? 2 : 0);
  const run = Math.abs(dx) * 3;
  let step = 4;
  if (run) {
    const rise = Math.abs(dy) * 400;
    let slope = Math.floor(rise / run);
    if (slope > 0xffff) slope = rise & 0xffff; // the processor leaves the number as it was
    step = [0x13, 0x42, 0x95, 0x1f6].findIndex((most) => slope <= most);
  }
  if (step < 0 || step > 3) return quadrant < 2 ? 4 : 12;
  return rom[AIM_TABLE + quadrant * 4 + step];
}

export class GroundEnemies {
  /** The list as it was when the game built its latest sprites, and what their pictures depend on. */
  private list = new Uint8Array(LIST_BYTES);
  private turn = 0;
  private camX = 0;
  private camY = 0;
  /** The camera when the pictures were chosen: the turn before. */
  private poseX = 0;
  private poseY = 0;
  /** The latest list's tile words, and both as they were when the sprites now on show were sent. */
  private tiles = new Uint16Array(GROUND_ENTRIES);
  private shownList = new Uint8Array(LIST_BYTES);
  private shownTiles = new Uint16Array(GROUND_ENTRIES);
  private readonly rom: Uint8Array;

  constructor(rom: Uint8Array) {
    this.rom = rom;
  }

  /** The game starts to build a turn's sprites. */
  build(ram: Uint8Array): void {
    this.list.set(ram.subarray(GROUND_LIST, GROUND_LIST + LIST_BYTES));
    this.turn = u16(ram, ADDR_TURN);
    this.poseX = this.camX;
    this.poseY = this.camY;
    this.camX = u16(ram, ADDR_CAM_BX);
    this.camY = u16(ram, ADDR_CAM_BY);
    for (let n = 0; n < GROUND_ENTRIES; n++) this.tiles[n] = this.waits(n) ? this.tile(n) : 0;
  }

  /** Those sprites go to the chip: the game may build the next ones before this picture is drawn. */
  send(): void {
    [this.list, this.shownList] = [this.shownList, this.list];
    [this.tiles, this.shownTiles] = [this.shownTiles, this.tiles];
  }

  /** Nothing waits until the game builds its next list. */
  clear(): void {
    this.tiles.fill(0);
    this.shownTiles.fill(0);
  }

  private waits(n: number): boolean {
    const kind = this.list[n * 8 + 2];
    return kind !== 0 && kind <= LAST_KIND && this.list[n * 8 + 7] === 0;
  }

  /** The tile word an entry has, or would have if it were awake. */
  tile(n: number): number {
    const { rom, list } = this;
    const at = n * 8;
    const kind = KINDS + list[at + 2] * 16;
    if (list[at + 2] === TURRET) {
      const count = (list[at + 3] & 7) * 16 + this.turn - 1;
      return u16(rom, kind + 2) + rom[TURRET_POSES + ((count >> 3) & 15)];
    }
    if (list[at + 2] === AIMING) {
      const dx = SHIP_X - near(list[at] * 8 - this.poseX, 160) - s8(rom, kind + 6);
      const dy = SHIP_Y - near(list[at + 1] * 8 - this.poseY, 112) - s8(rom, kind + 7);
      return u16(rom, AIMING_POSES + (((direction(rom, dx, dy) + 1) & 15) >> 1) * 2);
    }
    return u16(rom, kind + 2);
  }

  /**
   * Writes the waiting enemies that touch a picture reaching `sideways` and `upDown` pixels past the
   * console's into `out` from entry `count` on (x, y, size, tile word, as the renderer's extra
   * sprites), and returns the new count. `originX` and `originY` are Plane B's place in this frame.
   */
  waiting(out: Int16Array, count: number, originX: number, originY: number, sideways: number, upDown: number): number {
    const { rom, shownList: list, shownTiles } = this;
    for (let n = 0; n < GROUND_ENTRIES; n++) {
      const at = n * 8;
      if (shownTiles[n] === 0) continue; // nothing there, or awake
      const { wide, tall } = kindOf(rom, list[at + 2]);
      const x = near(list[at] * 8 - originX, 160);
      const y = near(list[at + 1] * 8 - originY, 112);
      if (x >= 320 + sideways || x + wide * 8 <= -sideways || y >= 224 + upDown || y + tall * 8 <= -upDown) continue;
      // Pieces of 4 by 4 cells, row by row, each with the tiles after the last one's ($00524E).
      let tile = shownTiles[n];
      for (let cy = 0; cy < tall; cy += 4) {
        for (let cx = 0; cx < wide; cx += 4) {
          if ((count + 1) * 4 > out.length) return count;
          const w = Math.min(4, wide - cx);
          const h = Math.min(4, tall - cy);
          out.set([x + cx * 8, y + cy * 8, ((w - 1) << 2) | (h - 1), tile], count++ * 4);
          tile += w * h;
        }
      }
    }
    return count;
  }
}
