// What of each map the console has shown: the "explored" record behind the wide view's fog of
// war. Pure, so the same file runs in the page and in Node (tools, tests).
//
// A cell is 8 x 8 pixels of the foreground layer's world (the layer the game draws on plane A).
// Per map number there is one mark per cell, for the whole map: columns x 4 by rows x 4 cells
// (a chunk is 4 x 4 cells), so a map of 128 x 128 chunks has 512 x 512 cells. A cell is explored
// once any of its pixels was inside the console's own 320 x 224 picture while the picture showed
// the map (each game's wide view decides when that is).
//
// Stored form (`encode`): "1" and then, per map, ";map:width:height:runs". The runs go through
// the map's cells row after row and say, in turn, how many are not explored and how many are,
// starting with "not explored"; numbers are in base 36, joined by ",". It holds cell numbers
// only, never anything of a map's contents. A map seen at two sizes also has its other size's
// marks (`shelved`), stored first under the same number, so a reader that keeps the last one
// still gets the current size.
//
// A record can also hold facts the player has found out (`learn`), each one number that the game
// gives its own meaning (Phantasy Star IV: which element has been tried on which kind of enemy).
// They travel with the cells, so they follow saved states, rewinds and the game's own saves the
// same way. Stored as one more part, "f:" and the numbers in base 36 joined by ","; a record with
// no facts has no such part.

/** One map's marks: 1 byte per cell (0 = not explored, 1 = explored), row after row. */
export class MapCells {
  readonly width: number;
  readonly height: number;
  readonly cells: Uint8Array;
  count = 0;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.cells = new Uint8Array(width * height);
  }
}

