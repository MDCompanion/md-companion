// Rewind: a history of the machine, kept as compact as it can be, so that holding a key can run
// time backwards. Plain logic, nothing here touches the page; tested in Node
// (test/rewind.test.ts).
//
// How it is stored. A machine snapshot (Genesis.snapshot()) is a tree of plain values and typed
// arrays, about 150 KB. Keeping thousands of such trees would cost hundreds of megabytes and
// keep the garbage collector busy, so each one is first laid out flat in one byte array (every
// typed array copied in, every number as eight bytes) by a "layout" worked out once from the
// tree's shape. Between two snapshots a few frames apart most of those bytes are the same, so
// the history keeps only the newest snapshot whole (the head) and, for every older one, the
// difference that turns its successor back into it: the two flat arrays XORed together, with
// the runs of unchanged 32-bit words left out (run-length coding). Stepping back one snapshot
// is XORing one difference into the head; the newest differences are dropped as they are used,
// because whatever is rewound over is discarded when play carries on. The oldest are dropped
// when the history is longer than asked for.

/**
 * A snapshot is taken every this many frames of game time. One typically keeps 0.5 to 1.5 KB.
 * At twice real time, the slowest rewind, that is one snapshot per display frame: smooth.
 */
export const REWIND_EVERY = 2;

/** The most bytes of differences kept, whatever the length asked for (see RewindHistory). */
export const REWIND_MAX_BYTES = 200 * 1024 * 1024;

/** NTSC frames per second (53,693,175 Hz / 3420 / 262). */
export const FRAMES_PER_SECOND = 53693175 / 3420 / 262;

/** The Rewind row: how much history is kept, in minutes of game time. Off keeps none and costs nothing. */
export const REWIND_CHOICES = [
  { value: "0", label: "Off" },
  { value: "0.25", label: "15 seconds" },
  { value: "0.5", label: "30 seconds" },
  { value: "1", label: "1 minute" },
  { value: "2", label: "2 minutes" },
  { value: "5", label: "5 minutes" },
];
/** On at 30 seconds: it does not change the game and costs little. */
export const REWIND_DEFAULT = "0.5";

/** A remembered choice that is not offered (15 minutes) becomes the longest one that is. */
export function rewindStored(value: string | null): string | null {
  return value === "15" ? "5" : value;
}

/** Snapshots needed to hold this many minutes of history. */
export function rewindCapacity(minutes: number): number {
  return Math.ceil((minutes * 60 * FRAMES_PER_SECOND) / REWIND_EVERY);
}

/**
 * How fast time runs backwards, in times the console's speed, after the key has been held this
 * long: twice real time at first, so a few seconds can be found again precisely, doubling every
 * three seconds up to 16 times, so that the far end of 5 minutes is reached in well under one.
 */
export function rewindSpeed(heldMs: number): number {
  return Math.min(16, 2 * 2 ** (Math.max(0, heldMs) / 3000));
}

