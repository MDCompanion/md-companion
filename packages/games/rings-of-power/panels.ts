// Rings of Power's companion panel: the cells the party has stood on, its place, and a status line.
// Pure (no Node, no browser). Never writes the game's memory.
//
// Measured with buttons only:
// - Place: x the word $FF02C0 (Right adds 1), y the word $FF02C2 (Up takes 1); a new game starts at
//   x $6F, y $7D. The words after them ($FF02C4, $FF02C6) hold the place before the last step.
// - Gold the word $FF02DE (1,000 at the start), health the word $FF0304 (20 at the start).
// - Food the word $FFC364, water $FFC366 (2,000 each at the start, at most 30,000; walking takes them).
// - The item byte $FFC340: a new game sets 1; the public code's $C1 adds the Map and the Sextant
//   (bits 7 and 6; which is which was not separated).
// The world map itself was not decoded: the screen routine at $E36C reads 22-cell rows through
// a pointer table at $5F524 (rows at $603E4 + offset, one header byte a cell, its high nibble
// the count of extra bytes), but which row the party's place selects was not found, so the panel
// draws plain cells.

import { u16 as word } from "../shared/bytes.ts";

export const X = 0x02c0;
export const Y = 0x02c2;
export const GOLD = 0x02de;
export const HEALTH = 0x0304;
export const FOOD = 0xc364;
export const WATER = 0xc366;

/** Largest coordinate the record keeps (the world fits well inside it). */
export const MAX_COORD = 1023;

export interface Status {
  gold: number;
  health: number;
  food: number;
  water: number;
}

/** True while a game is in progress: a place off the origin and some health. */
export function inPlay(ram: Uint8Array): boolean {
  const x = word(ram, X);
  const y = word(ram, Y);
  return (x !== 0 || y !== 0) && x <= MAX_COORD && y <= MAX_COORD && word(ram, HEALTH) > 0;
}

export function readStatus(ram: Uint8Array): Status {
  return {
    gold: word(ram, GOLD),
    health: word(ram, HEALTH),
    food: word(ram, FOOD),
    water: word(ram, WATER),
  };
}

export interface ExploredView {
  /** False when no game is in progress. */
  on: boolean;
  /** The cells stood on, as [x, y] pairs flattened: x0, y0, x1, y1, ... */
  cells: number[];
  /** The bounds of the cells stood on (and the party), both corners included. */
  bounds: { x0: number; y0: number; x1: number; y1: number } | null;
  party: { x: number; y: number } | null;
  status: Status | null;
}

export const VIEW_OFF: ExploredView = { on: false, cells: [], bounds: null, party: null, status: null };

/** The stored form: version 1 and the cells as numbers y * 1024 + x in base 36, sorted. */
export interface SavedRecord {
  version: 1;
  cells: string;
}

/** The companion's record of every cell the party has stood on, fed with work-RAM snapshots. */
export class Stood {
  private readonly cells = new Set<number>();
  /** Set when there is something new to save; the host clears it after saving. */
  changed = false;
  /** Rises with every new cell, so the page can redraw only when needed. */
  version = 0;
  private ram: Uint8Array | null = null;

  get size(): number {
    return this.cells.size;
  }

  has(x: number, y: number): boolean {
    return this.cells.has(y * (MAX_COORD + 1) + x);
  }

  /** Returns true when the cell is new. */
  mark(x: number, y: number): boolean {
    if (!(Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x <= MAX_COORD && y <= MAX_COORD)) return false;
    const key = y * (MAX_COORD + 1) + x;
    if (this.cells.has(key)) return false;
    this.cells.add(key);
    this.changed = true;
    this.version++;
    return true;
  }

  observe(ram: Uint8Array): void {
    this.ram = ram;
    if (inPlay(ram)) this.mark(word(ram, X), word(ram, Y));
  }

  save(): SavedRecord {
    return {
      version: 1,
      cells: [...this.cells]
        .sort((a, b) => a - b)
        .map((n) => n.toString(36))
        .join(","),
    };
  }

  /** Takes back a record made by `save`; anything that is not the right shape is left out. */
  load(saved: unknown): void {
    if (!saved || typeof saved !== "object") return;
    const r = saved as Partial<SavedRecord>;
    if (r.version !== 1 || typeof r.cells !== "string" || !r.cells) return;
    for (const part of r.cells.split(",")) {
      const n = parseInt(part, 36);
      if (Number.isInteger(n) && n >= 0) this.mark(n % (MAX_COORD + 1), Math.floor(n / (MAX_COORD + 1)));
    }
    this.changed = false;
  }

  view(): ExploredView {
    const ram = this.ram;
    if (!ram || !inPlay(ram)) return VIEW_OFF;
    const party = { x: word(ram, X), y: word(ram, Y) };
    let x0 = party.x;
    let y0 = party.y;
    let x1 = party.x;
    let y1 = party.y;
    const cells: number[] = [];
    // Keep the same drawing order after a save and reload.
    for (const key of [...this.cells].sort((a, b) => a - b)) {
      const x = key % (MAX_COORD + 1);
      const y = Math.floor(key / (MAX_COORD + 1));
      cells.push(x, y);
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    }
    return { on: true, cells, bounds: { x0, y0, x1, y1 }, party, status: readStatus(ram) };
  }
}