/** A rectangle of cells, both corners included. */
export interface CellRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Largest map side, in cells, that a record accepts (Phantasy Star IV's open field has 512). */
export const MAX_SIDE = 1024;

/** One map's cells (0 or 1) as base-36 runs, unexplored first; a trailing run of unexplored cells is left out. */
export function cellRuns(cells: Uint8Array): string {
  const runs: string[] = [];
  let want = 0;
  let run = 0;
  for (let k = 0; k < cells.length; k++) {
    if (cells[k] === want) run++;
    else {
      runs.push(run.toString(36));
      want ^= 1;
      run = 1;
    }
  }
  if (want === 1) runs.push(run.toString(36));
  return runs.join(",");
}

/**
 * The cells a picture `width` x `height` pixels big shows with its top-left corner at world pixel
 * (cameraX, cameraY), clipped to a map `columns` x `rows` cells big; null when none of it is on
 * the map.
 */
export function viewCells(cameraX: number, cameraY: number, columns: number, rows: number, width = 320, height = 224): CellRect | null {
  const x0 = Math.max(0, Math.floor(cameraX / 8));
  const y0 = Math.max(0, Math.floor(cameraY / 8));
  const x1 = Math.min(columns - 1, Math.floor((cameraX + width - 1) / 8));
  const y1 = Math.min(rows - 1, Math.floor((cameraY + height - 1) / 8));
  return x0 > x1 || y0 > y1 ? null : { x0, y0, x1, y1 };
}

export class Explored {
  private readonly maps = new Map<number, MapCells>();
  /** Per map, the marks at the last other size it was seen at: put back when that size comes again, so one wrong size loses nothing. */
  private readonly shelved = new Map<number, MapCells>();
  private readonly facts = new Set<number>();
  /** Rises whenever a cell is newly marked (and on `clear`): a cheap "has it changed". */
  version = 0;

  /** One map's marks, or undefined when nothing of it is explored. Read only. */
  grid(map: number): MapCells | undefined {
    return this.maps.get(map);
  }

  /** The map numbers with anything explored, in order. */
  mapNumbers(): number[] {
    return Array.from(this.maps.keys())
      .filter((m) => this.maps.get(m)!.count > 0)
      .sort((a, b) => a - b);
  }

  /**
   * Marks a rectangle of cells on map `map`, which is `width` x `height` cells big. Cells beyond
   * the map are left out. Should the map's size differ from the one recorded before, the marks
   * where both sizes overlap are kept, and the old size's marks are shelved until it comes back.
   * Returns how many cells were new.
   */
  mark(map: number, width: number, height: number, r: CellRect): number {
    if (!(width > 0 && height > 0 && width <= MAX_SIDE && height <= MAX_SIDE)) return 0;
    let g = this.maps.get(map);
    if (!g || g.width !== width || g.height !== height) {
      const back = this.shelved.get(map);
      const fresh = back && back.width === width && back.height === height ? back : new MapCells(width, height);
      if (g) {
        for (let y = 0; y < Math.min(height, g.height); y++)
          for (let x = 0; x < Math.min(width, g.width); x++)
            if (g.cells[y * g.width + x] && !fresh.cells[y * width + x]) {
              fresh.cells[y * width + x] = 1;
              fresh.count++;
            }
        this.shelved.set(map, g);
      }
      this.maps.set(map, (g = fresh));
    }
    let added = 0;
    const cells = g.cells;
    const x0 = Math.max(0, r.x0);
    const x1 = Math.min(width - 1, r.x1);
    for (let y = Math.max(0, r.y0); y <= Math.min(height - 1, r.y1); y++) {
      const row = y * width;
      for (let x = x0; x <= x1; x++) {
        if (cells[row + x]) continue;
        cells[row + x] = 1;
        added++;
      }
    }
    if (added) {
      g.count += added;
      this.version++;
    }
    return added;
  }

  has(map: number, x: number, y: number): boolean {
    const g = this.maps.get(map);
    return !!g && x >= 0 && y >= 0 && x < g.width && y < g.height && g.cells[y * g.width + x] === 1;
  }

  /** Cells explored on one map, or on all of them. */
  count(map?: number): number {
    if (map !== undefined) return this.maps.get(map)?.count ?? 0;
    let n = 0;
    for (const g of this.maps.values()) n += g.count;
    return n;
  }

  /** Records a fact found out (a whole number, 0 or more). Returns true when it was new. */
  learn(fact: number): boolean {
    if (!Number.isInteger(fact) || fact < 0 || this.facts.has(fact)) return false;
    this.facts.add(fact);
    this.version++;
    return true;
  }

  knows(fact: number): boolean {
    return this.facts.has(fact);
  }

  get factCount(): number {
    return this.facts.size;
  }

  factList(): number[] {
    return Array.from(this.facts).sort((a, b) => a - b);
  }

  clear(): void {
    this.maps.clear();
    this.shelved.clear();
    this.facts.clear();
    this.version++;
  }

  copy(): Explored {
    const out = new Explored();
    const dup = (g: MapCells) => {
      const c = new MapCells(g.width, g.height);
      c.cells.set(g.cells);
      c.count = g.count;
      return c;
    };
    for (const [map, g] of this.maps) out.maps.set(map, dup(g));
    for (const [map, g] of this.shelved) out.shelved.set(map, dup(g));
    for (const f of this.facts) out.facts.add(f);
    out.version = this.version;
    return out;
  }

  /** The same cells explored on the same maps, at each size (maps with nothing explored count as absent). */
  equals(other: Explored): boolean {
    return this.encode() === other.encode();
  }

  /** Numbers only (see the top of the file). Equal records give equal text. */
  encode(): string {
    const parts = ["1"];
    const numbers = [...new Set([...this.maps.keys(), ...this.shelved.keys()])].sort((a, b) => a - b);
    for (const map of numbers)
      for (const g of [this.shelved.get(map), this.maps.get(map)]) {
        if (!g || g.count === 0) continue;
        parts.push(`${map}:${g.width}:${g.height}:${cellRuns(g.cells)}`);
      }
    if (this.facts.size)
      parts.push(
        `f:${this.factList()
          .map((f) => f.toString(36))
          .join(",")}`,
      );
    return parts.join(";");
  }

  /** The reverse of `encode`. Anything malformed is left out, never thrown: an unreadable record is an empty one. */
  static decode(text: string | null | undefined): Explored {
    const out = new Explored();
    if (typeof text !== "string") return out;
    const parts = text.split(";");
    if (parts[0] !== "1") return out;
    for (const part of parts.slice(1)) {
      if (part.startsWith("f:")) {
        for (const f of part.slice(2).split(",")) if (/^[0-9a-z]+$/.test(f)) out.facts.add(parseInt(f, 36));
        continue;
      }
      const [ms, ws, hs, rs] = part.split(":");
      const map = Number(ms);
      const width = Number(ws);
      const height = Number(hs);
      if (
        !Number.isInteger(map) ||
        map < 0 ||
        !Number.isInteger(width) ||
        !Number.isInteger(height) ||
        !(width > 0 && height > 0 && width <= MAX_SIDE && height <= MAX_SIDE) ||
        rs === undefined
      )
        continue;
      const g = new MapCells(width, height);
      let k = 0;
      let want = 0;
      let bad = false;
      for (const run of rs.split(",")) {
        const n = parseInt(run, 36);
        if (!/^[0-9a-z]+$/.test(run) || !(n >= 0) || k + n > g.cells.length) {
          bad = true;
          break;
        }
        if (want === 1) {
          g.cells.fill(1, k, k + n);
          g.count += n;
        }
        k += n;
        want ^= 1;
      }
      if (bad) continue;
      // A number given twice: the first is the other size's marks, the last the current size's.
      const earlier = out.maps.get(map);
      if (earlier) out.shelved.set(map, earlier);
      out.maps.set(map, g);
    }
    return out;
  }
}
