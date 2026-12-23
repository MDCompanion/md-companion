// The dungeon map panel's record: the current floor, only where the console's picture has been.
// Pure.
//
// Addresses, US/Europe (the public disassembly jon13doe/SEGA_ps2_disasm, ps2.constants.asm,
// names only; the layout and the camera are the ones wideview.ts measured):
//   game mode byte $FFF600 ($0C on a map);
//   map number word $FFC640;
//   layout byte per 32x32 block at $FFA800, row by row, width and height in pixels at $FFF722
//   and $FFF720;
//   camera words $FFF71E (x) and $FFF71C (y);
//   map objects from $FFE400, 64 bytes each: word 0 is the kind, words at +$0A and +$0E are x
//   and y in pixels, word +$2A is facing (0 up, 3 down, 6 left, 9 right). Kind $14 is the
//   party leader, $39 and $3A are chests, $3B and $3C are doors.
// A floor is a map that is not the open field and not a town (those map numbers are listed
// below, from the same file's map ids). A stair is the block the party was on when the map
// number changed from one floor to another; a town or the field in between (an escape, the way
// out) or a jump in time (a saved state, a rewind) forgets that block. During a battle the last
// floor view stays. A chest or a door is marked when its block has been inside the picture.
// On a town or the field only the blocks that have been inside the picture are kept (seenCells),
// for the Map panel's "Unexplored: Hidden".

import { GAME_MODE, LAYOUT, LAYOUT_A, LAYOUT_BYTES, MAP_HEIGHT, MAP_INDEX, MAP_WIDTH, MODE_MAP } from "./wideview.ts";
import { OBJECTS, OBJECTS_END, OBJECT_BYTES } from "./sprites.ts";
import { u16 as word } from "../shared/bytes.ts";
import { decodeRuns, encodeRuns } from "../shared/keptmap.ts";
import { screenRect } from "../shared/artmap.ts";
import type { PictureView } from "../shared/artmap.ts";

/** Frames between two snapshots beyond which the second is a jump in time (a saved state), not play. */
const JUMP_FRAMES = 600;
const KIND_LEADER = 0x14;
const KIND_CHEST = new Set([0x39, 0x3a]);
const KIND_DOOR = new Set([0x3b, 0x3c]);

/** Map numbers that are the field or a town, so the panel stays blank there. */
const NOT_A_DUNGEON = new Set([0x00, 0x04, 0x05, 0x06, 0x07, 0x08, 0x09, 0x0a, 0x0b, 0x0c, 0x12, 0x41, 0x42]);

export function isDungeon(map: number): boolean {
  return map > 0 && map <= 0x64 && !NOT_A_DUNGEON.has(map);
}

export interface FloorView {
  on: boolean;
  map: number;
  width: number;
  height: number;
  /** One character per block, row by row: 0 unseen, 1 floor, 2 wall. */
  cells: string;
  party: { x: number; y: number; facing: number } | null;
  chests: [number, number][];
  stairs: [number, number][];
}

const EMPTY: FloorView = { on: false, map: -1, width: 0, height: 0, cells: "", party: null, chests: [], stairs: [] };

interface Floor {
  width: number;
  height: number;
  seen: Uint8Array;
  byte: Uint8Array;
  floorBytes: Set<number>;
  chests: Set<string>;
  stairs: Set<string>;
}

function fresh(width: number, height: number): Floor {
  const n = width * height;
  return { width, height, seen: new Uint8Array(n), byte: new Uint8Array(n), floorBytes: new Set(), chests: new Set(), stairs: new Set() };
}

/** What a floor book keeps: see `FloorBook.keep`. */
export interface KeptFloors {
  floors: Record<
    number,
    { width: number; height: number; seen: number[]; byte: number[]; floorBytes: number[]; chests: string[]; stairs: string[] }
  >;
}

/** Largest floor side, in blocks, that a kept record is read back at (a layout is at most LAYOUT_BYTES blocks). */
const MAX_SIDE = 256;