/** How far back the picture is, for the corner: "-0:42", "-4:05". */
export function rewindLabel(frames: number): string {
  const seconds = Math.max(0, Math.round(frames / FRAMES_PER_SECOND));
  return `-${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

type TypedArray =
  | Uint8Array
  | Uint16Array
  | Uint32Array
  | Int8Array
  | Int16Array
  | Int32Array
  | Float32Array
  | Float64Array
  | Uint8ClampedArray;
type TypedCtor = { new (buffer: ArrayBuffer, offset: number, length: number): TypedArray; BYTES_PER_ELEMENT: number };

/** One node of a layout: where each part of the tree goes in the flat array. */
type Node =
  | { t: "o"; keys: string[]; items: Node[] }
  | { t: "a"; items: Node[] }
  | { t: "ta"; ctor: TypedCtor; n: number; at: number; bytes: number }
  | { t: "n"; at: number }
  | { t: "b"; at: number }
  | { t: "c"; v: unknown };

/** How one shape of snapshot is laid out flat: the tree of nodes and the length in bytes. */
export interface Layout {
  root: Node;
  size: number;
}

const isTyped = (v: unknown): v is TypedArray => ArrayBuffer.isView(v) && !(v instanceof DataView);

/** Works out where everything in a snapshot of this shape goes. Typed arrays are put at multiples of 8 so they can be read in place. */
export function layoutOf(value: unknown): Layout {
  let size = 0;
  const place = (bytes: number) => {
    const at = size;
    size += (bytes + 7) & ~7;
    return at;
  };
  const walk = (v: unknown): Node => {
    if (isTyped(v))
      return { t: "ta", ctor: v.constructor as unknown as TypedCtor, n: v.length, at: place(v.byteLength), bytes: v.byteLength };
    if (typeof v === "number") return { t: "n", at: place(8) };
    if (typeof v === "boolean") return { t: "b", at: place(8) };
    if (Array.isArray(v)) return { t: "a", items: v.map(walk) };
    if (v !== null && typeof v === "object") {
      const keys = Object.keys(v);
      return { t: "o", keys, items: keys.map((k) => walk((v as Record<string, unknown>)[k])) };
    }
    return { t: "c", v }; // null, undefined, a string: kept in the layout itself
  };
  const root = walk(value);
  return { root, size: (size + 7) & ~7 };
}

/**
 * Writes a snapshot into `out` by `layout`. Returns false, having written part of it, if the
 * snapshot does not have the layout's shape (then a new layout is needed).
 */
export function flatten(value: unknown, layout: Layout, out: Uint8Array): boolean {
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  const put = (node: Node, v: unknown): boolean => {
    switch (node.t) {
      case "ta": {
        if (!isTyped(v) || (v.constructor as unknown) !== node.ctor || v.length !== node.n) return false;
        out.set(new Uint8Array(v.buffer, v.byteOffset, v.byteLength), node.at);
        return true;
      }
      case "n":
        if (typeof v !== "number") return false;
        view.setFloat64(node.at, v, true);
        return true;
      case "b":
        if (typeof v !== "boolean") return false;
        view.setFloat64(node.at, v ? 1 : 0, true);
        return true;
      case "a": {
        if (!Array.isArray(v) || v.length !== node.items.length) return false;
        for (let i = 0; i < node.items.length; i++) if (!put(node.items[i], v[i])) return false;
        return true;
      }
      case "o": {
        if (v === null || typeof v !== "object" || Array.isArray(v) || isTyped(v)) return false;
        const keys = Object.keys(v);
        if (keys.length !== node.keys.length) return false;
        for (let i = 0; i < keys.length; i++) {
          if (keys[i] !== node.keys[i]) return false;
          if (!put(node.items[i], (v as Record<string, unknown>)[keys[i]])) return false;
        }
        return true;
      }
      case "c":
        return v === node.v;
    }
  };
  return put(layout.root, value);
}

/**
 * The snapshot held in a flat array, as a tree again. Its typed arrays are views into `flat`,
 * not copies: use it (Genesis.restore copies everything it is given) before `flat` changes.
 */
export function unflatten(layout: Layout, flat: Uint8Array): unknown {
  const view = new DataView(flat.buffer, flat.byteOffset, flat.byteLength);
  const get = (node: Node): unknown => {
    switch (node.t) {
      case "ta":
        return new node.ctor(flat.buffer as ArrayBuffer, flat.byteOffset + node.at, node.n);
      case "n":
        return view.getFloat64(node.at, true);
      case "b":
        return view.getFloat64(node.at, true) !== 0;
      case "a":
        return node.items.map(get);
      case "o": {
        const o: Record<string, unknown> = {};
        for (let i = 0; i < node.keys.length; i++) o[node.keys[i]] = get(node.items[i]);
        return o;
      }
      case "c":
        return node.v;
    }
  };
  return get(layout.root);
}

/**
 * The XOR of two flat arrays of the same length, with unchanged words left out: a list of
 * (words to skip, words that follow, those words XORed). `scratch` must be at least as long as
 * the arrays in 32-bit words plus two; the result is a copy of the part used.
 */
export function xorDelta(a: Uint32Array, b: Uint32Array, scratch: Uint32Array): Uint32Array {
  const n = a.length;
  let w = 0;
  let i = 0;
  while (i < n) {
    const from = i;
    while (i < n && a[i] === b[i]) i++;
    if (i === n) break;
    const skip = i - from;
    const header = w;
    w += 2;
    const start = i;
    // A run ends at two unchanged words in a row: one unchanged word costs less inside the run
    // (4 bytes) than a new run header would (8).
    while (i < n && (a[i] !== b[i] || (i + 1 < n && a[i + 1] !== b[i + 1]))) {
      scratch[w++] = a[i] ^ b[i];
      i++;
    }
    scratch[header] = skip;
    scratch[header + 1] = i - start;
  }
  return scratch.slice(0, w);
}

/** XORs a difference made by xorDelta into `target`, which turns either of its two arrays into the other. */
export function applyDelta(target: Uint32Array, delta: Uint32Array): void {
  let at = 0;
  let r = 0;
  while (r < delta.length) {
    at += delta[r];
    const run = delta[r + 1];
    r += 2;
    for (let k = 0; k < run; k++) target[at + k] ^= delta[r + k];
    at += run;
    r += run;
  }
}

/** One step back: how the newer snapshot is turned into this one, and what went with it. */
interface Entry {
  /** The XOR difference to the next newer snapshot, or the whole flat array when the shapes differ. */
  delta: Uint32Array;
  /** True when `delta` is a whole flat array (in `layout`) rather than a difference. */
  whole: boolean;
  layout: Layout;
  frame: number;
  tag: string;
}

export interface RewindStats {
  snapshots: number;
  /** Bytes held: the head, the scratch arrays and every difference. */
  bytes: number;
  /** The oldest and newest frame held (null when empty). */
  oldestFrame: number | null;
  newestFrame: number | null;
}

/**
 * A history of machine snapshots, newest whole and the rest as differences. `capacity` is the
 * most snapshots kept; older ones are dropped. `maxBytes` is a ceiling on the differences held:
 * in ordinary play they are 0.5 to 1.5 KB each (5 minutes in about 4.5 to 13.5 MB), but a scene that
 * rewrote most of video memory every frame would make them a hundred times bigger, and then
 * the history is shortened rather than the page running out of memory. `tag` is carried with
 * each snapshot so that what goes with it (the playthrough the companion logs it under) comes
 * back with it.
 */
export class RewindHistory {
  capacity: number;
  maxBytes: number;
  private layout: Layout | null = null;
  /** The newest snapshot, whole, and a second array of the same size to build the next one in. */
  private head: Uint8Array | null = null;
  private spare: Uint8Array | null = null;
  private scratch: Uint32Array | null = null;
  private headFrame = 0;
  private headTag = "";
  /** Older snapshots, oldest first; `start` entries at the front are already dropped. */
  private entries: Entry[] = [];
  private start = 0;
  private deltaBytes = 0;

  constructor(capacity: number, maxBytes = REWIND_MAX_BYTES) {
    this.capacity = capacity;
    this.maxBytes = maxBytes;
  }

  /** How many snapshots are held. */
  get size(): number {
    return this.head ? this.entries.length - this.start + 1 : 0;
  }

  /** The frame of the newest snapshot (the one `restore` gives), or null when there is none. */
  get frame(): number | null {
    return this.head ? this.headFrame : null;
  }

  /** The tag that went with the newest snapshot. */
  get tag(): string {
    return this.headTag;
  }

  clear(): void {
    this.layout = null;
    this.head = this.spare = null;
    this.scratch = null;
    this.entries = [];
    this.start = 0;
    this.deltaBytes = 0;
  }

  /** Keeps a snapshot taken at `frame`, as the newest. */
  push(snapshot: unknown, frame: number, tag: string): void {
    if (this.capacity <= 0) return;
    let layout = this.layout;
    const fresh = !layout || !this.spare || !flatten(snapshot, layout, this.spare);
    if (fresh) {
      // A first snapshot, or one of another shape (sound switched on, say): a new layout.
      layout = layoutOf(snapshot);
      const next = new Uint8Array(layout.size);
      if (!flatten(snapshot, layout, next)) throw new Error("snapshot cannot be laid out");
      if (this.head && this.layout) {
        // The older one cannot be a difference against a different shape: it is kept whole.
        this.keep({
          delta: new Uint32Array(this.head.buffer.slice(0)),
          whole: true,
          layout: this.layout,
          frame: this.headFrame,
          tag: this.headTag,
        });
      }
      this.layout = layout;
      this.head = next;
      this.spare = new Uint8Array(layout.size);
      this.scratch = new Uint32Array(layout.size / 4 + 2);
    } else {
      const now = new Uint32Array(this.spare!.buffer);
      const old = new Uint32Array(this.head!.buffer);
      this.keep({ delta: xorDelta(now, old, this.scratch!), whole: false, layout: layout!, frame: this.headFrame, tag: this.headTag });
      const swap = this.head!;
      this.head = this.spare;
      this.spare = swap;
    }
    this.headFrame = frame;
    this.headTag = tag;
    this.trim();
  }

  private keep(entry: Entry): void {
    this.entries.push(entry);
    this.deltaBytes += entry.delta.byteLength;
  }

  /** Drops the oldest snapshots beyond `capacity`, or beyond `maxBytes` of differences. */
  trim(): void {
    while (this.size > Math.max(0, this.capacity) || (this.deltaBytes > this.maxBytes && this.entries.length - this.start > 0)) {
      if (this.entries.length - this.start === 0) {
        this.clear();
        return;
      }
      const dropped = this.entries[this.start];
      this.entries[this.start] = undefined as unknown as Entry;
      this.deltaBytes -= dropped.delta.byteLength;
      this.start++;
    }
    // Every so often the dropped places at the front are given back.
    if (this.start > 1024 && this.start * 2 > this.entries.length) {
      this.entries = this.entries.slice(this.start);
      this.start = 0;
    }
  }

  /** The newest snapshot, as a tree (typed arrays are views: use it before the next push or step). */
  restore(): unknown {
    if (!this.head || !this.layout) return null;
    return unflatten(this.layout, this.head);
  }

  /** Goes back one snapshot, forgetting the newest. False when there is nothing older. */
  stepBack(): boolean {
    if (!this.head || this.entries.length - this.start === 0) return false;
    const entry = this.entries.pop()!;
    this.deltaBytes -= entry.delta.byteLength;
    if (entry.whole) {
      this.layout = entry.layout;
      this.head = new Uint8Array(entry.delta.buffer);
      this.spare = new Uint8Array(entry.layout.size);
      this.scratch = new Uint32Array(entry.layout.size / 4 + 2);
    } else applyDelta(new Uint32Array(this.head.buffer), entry.delta);
    this.headFrame = entry.frame;
    this.headTag = entry.tag;
    return true;
  }

  stats(): RewindStats {
    const whole = this.head ? this.head.byteLength * 2 + (this.scratch ? this.scratch.byteLength : 0) : 0;
    return {
      snapshots: this.size,
      bytes: whole + this.deltaBytes,
      oldestFrame: this.head ? (this.entries.length - this.start ? this.entries[this.start].frame : this.headFrame) : null,
      newestFrame: this.head ? this.headFrame : null,
    };
  }
}
