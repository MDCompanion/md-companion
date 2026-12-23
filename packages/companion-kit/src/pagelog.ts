// A playthrough's log kept in the page's own storage (IndexedDB: the app's storage on Android),
// for a companion that runs in the page with no server (pagepanels.ts, `observe`). Pure: the
// storage is handed in (PanelStore), so it is tested in Node with a Map.
//
// It is the page's form of store.ts, which keeps the same log in files on the PC: the same events,
// numbered the same way, an event with an `id` logged once per playthrough, nothing rewritten that
// was not written by this page itself. A companion's own code takes either (PlaythroughLog).
//
// Keys, under the game's own part of the store:
//   log/<playthrough>/meta             the description (store.ts's campaign.json), plus writtenAt
//   log/<playthrough>/events/<nnnnnn>  the events, CHUNK to a key, as JSON lines; only the last
//                                      key of a log is ever written again (as it fills)
//   log/<playthrough>/<name>           files a companion keeps beside its log (map copies)
//
// Everything is read once when the page opens (load), so a companion works from memory with no
// waiting, and writes go out a moment later (flush; a timer, and when the page closes).

import type { PanelStore } from "./pagepanels.ts";
import type { CampaignMeta, LoggedEvent, StoredEvent } from "./store.ts";

/** The log's record format, for the page's log and store.ts's files alike. */
export const LOG_SCHEMA = 1;
/** Events per stored key. */
export const CHUNK = 256;
/** How long after a change the page writes it out. */
export const FLUSH_MS = 1000;

/** What a companion needs of a playthrough's log, on disk (store.ts's CampaignStore) or in the page (PageLog). */
export interface PlaythroughLog {
  readonly campaign: string;
  readonly events: readonly StoredEvent[];
  /** Records an event. Returns the stored record, or null when its `id` was already logged. */
  append(event: LoggedEvent, session: string, source: string, now?: number): StoredEvent | null;
}

type Meta = CampaignMeta & { writtenAt?: number };

const enc = (v: string) => new TextEncoder().encode(v);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);
/** A playthrough's folder-safe name, in the page's keys and store.ts's folders alike. */
export const safeName = (campaign: string): string => campaign.replace(/[^A-Za-z0-9_-]/g, "_") || "_";
export const chunkKey = (dir: string, n: number) => `${dir}/events/${String(n).padStart(6, "0")}`;

/** What the page's log and store.ts's files share: the events in memory, numbered, an `id` logged once. */
export class LogEvents {
  readonly campaign: string;
  readonly events: StoredEvent[] = [];
  readonly ids = new Set<string>();
  private seq = 0;

  constructor(campaign: string) {
    this.campaign = campaign;
  }

  protected index(e: StoredEvent): void {
    this.events.push(e);
    this.seq = Math.max(this.seq, e.seq ?? 0);
    if (typeof e.id === "string") this.ids.add(e.id);
  }

  /** The record to keep for `event`, not yet indexed; null when its `id` was already logged. */
  protected stamp(event: LoggedEvent, session: string, source: string, now: number): StoredEvent | null {
    if (typeof event.id === "string" && this.ids.has(event.id)) return null;
    return { schema: LOG_SCHEMA, campaign: this.campaign, session, source, seq: this.seq + 1, t: now, ...event };
  }
}

export class PageLog extends LogEvents implements PlaythroughLog {
  readonly dir: string;
  meta: Meta;
  /** Chunks changed since the last flush. */
  readonly dirty = new Set<number>();
  metaDirty = false;
  /** Called after each event recorded (the shelf writes it out soon). */
  onChange: (() => void) | null = null;
  /** The clock that stamps each record's `t` (the shelf's). */
  clock: () => number = () => Date.now();

  constructor(campaign: string, meta: Meta, events: StoredEvent[] = []) {
    super(campaign);
    this.dir = `log/${safeName(campaign)}`;
    this.meta = meta;
    for (const e of events) this.index(e);
  }

  append(event: LoggedEvent, session: string, source: string, now = this.clock()): StoredEvent | null {
    const stored = this.stamp(event, session, source, now);
    if (!stored) return null;
    this.index(stored);
    this.dirty.add(Math.floor((this.events.length - 1) / CHUNK));
    this.metaDirty = true;
    this.onChange?.();
    return stored;
  }

  /** The keys and bytes to write for what changed, and forgets that it changed. */
  takeWrites(now: number): { key: string; bytes: Uint8Array }[] {
    const out: { key: string; bytes: Uint8Array }[] = [];
    for (const n of [...this.dirty].sort((a, b) => a - b)) {
      const part = this.events.slice(n * CHUNK, (n + 1) * CHUNK);
      out.push({ key: chunkKey(this.dir, n), bytes: enc(part.map((e) => JSON.stringify(e)).join("\n") + "\n") });
    }
    this.dirty.clear();
    if (this.metaDirty) {
      this.meta = { ...this.meta, writtenAt: now };
      out.push({ key: `${this.dir}/meta`, bytes: enc(JSON.stringify(this.meta)) });
      this.metaDirty = false;
    }
    return out;
  }
}

export interface ShelfOptions {
  now?: () => number;
  /** Runs `fn` after `ms` (a timer in the page; replaceable in tests). Null: only flush() writes. */
  later?: ((fn: () => void, ms: number) => void) | null;
}

