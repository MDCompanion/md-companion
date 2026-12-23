// A playthrough's log on disk: one append-only file of the events a companion observed, with
// a small description beside it. Nothing is ever rewritten or deleted, so a decoder bug can be
// fixed later and everything derived from the log (maps, journals, tables) rebuilt from it.
//
// Layout: <data folder>/<playthrough>/events.jsonl   one JSON object per line
//         <data folder>/<playthrough>/campaign.json  the description
//
// The store knows no game. An event is any object with a `type`; an event that carries an `id`
// is logged once per playthrough (the same line of text seen again after loading a saved state
// is not a second sighting). What the events mean, and what is built from them, is for a game
// module to say.

import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { keepFile } from "./keep.ts";
import { LogEvents, safeName } from "./pagelog.ts";

export interface LoggedEvent {
  type: string;
  /** When present, the event is recorded once per playthrough. */
  id?: string;
  [field: string]: unknown;
}

/** `t`: the real time the record was written (ms since 1970); records written before it was added have none. */
export type StoredEvent = LoggedEvent & { schema: number; campaign: string; session: string; source: string; seq: number; t?: number };

export interface CampaignMeta {
  key: string;
  /** What the player sees as the playthrough's name. */
  label: string;
  /** True when the playthrough is identified by a tag carried in saved states. */
  tagged: boolean;
  createdAt: string;
}

/** Every playthrough log found under the data folder, oldest first. */
export function listCampaigns(dataDir: string): CampaignMeta[] {
  if (!existsSync(dataDir)) return [];
  const out: CampaignMeta[] = [];
  for (const d of readdirSync(dataDir, { withFileTypes: true })) {
    const f = join(dataDir, d.name, "campaign.json");
    if (!d.isDirectory() || !existsSync(f)) continue;
    try {
      const meta: unknown = JSON.parse(readFileSync(f, "utf8"));
      if (isMeta(meta)) out.push(meta);
    } catch {
      // unreadable entry: skip, never delete
    }
  }
  return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** A campaign.json with what the store and the list need; anything else counts as damaged. */
function isMeta(v: unknown): v is CampaignMeta {
  const m = v as CampaignMeta | null;
  return typeof m === "object" && m !== null && typeof m.key === "string" && typeof m.createdAt === "string";
}

export class CampaignStore extends LogEvents {
  readonly dir: string;
  readonly file: string;
  readonly meta: CampaignMeta;
  /** True if this log did not exist before this session opened it. */
  readonly isNew: boolean;
  /** The file ends in a line cut short (a write stopped): the next append starts a new line first. */
  private torn = false;

  constructor(dataDir: string, campaign: string, label = campaign, tagged = false) {
    super(campaign);
    const dir = resolve(dataDir, safeName(campaign));
    mkdirSync(dir, { recursive: true });
    this.dir = dir;
    this.file = join(dir, "events.jsonl");
    const metaFile = join(dir, "campaign.json");
    this.isNew = !existsSync(metaFile) && !existsSync(this.file);
    // A file that cannot be read (locked by another program) throws; only a missing or
    // damaged one (half-written by a stop) is written again, so the events stay readable.
    let kept: unknown = null;
    if (existsSync(metaFile)) {
      const text = readFileSync(metaFile, "utf8");
      try {
        kept = JSON.parse(text);
      } catch {
        // damaged
      }
    }
    if (isMeta(kept)) this.meta = kept;
    else {
      this.meta = { key: campaign, label, tagged, createdAt: new Date().toISOString() };
      if (!keepFile(metaFile, JSON.stringify(this.meta, null, 2) + "\n")) throw new Error(`campaign.json not kept in ${dir}`);
    }
    if (existsSync(this.file)) {
      const text = readFileSync(this.file, "utf8");
      this.torn = text.length > 0 && !text.endsWith("\n");
      for (const line of text.split("\n")) {
        if (!line.trim()) continue;
        try {
          this.index(JSON.parse(line) as StoredEvent);
        } catch {
          // a torn last line is ignored, never repaired in place
        }
      }
    }
  }

  /** Records an event. Returns the stored record, or null when its `id` was already logged. */
  append(event: LoggedEvent, session: string, source: string, now = Date.now()): StoredEvent | null {
    const stored = this.stamp(event, session, source, now);
    if (!stored) return null;
    // Written onto a torn line, the record would join it and be skipped as unreadable at the next start.
    appendFileSync(this.file, (this.torn ? "\n" : "") + JSON.stringify(stored) + "\n");
    this.torn = false;
    this.index(stored);
    return stored;
  }

  /** The events of one type, oldest first; the last `limit` of them. */
  ofType(type: string, limit = 1000): StoredEvent[] {
    return this.events.filter((e) => e.type === type).slice(-limit);
  }
}