export class FloorBook {
  private floors = new Map<number, Floor>();
  /** Rises whenever a floor has more seen (a block, a chest, a stair): the record is kept when it has moved on. */
  edits = 0;
  private last: { map: number; x: number; y: number } | null = null;
  private lastView: FloorView = EMPTY;
  private lastFrame = -1;

  private add(set: Set<string>, spot: string): void {
    if (set.has(spot)) return;
    set.add(spot);
    this.edits++;
  }

  /** A town's or the field's blocks for the Map panel's veil, one per block: "4" seen, "0" not. */
  seenCells(map: number, width: number, height: number): string {
    const f = this.floors.get(map);
    if (!f || f.width !== width || f.height !== height) return "0".repeat(width * height);
    let cells = "";
    for (let i = 0; i < f.seen.length; i++) cells += f.seen[i] ? "4" : "0";
    return cells;
  }

  /** What has been seen, as numbers only. */
  keep(): KeptFloors {
    const floors: KeptFloors["floors"] = {};
    for (const [map, f] of this.floors) {
      floors[map] = {
        width: f.width,
        height: f.height,
        seen: encodeRuns(f.seen),
        byte: encodeRuns(f.byte),
        floorBytes: [...f.floorBytes].sort((a, b) => a - b),
        chests: [...f.chests].sort(),
        stairs: [...f.stairs].sort(),
      };
    }
    return { floors };
  }

  /** Takes back what `keep` gave; anything unreadable is left out. */
  restore(kept: unknown): void {
    if (!kept || typeof kept !== "object") return;
    const all = (kept as Partial<KeptFloors>).floors;
    if (!all || typeof all !== "object") return;
    this.floors = new Map();
    const spotsOf = (list: unknown, width: number, height: number): string[] =>
      Array.isArray(list)
        ? list.filter((s): s is string => {
            const m = typeof s === "string" ? /^(\d+),(\d+)$/.exec(s) : null;
            return !!m && Number(m[1]) < width && Number(m[2]) < height;
          })
        : [];
    for (const [key, f] of Object.entries(all)) {
      const map = Number(key);
      if (!Number.isInteger(map) || map < 0 || !f || typeof f !== "object") continue;
      const { width, height } = f;
      if (
        !Number.isInteger(width) ||
        !Number.isInteger(height) ||
        width < 1 ||
        height < 1 ||
        width > MAX_SIDE ||
        height > MAX_SIDE ||
        width * height > LAYOUT_BYTES
      )
        continue;
      const seen = decodeRuns(f.seen, width * height, 1);
      const byte = decodeRuns(f.byte, width * height);
      if (!seen || !byte) continue;
      const floor = fresh(width, height);
      floor.seen = seen;
      floor.byte = byte;
      if (Array.isArray(f.floorBytes)) for (const b of f.floorBytes) if (Number.isInteger(b) && b >= 0 && b <= 255) floor.floorBytes.add(b);
      for (const s of spotsOf(f.chests, width, height)) floor.chests.add(s);
      for (const s of spotsOf(f.stairs, width, height)) floor.stairs.add(s);
      this.floors.set(map, floor);
    }
    this.edits++;
  }