/** Every playthrough log of one game's companion in the page's storage, read once and written behind. */
export class PageShelf {
  private readonly store: PanelStore;
  private readonly logs = new Map<string, PageLog>();
  private readonly files = new Set<string>();
  private readonly pendingFiles = new Map<string, Uint8Array>();
  /** Writes the store refused, by key: tried again at the next flush. */
  private readonly retry = new Map<string, Uint8Array>();
  private readonly now: () => number;
  private readonly later: ((fn: () => void, ms: number) => void) | null;
  private due = false;
  private writing: Promise<void> = Promise.resolve();
  /** Keys that could not be read (left as they are, never repaired). */
  readonly unreadable: string[] = [];

  private constructor(store: PanelStore, options: ShelfOptions) {
    this.store = store;
    this.now = options.now ?? (() => Date.now());
    this.later = options.later === undefined ? (fn, ms) => void setTimeout(fn, ms) : options.later;
  }

  static async load(store: PanelStore, options: ShelfOptions = {}): Promise<PageShelf> {
    const shelf = new PageShelf(store, options);
    const keys = await store.keys("log/");
    const byDir = new Map<string, { meta: string | null; chunks: string[] }>();
    for (const key of keys) {
      const m = /^(log\/[^/]+)\/(.+)$/.exec(key);
      if (!m) continue;
      const entry = byDir.get(m[1]) ?? { meta: null, chunks: [] };
      byDir.set(m[1], entry);
      if (m[2] === "meta") entry.meta = key;
      else if (/^events\/\d{6}$/.test(m[2])) entry.chunks.push(key);
      else shelf.files.add(key);
    }
    for (const [dir, entry] of byDir) {
      if (!entry.meta) continue;
      let meta: Meta;
      try {
        meta = JSON.parse(dec((await store.get(entry.meta))!)) as Meta;
      } catch {
        shelf.unreadable.push(entry.meta);
        continue;
      }
      const events: StoredEvent[] = [];
      for (const key of entry.chunks.sort()) {
        const bytes = await store.get(key);
        if (!bytes) continue;
        for (const line of dec(bytes).split("\n")) {
          if (!line.trim()) continue;
          try {
            events.push(JSON.parse(line) as StoredEvent);
          } catch {
            shelf.unreadable.push(key);
          }
        }
      }
      const log = new PageLog(meta.key, meta, events);
      log.onChange = () => shelf.soon();
      log.clock = shelf.now;
      if (log.dir === dir) shelf.logs.set(meta.key, log);
    }
    return shelf;
  }

  /** Every playthrough kept, oldest first (as store.ts's listCampaigns). */
  list(): CampaignMeta[] {
    return [...this.logs.values()].map((l) => l.meta).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  /** The playthrough written to last, if any. */
  latest(): string | null {
    let best: PageLog | null = null;
    for (const l of this.logs.values()) if (!best || (l.meta.writtenAt ?? 0) > (best.meta.writtenAt ?? 0)) best = l;
    return best ? best.campaign : null;
  }

  /** A playthrough's log, made (empty) when there is none yet. */
  open(campaign: string, label = campaign, tagged = true): PageLog {
    let log = this.logs.get(campaign);
    if (!log) {
      log = new PageLog(campaign, { key: campaign, label, tagged, createdAt: new Date(this.now()).toISOString() });
      log.metaDirty = true;
      log.onChange = () => this.soon();
      log.clock = this.now;
      this.logs.set(campaign, log);
      this.soon();
    }
    return log;
  }

  /** True when a file of that name is kept beside the playthrough's log (or is about to be). */
  hasFile(log: PageLog, name: string): boolean {
    const key = `${log.dir}/${name}`;
    return this.files.has(key) || this.pendingFiles.has(key);
  }

  /** Keeps a file beside the log (written once: a name already kept is left as it is). Returns its key. */
  keepFile(log: PageLog, name: string, bytes: Uint8Array): string {
    const key = `${log.dir}/${name}`;
    if (!this.files.has(key) && !this.pendingFiles.has(key)) {
      this.pendingFiles.set(key, bytes.slice());
      this.soon();
    }
    return key;
  }

  /** Marks that something changed: written out FLUSH_MS later. */
  soon(): void {
    if (this.due || !this.later) return;
    this.due = true;
    this.later(() => void this.flush(), FLUSH_MS);
  }

  /** Writes out everything changed so far. A write the store refuses is tried again at the next flush. */
  flush(): Promise<void> {
    this.due = false;
    const writes = new Map(this.retry); // a newer write of the same key below replaces the retry
    this.retry.clear();
    for (const [key, bytes] of this.pendingFiles) {
      writes.set(key, bytes);
      this.files.add(key);
    }
    this.pendingFiles.clear();
    const now = this.now();
    for (const log of this.logs.values()) for (const w of log.takeWrites(now)) writes.set(w.key, w.bytes);
    // One flush at a time, in order, so a later chunk never lands before an earlier one. A refused
    // write never fails the chain, or every later flush would be skipped.
    this.writing = this.writing.then(async () => {
      for (const [key, bytes] of writes) {
        try {
          await this.store.set(key, bytes);
          this.retry.delete(key); // a later flush wrote it: an older failed copy must not land over it
        } catch {
          if (!this.retry.has(key)) this.retry.set(key, bytes);
          this.soon();
        }
      }
    });
    return this.writing;
  }
}
