// Kept map records, shared by the games whose map panel remembers what the player has seen:
// the run-length form for a layer of small numbers, and the writer that keeps a record when it
// has changed (at once for the first change, then at most every few seconds, and when the game
// page closes). Pure: where the record goes (a file, the page's storage) is the caller's.

/** A change is written no more often than this (and the first change at once). */
export const KEEP_EVERY_MS = 3000;

/** A layer of small numbers as pairs "value, how many" (flat: [v, n, v, n, ...]). */
export function encodeRuns(a: Uint8Array): number[] {
  const out: number[] = [];
  let i = 0;
  while (i < a.length) {
    let j = i + 1;
    while (j < a.length && a[j] === a[i]) j++;
    out.push(a[i], j - i);
    i = j;
  }
  return out;
}

/** The reverse of `encodeRuns` into a layer of `length` numbers, none above `max`; null when it is not exactly that. */
export function decodeRuns(runs: unknown, length: number, max = 255): Uint8Array | null {
  if (!Array.isArray(runs) || runs.length % 2 !== 0) return null;
  const out = new Uint8Array(length);
  let k = 0;
  for (let i = 0; i < runs.length; i += 2) {
    const v = runs[i];
    const n = runs[i + 1];
    if (!Number.isInteger(v) || !Number.isInteger(n) || v < 0 || v > max || n < 1 || k + n > length) return null;
    out.fill(v, k, k + n);
    k += n;
  }
  return k === length ? out : null;
}

/** Where a record is taken from and given back to: what the last session kept, and a way to keep it. */
export interface KeptRecord {
  kept: unknown;
  /** Never throws. */
  keep(value: unknown): void;
  now?: () => number;
}

/** Writes a record when `edits` (a counter that rises with every change to it) has moved on. */
export class Keeper {
  private keptAt: number;
  private writtenAt = -Infinity;
  private readonly record: Pick<KeptRecord, "keep" | "now">;
  private readonly edits: () => number;
  private readonly build: () => unknown;

  constructor(record: Pick<KeptRecord, "keep" | "now">, edits: () => number, build: () => unknown) {
    this.record = record;
    this.edits = edits;
    this.build = build;
    this.keptAt = edits();
  }

  /** After every observation: writes when something changed and the last write was not just now. */
  tick(): void {
    if (this.edits() === this.keptAt) return;
    const now = (this.record.now ?? Date.now)();
    if (now - this.writtenAt >= KEEP_EVERY_MS) this.write(now);
  }

  /** The game page is closing: writes what is not yet kept. */
  flush(): void {
    if (this.edits() !== this.keptAt) this.write((this.record.now ?? Date.now)());
  }

  private write(now: number): void {
    this.writtenAt = now;
    this.keptAt = this.edits();
    this.record.keep(this.build());
  }
}