  /**
   * `frame`, when the caller has it: the snapshot's frame, so that a jump in time marks no stair.
   * `view`: the top screen's picture (wider than the console's with the wide view); every block it shows counts as seen.
   */
  observe(ram: Uint8Array, frame?: number, view: PictureView | null = null): FloorView {
    if (frame !== undefined) {
      if (this.lastFrame >= 0 && (frame < this.lastFrame || frame - this.lastFrame > JUMP_FRAMES)) this.last = null;
      this.lastFrame = frame;
    }
    const map = word(ram, MAP_INDEX);
    if (ram[GAME_MODE] !== MODE_MAP) return this.lastView.on && this.lastView.map === map ? this.lastView : { ...EMPTY, map };
    const width = word(ram, MAP_WIDTH) >> 5;
    const height = word(ram, MAP_HEIGHT) >> 5;
    if (width <= 0 || height <= 0 || width * height > LAYOUT_BYTES) {
      if (!isDungeon(map)) {
        this.last = null;
        return (this.lastView = { ...EMPTY, map });
      }
      return { ...EMPTY, map };
    }
    let floor = this.floors.get(map);
    if (!floor || floor.width !== width || floor.height !== height) {
      floor = fresh(width, height);
      this.floors.set(map, floor);
    }
    const [camX, camY] = LAYOUT.cameras(ram);
    const shown = screenRect(camX, camY, view);
    const x0 = Math.max(0, shown.x >> 5);
    const y0 = Math.max(0, shown.y >> 5);
    const x1 = Math.min(width - 1, (shown.x + shown.width - 1) >> 5);
    const y1 = Math.min(height - 1, (shown.y + shown.height - 1) >> 5);
    if (!isDungeon(map)) {
      // A town or the field: only which blocks were on screen (no layout bytes), for the Map panel's Unexplored veil.
      this.last = null;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (mark(floor, x, y, 0)) this.edits++;
      return (this.lastView = { ...EMPTY, map });
    }
    const leader = findKind(ram, KIND_LEADER);
    if (this.last && this.last.map !== map) {
      const prev = this.floors.get(this.last.map);
      if (prev) this.add(prev.stairs, `${this.last.x},${this.last.y}`);
    }
    if (leader) {
      const bx = leader.x >> 5;
      const by = leader.y >> 5;
      if (bx >= 0 && by >= 0 && bx < width && by < height) {
        const under = ram[LAYOUT_A + by * width + bx];
        if (!floor.floorBytes.has(under)) {
          floor.floorBytes.add(under);
          this.edits++;
        }
        if (mark(floor, bx, by, under)) this.edits++;
        this.last = { map, x: bx, y: by };
      }
    } else this.last = null;
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) if (mark(floor, x, y, ram[LAYOUT_A + y * width + x])) this.edits++;
    }
    for (let a = OBJECTS; a < OBJECTS_END; a += OBJECT_BYTES) {
      const kind = word(ram, a);
      const chest = KIND_CHEST.has(kind);
      const door = KIND_DOOR.has(kind);
      if (!chest && !door) continue;
      const x = word(ram, a + 0x0a);
      const y = word(ram, a + 0x0e);
      if (x < shown.x || y < shown.y || x >= shown.x + shown.width || y >= shown.y + shown.height) continue;
      const bx = x >> 5;
      const by = y >> 5;
      if (bx < 0 || by < 0 || bx >= width || by >= height) continue;
      this.add(chest ? floor.chests : floor.stairs, `${bx},${by}`);
    }
    return (this.lastView = viewOf(map, floor, leader));
  }
}

/** Marks a block seen with its layout byte; true when it was not seen before. */
function mark(floor: Floor, x: number, y: number, value: number): boolean {
  const i = y * floor.width + x;
  const isNew = floor.seen[i] === 0;
  floor.seen[i] = 1;
  floor.byte[i] = value;
  return isNew;
}

function findKind(ram: Uint8Array, kind: number): { x: number; y: number; facing: number } | null {
  for (let a = OBJECTS; a < OBJECTS_END; a += OBJECT_BYTES) {
    if (word(ram, a) !== kind) continue;
    return { x: word(ram, a + 0x0a), y: word(ram, a + 0x0e), facing: word(ram, a + 0x2a) };
  }
  return null;
}

function spots(set: Set<string>): [number, number][] {
  return [...set].map((s) => s.split(",").map(Number) as [number, number]);
}

function viewOf(map: number, floor: Floor, leader: { x: number; y: number; facing: number } | null): FloorView {
  let cells = "";
  for (let i = 0; i < floor.seen.length; i++) {
    if (!floor.seen[i]) cells += "0";
    else cells += floor.floorBytes.has(floor.byte[i]) ? "1" : "2";
  }
  const party = leader ? { x: leader.x >> 5, y: leader.y >> 5, facing: leader.facing } : null;
  return {
    on: true,
    map,
    width: floor.width,
    height: floor.height,
    cells,
    party,
    chests: spots(floor.chests),
    stairs: spots(floor.stairs),
  };
}
