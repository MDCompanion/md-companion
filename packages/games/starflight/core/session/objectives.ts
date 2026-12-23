// Objectives: a quest journal laid over a game that
// has none. Each objective is known (shown) only once the playthrough's own log shows that the game
// gave the player the knowledge behind it, and done once the log shows the step was taken, or when
// the player says so.
//
// The data is story content and is kept unreadable at a glance: every human-readable string is
// base64 of UTF-8, and no game text is stored at all. A text condition names a span of the
// cartridge (address and length); the host reads the phrase from a ROM in the library when it loads
// the data, and a message the game showed matches when it contains that phrase. Places are taken
// from the coordinates written in such a span, so no coordinates are stored either.
//
// Pure logic: no I/O, no clocks. The engine is incremental: feed it events in log order.

import { findCoordinates, hash32, siteCell, VISIT_SITE_CELLS, VISIT_SYSTEM_RADIUS } from "./leads.ts";
import type { CrewSummary, ShipSummary, StorySummary } from "./tracker.ts";
import { headerRevision, romAddress } from "../../addresses.ts";
import { CARGO_ELEMENTS, ITEM_COUNT, itemHeld, PLACE_COUNT, STORY_FLAGS, type PlaceMark, type StoryFlag } from "../ram/map-rev01.ts";
import { findStarTable } from "../rom/stars.ts";

export type ObjectiveGroup = "start" | "main" | "side";

/** A span of the cartridge: [address, length], optionally the index of the coordinate pair meant. */
export type Span = [number, number] | [number, number, number];

export type Cond =
  | { all: Cond[] }
  | { any: Cond[] }
  /** The first event of the playthrough (only for "start" objectives: mechanics, not story). */
  | { start: true }
  /** A message the game showed contains the ROM's text in this span. */
  | { text: Span }
  /** A system within VISIT_SYSTEM_RADIUS of the coordinate pair in this span was entered. */
  | { visit: Span }
  /** The system of star n (its index in the ROM's star table) was entered, or launched into: exactly that star, no radius. */
  | { system: number }
  /** Landed within VISIT_SITE_CELLS of the surface position in this span (in that system, if it names one). */
  | { land: Span }
  /** The lead(s) of the message containing this span were visited (entered, landed, or ticked as visited). */
  | { lead: Span }
  /** A planet of the log ("x,y:pN" key, encoded) was orbited, scanned or landed on. */
  | { planet: string; did: "orbited" | "scanned" | "landed" }
  /** An event of this type happened at least n times (default 1), optionally on one screen, or with money gained. */
  | { event: string; n?: number; screen?: string; gain?: boolean }
  /** The ship has at some point been fitted at least so. */
  | { ship: Partial<{ named: boolean; engine: number; shield: number; armor: number; weapon: number; pods: number }> }
  /** The crew has at some point been at least so. */
  | { crew: Partial<{ count: number; assigned: number; trained: boolean }> }
  /** The balance has at some point been at least this. */
  | { balance: number }
  /** Another objective is done. */
  | { done: string }
  // ---- From the game's own story state: numbers only, no ROM needed ----
  /** Item n (0-16) has been held: a logged state of 1, 2 or 3, or 4 for an item that did not start in the shop. */
  | { item: number }
  /** Place p (0-810), or any place, has carried the mark: "a" (bit 15) or "b" (bit 14). */
  | { place: number | "any"; is: PlaceMark }
  /** One of the game's three single flags has been seen set (not zero). */
  | { flag: StoryFlag }
  /** A landing on place p (the game's place number, from the landed event). */
  | { surface: number }
  /** Cargo element n rose while on a planet's surface. */
  | { cargo: number };

export interface ObjectiveDef {
  /** Neutral: "<group>-<two digits>". */
  id: string;
  group: ObjectiveGroup;
  /** Encoded (base64 of UTF-8). */
  title: string;
  body: string;
  unlock: Cond;
  /** Null: nothing in the log can show it; the player ticks it. */
  complete: Cond | null;
  /** Messages whose leads belong with this objective (spans, as for text). */
  leads?: Span[];
  /** Up to three, encoded, rising in how much they say. */
  hints?: string[];
}

export interface ObjectiveFile {
  format: 1;
  objectives: ObjectiveDef[];
}

export function encodeString(s: string): string {
  let bin = "";
  for (const b of new TextEncoder().encode(s)) bin += String.fromCharCode(b);
  return btoa(bin);
}
export function decodeString(s: string): string {
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

/** Text as the tracker logs it: codes 32-95 kept, everything else a space, runs of space made one. */
export function normText(s: string): string {
  let o = "";
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    o += c >= 32 && c < 0x60 ? s[i] : " ";
  }
  return o.replace(/\s+/g, " ").trim();
}

/** Characters the game replaces with names when it shows a message: a span must not contain them. */
export const PLACEHOLDERS = "*^%+&/";

/**
 * Where a span begins in this ROM. Spans are written with revision 01's addresses; in revision 00
 * the same text sits lower (addresses.ts). -1 when the ROM has no such place.
 */
export function spanStart(rom: Uint8Array, span: Span): number {
  return Number.isInteger(span[0]) && span[0] >= 0 ? romAddress(headerRevision(rom) === "00" ? "00" : "01", span[0]) : span[0];
}

/** The phrase a span of the ROM holds, or null when the span is not plain text. */
export function romPhrase(rom: Uint8Array, span: Span): string | null {
  const at = spanStart(rom, span),
    len = span[1];
  if (!Number.isInteger(at) || !Number.isInteger(len) || at < 0 || len < 1 || at + len > rom.length) return null;
  let s = "";
  for (let i = at; i < at + len; i++) {
    const b = rom[i];
    if (b < 0x20 || b > 0x7e) return null;
    s += String.fromCharCode(b);
  }
  const p = normText(s);
  return p || null;
}

export const spanKey = (s: Span) => `${s[0]}:${s[1]}`;
/** The key under which the phrase map carries a star's coordinates ("x,y"), for the system condition. */
export const starKey = (n: number) => `star:${n}`;
/** Records in the star table of both revisions. */
export const STAR_COUNT = 270;

export type ObjectiveState = "known" | "active" | "done";

/** What the engine needs of a logged event. */
export interface ObjectiveInput {
  type: string;
  seq?: number;
  stardate?: string | null;
  hoursElapsed?: number | null;
  galaxy?: { x: number; y: number } | null;
  screen?: string | null;
  money?: number | null;
  [k: string]: unknown;
}

export interface ObjectiveStatus {
  id: string;
  /** Not "known" until unlocked; "active" while open; "done". */
  state: "unknown" | "active" | "done";
  /** The events that satisfied the unlock condition (log sequence numbers). */
  unlockedBy: number[];
  unlockedAt: { seq: number; stardate: string | null } | null;
  /** Events that satisfied the completion condition (empty for a tick by the player). */
  doneBy: number[];
  doneAt: { seq: number; stardate: string | null } | null;
  doneHow: "game" | "player" | null;
  /** Done by the game, on the evidence of its own story state rather than text or places. */
  doneFromMemory: boolean;
  /** Hints revealed so far, in order (1-based numbers). */
  hintsRevealed: number[];
}

interface Fact {
  seq: number;
}
type Hit = number[] | null;

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/** Messages longer than this are matched on their newest part only. */
const MESSAGE_TAIL = 6000;

export class ObjectiveEngine {
  readonly defs: ObjectiveDef[];
  private phrases: Map<string, string>;
  private places = new Map<string, { system: { x: number; y: number } | null; site: { lat: number; lon: number } | null }>();
  private status = new Map<string, ObjectiveStatus>();
  private unlockHit = new Map<string, number[]>();
  private completeHit = new Map<string, number[]>();
  // Facts from the log so far.
  private first: Fact | null = null;
  private textSeen = new Map<string, number>(); // span key -> seq of the line that completed the match
  private messageKeys = new Map<string, Set<string>>(); // span key -> lead message keys of messages that contained it
  private visitedSystems: { x: number; y: number; seq: number }[] = [];
  private landings: { system: { x: number; y: number }; x: number; y: number; seq: number }[] = [];
  private leadVisits: { lead: string; seq: number }[] = [];
  private planetDid = new Map<string, number>(); // "key|did" -> seq
  private counts = new Map<string, number[]>(); // count key -> seqs
  private replayKeys = new Set<string>();
  private best = { named: 0, engine: 0, shield: 0, armor: 0, weapon: 0, pods: 0, count: 0, assigned: 0, trained: 0, balance: -Infinity };
  private bestSeq = new Map<string, number>();
  private msg: { key: number; lines: string[]; text: string; leadKey: string } | null = null;
  // The game's own story state: the first event that showed each fact.
  private held = new Map<number, number>(); // item -> seq
  private marked = new Map<string, number>(); // "a:p", "b:p", "a:any", "b:any" -> seq
  private flagSet = new Map<StoryFlag, number>();
  private surfaces = new Map<number, number>(); // place landed on -> seq
  private cargoRose = new Map<number, number>(); // element -> seq
  /** While set, the story-state conditions count as not met (to tell whether they did a completion). */
  private noMemory = false;
  private n = 0;
  private dates = new Map<number, string | null>();

  /**
   * @param phrases span key -> phrase, read from a ROM in the library by the host (romPhrase). A span
   *   with no phrase never matches.
   */
  constructor(defs: ObjectiveDef[], phrases: Map<string, string>) {
    this.defs = defs;
    this.phrases = phrases;
    for (const d of defs)
      this.status.set(d.id, {
        id: d.id,
        state: "unknown",
        unlockedBy: [],
        unlockedAt: null,
        doneBy: [],
        doneAt: null,
        doneHow: null,
        doneFromMemory: false,
        hintsRevealed: [],
      });
  }

  private place(span: Span) {
    const k = `${span[0]}:${span[1]}:${span[2] ?? 0}`;
    let p = this.places.get(k);
    if (!p) {
      const phrase = this.phrases.get(spanKey(span));
      const finds = phrase ? findCoordinates([phrase]) : [];
      const f = finds[span[2] ?? 0] ?? null;
      p = !f
        ? { system: null, site: null }
        : f.kind === "galaxy"
          ? { system: { x: f.x, y: f.y }, site: f.site ? { lat: f.site.lat, lon: f.site.lon } : null }
          : { system: null, site: { lat: f.site.lat, lon: f.site.lon } };
      this.places.set(k, p);
    }
    return p;
  }

  private count(key: string, seq: number) {
    const a = this.counts.get(key) ?? [];
    a.push(seq);
    this.counts.set(key, a);
  }
  private raise(k: keyof ObjectiveEngine["best"], v: number, seq: number) {
    if (v > this.best[k]) {
      this.best[k] = v;
      this.bestSeq.set(`${k}:${v}`, seq);
    }
  }
  /** The seq at which the best value first reached at least v. */
  private reached(k: keyof ObjectiveEngine["best"], v: number): number | null {
    if (this.best[k] < v) return null;
    let s = Infinity;
    for (const [key, seq] of this.bestSeq) {
      const [kk, vv] = key.split(":");
      if (kk === k && Number(vv) >= v) s = Math.min(s, seq);
    }
    return Number.isFinite(s) ? s : null;
  }

  /** Feed one event of the log. Returns the ids whose state changed. */
  push(e: ObjectiveInput): string[] {
    this.n++;
    const seq = typeof e.seq === "number" ? e.seq : this.n;
    if (!this.first) this.first = { seq };
    this.dates.set(seq, e.stardate ?? null);
    this.learn(e, seq);
    return this.evaluate(e, seq);
  }

  private learn(e: ObjectiveInput, seq: number): void {
    if (typeof e.money === "number") this.raise("balance", e.money, seq);
    if (e.type === "text_line") {
      const id = String(e.id ?? ""),
        message = Number(e.message ?? 0),
        text = normText(String(e.text ?? ""));
      if (this.msg && this.msg.key === message && message !== 0) {
        this.msg.lines.push(text);
        this.msg.text = (this.msg.text + " " + text).slice(-MESSAGE_TAIL);
      } else
        this.msg = {
          key: message,
          lines: [text],
          text,
          leadKey: id.startsWith("rom:") ? `m${message.toString(16)}` : `t${hash32(String(e.text ?? ""))}`,
        };
      for (const [k, phrase] of this.phrases) {
        if (this.msg.text.includes(phrase)) {
          if (!this.textSeen.has(k)) this.textSeen.set(k, seq);
          const keys = this.messageKeys.get(k) ?? new Set();
          keys.add(this.msg.leadKey);
          this.messageKeys.set(k, keys);
        }
      }
      return;
    }
    if (e.type === "state_discontinuity" || e.type === "crew_changed" || e.type === "ship_changed") {
      const ship = e.ship as ShipSummary | undefined,
        crew = e.crew as CrewSummary | undefined;
      if (ship) {
        this.raise("named", ship.named ? 1 : 0, seq);
        this.raise("engine", ship.engine, seq);
        this.raise("shield", ship.shield, seq);
        this.raise("armor", ship.armor, seq);
        this.raise("weapon", ship.weapon, seq);
        this.raise("pods", ship.pods, seq);
      }
      if (crew) {
        this.raise("count", crew.count, seq);
        this.raise("assigned", crew.assigned, seq);
        if (crew.trained) this.raise("trained", 1, seq);
      }
    }
    this.learnStory(e, seq);
    if (e.type === "lead_marked" && e.state === "visited") this.leadVisits.push({ lead: String(e.lead), seq });
    // An event logged again at the same game hour after a jump in time is the same one replayed:
    // it counts once. Player actions are never game events.
    const planet = (e.planet as { key?: string; system?: { x: number; y: number } } | null | undefined) ?? null;
    const where = e.galaxy ? `${e.galaxy.x},${e.galaxy.y}` : "";
    const replay = `${e.type}|${e.hoursElapsed ?? ""}|${where}|${planet?.key ?? ""}|${e.type === "readout" ? String(e.id) : ""}|${e.type === "balance_changed" ? `${e.delta}:${e.balance}` : ""}`;
    if (this.replayKeys.has(replay)) return;
    this.replayKeys.add(replay);
    const gain = e.type === "balance_changed" && typeof e.delta === "number" && e.delta > 0;
    this.count(e.type, seq);
    if (e.screen) this.count(`${e.type}@${e.screen}`, seq);
    if (gain) {
      this.count("gain", seq);
      if (e.screen) this.count(`gain@${e.screen}`, seq);
    }
    if (e.type === "entered_system" && e.system) {
      const s = e.system as { x: number; y: number };
      this.visitedSystems.push({ x: s.x, y: s.y, seq });
    }
    if (e.type === "launched" && e.galaxy) this.visitedSystems.push({ x: e.galaxy.x, y: e.galaxy.y, seq });
    if (planet?.key) {
      const did = e.type === "orbited" ? "orbited" : e.type === "readout" ? "scanned" : e.type === "landed" ? "landed" : null;
      if (did && !this.planetDid.has(`${planet.key}|${did}`)) this.planetDid.set(`${planet.key}|${did}`, seq);
    }
    if (e.type === "landed" && planet?.system && e.site) {
      const s = e.site as { x: number; y: number };
      this.landings.push({ system: planet.system, x: s.x, y: s.y, seq });
    }
  }

  /**
   * The game's own story state: summaries on discontinuities and events of its own, and the differences
   * the tracker logs between them. Only the first event that showed a fact is kept, so a summary replayed
   * after a jump in time changes nothing. A log without them leaves the conditions open until the
   * next summary.
   */
  private learnStory(e: ObjectiveInput, seq: number): void {
    const first = <K>(m: Map<K, number>, k: K) => {
      if (!m.has(k)) m.set(k, seq);
    };
    const mark = (m: string, p: number) => {
      first(this.marked, `${m}:${p}`);
      first(this.marked, `${m}:any`);
    };
    if ((e.type === "state_discontinuity" || e.type === "story_state") && e.story) {
      const s = e.story as StorySummary;
      if (Array.isArray(s.items))
        s.items.forEach((v, n) => {
          if (itemHeld(n, v)) first(this.held, n);
        });
      for (const m of ["a", "b"] as const) if (Array.isArray(s[m])) for (const p of s[m]) mark(m, p);
      if (s.flags) for (const f of STORY_FLAGS) if (s.flags[f]) first(this.flagSet, f);
    } else if (e.type === "item_changed") {
      const n = Number(e.item);
      if (itemHeld(n, Number(e.to)) || itemHeld(n, Number(e.from))) first(this.held, n);
    } else if (e.type === "place_marked" && (e.mark === "a" || e.mark === "b")) mark(e.mark, Number(e.place));
    else if (e.type === "story_flag" && STORY_FLAGS.includes(e.flag as StoryFlag) && Number(e.value))
      first(this.flagSet, e.flag as StoryFlag);
    else if (e.type === "landed" && typeof e.place === "number") first(this.surfaces, e.place);
    else if (e.type === "cargo_changed" && Number(e.to) > Number(e.from)) first(this.cargoRose, Number(e.element));
  }

  private fromMemory(s: number | undefined): Hit {
    return s === undefined || this.noMemory ? null : [s];
  }

  /** Whether a condition holds now, and on which events (null: not yet). */
  private test(c: Cond): Hit {
    if ("all" in c) {
      const out: number[] = [];
      for (const x of c.all) {
        const h = this.test(x);
        if (!h) return null;
        out.push(...h);
      }
      return out;
    }
    if ("any" in c) {
      let best: Hit = null;
      for (const x of c.any) {
        const h = this.test(x);
        if (h && (!best || Math.max(...h) < Math.max(...best))) best = h;
      }
      return best;
    }
    if ("start" in c) return this.first ? [this.first.seq] : null;
    if ("text" in c) {
      const s = this.textSeen.get(spanKey(c.text));
      return s === undefined ? null : [s];
    }
    if ("visit" in c) {
      const p = this.place(c.visit);
      if (!p.system) return null;
      const v = this.visitedSystems.find((s) => dist(s, p.system!) <= VISIT_SYSTEM_RADIUS);
      return v ? [v.seq] : null;
    }
    if ("system" in c) {
      const xy = this.phrases.get(starKey(c.system))?.split(",").map(Number);
      if (!xy || xy.length !== 2) return null;
      const v = this.visitedSystems.find((s) => s.x === xy[0] && s.y === xy[1]);
      return v ? [v.seq] : null;
    }
    if ("land" in c) {
      const p = this.place(c.land);
      if (!p.site) return null;
      const cell = siteCell({ ...p.site, text: "" });
      const l = this.landings.find((l) => {
        if (p.system && dist(l.system, p.system) > VISIT_SYSTEM_RADIUS) return false;
        let dx = Math.abs(cell.x - l.x);
        if (dx > 64) dx = 128 - dx;
        return dx <= VISIT_SITE_CELLS && Math.abs(cell.y - l.y) <= VISIT_SITE_CELLS;
      });
      return l ? [l.seq] : null;
    }
    if ("lead" in c) {
      const keys = this.messageKeys.get(spanKey(c.lead));
      const marked = keys ? this.leadVisits.find((v) => [...keys].some((k) => v.lead.endsWith("@" + k))) : undefined;
      if (marked) return [marked.seq];
      // Seen in that message: the same rules as the Leads tab (enter the system, or land at the site).
      if (!keys) return null;
      const p = this.place(c.lead);
      return p.site ? this.test({ land: c.lead }) : p.system ? this.test({ visit: c.lead }) : null;
    }
    if ("planet" in c) {
      let key: string;
      try {
        key = decodeString(c.planet);
      } catch {
        return null;
      }
      const s = this.planetDid.get(`${key}|${c.did}`);
      return s === undefined ? null : [s];
    }
    if ("event" in c) {
      const key = c.gain ? (c.screen ? `gain@${c.screen}` : "gain") : c.screen ? `${c.event}@${c.screen}` : c.event;
      const a = this.counts.get(key) ?? [],
        n = c.n ?? 1;
      return a.length >= n ? [a[n - 1]] : null;
    }
    if ("ship" in c || "crew" in c) {
      const want = ("ship" in c ? c.ship : c.crew) as Record<string, number | boolean>;
      const out: number[] = [];
      for (const [k, v] of Object.entries(want)) {
        const s = this.reached(k as keyof ObjectiveEngine["best"], typeof v === "boolean" ? (v ? 1 : 0) : v);
        if (s === null) return null;
        out.push(s);
      }
      return out;
    }
    if ("balance" in c) {
      const s = this.reached("balance", c.balance);
      return s === null ? null : [s];
    }
    if ("done" in c) {
      const st = this.status.get(c.done);
      return st && st.state === "done" && st.doneAt ? [st.doneAt.seq] : null;
    }
    if ("item" in c) return this.fromMemory(this.held.get(c.item));
    if ("place" in c) return this.fromMemory(this.marked.get(`${c.is}:${c.place}`));
    if ("flag" in c) return this.fromMemory(this.flagSet.get(c.flag));
    if ("surface" in c) return this.fromMemory(this.surfaces.get(c.surface));
    if ("cargo" in c) return this.fromMemory(this.cargoRose.get(c.cargo));
    return null;
  }

  private evaluate(e: ObjectiveInput, seq: number): string[] {
    const changed = new Set<string>();
    const stamp = (s: number) => ({ seq: s, stardate: this.dates.get(s) ?? null });
    if (e.type === "objective_marked" && e.done === false) this.unticked.set(String(e.objective), seq);
    if (e.type === "objective_marked" || e.type === "objective_hint") {
      const st = this.status.get(String(e.objective));
      if (st && st.state !== "unknown") {
        if (e.type === "objective_hint") {
          const n = Number(e.hint);
          if (Number.isInteger(n) && !st.hintsRevealed.includes(n)) {
            st.hintsRevealed.push(n);
            st.hintsRevealed.sort((a, b) => a - b);
            changed.add(st.id);
          }
        } else if (e.done === true && st.state !== "done") {
          st.state = "done";
          st.doneHow = "player";
          st.doneBy = [];
          st.doneAt = stamp(seq);
          st.doneFromMemory = false;
          changed.add(st.id);
        } else if (e.done === false && st.state === "done") {
          st.state = "active";
          st.doneHow = null;
          st.doneBy = [];
          st.doneAt = null;
          st.doneFromMemory = false;
          changed.add(st.id);
        }
      }
    }
    // Objectives can depend on each other ("done"), so go round until nothing more changes.
    for (let pass = 0; pass < 8; pass++) {
      let moved = false;
      for (const d of this.defs) {
        const st = this.status.get(d.id)!;
        if (!this.unlockHit.has(d.id)) {
          const h = this.test(d.unlock);
          if (h) this.unlockHit.set(d.id, h);
        }
        if (d.complete && !this.completeHit.has(d.id)) {
          const h = this.test(d.complete);
          if (h) this.completeHit.set(d.id, h);
        }
        const u = this.unlockHit.get(d.id);
        if (st.state === "unknown" && u) {
          st.state = "active";
          st.unlockedBy = [...new Set(u)].sort((a, b) => a - b);
          st.unlockedAt = stamp(Math.max(...u));
          changed.add(d.id);
          moved = true;
        }
        const c = this.completeHit.get(d.id);
        // Done by the game: once known, and only if the player has not unticked it since. Evidence
        // from before it was known counts (the step was really taken), stamped when it became known.
        if (st.state === "active" && c && !st.doneAt && !this.untickedAfter(d.id, c)) {
          st.state = "done";
          st.doneHow = "game";
          st.doneBy = [...new Set(c)].sort((a, b) => a - b);
          st.doneFromMemory = this.byMemory(d.complete!, c);
          st.doneAt = stamp(Math.max(Math.max(...c), st.unlockedAt!.seq));
          changed.add(d.id);
          moved = true;
        }
      }
      if (!moved) break;
    }
    return [...changed];
  }

  /** True when the completion rests on the story state: without those conditions it would not hold yet. */
  private byMemory(c: Cond, hit: number[]): boolean {
    this.noMemory = true;
    const without = this.test(c);
    this.noMemory = false;
    return !without || Math.max(...without) > Math.max(...hit);
  }

  private unticked = new Map<string, number>();
  /** The player unticked it after the evidence came: the evidence does not tick it again. */
  private untickedAfter(id: string, hit: number[]): boolean {
    const u = this.unticked.get(id);
    return u !== undefined && u >= Math.max(...hit);
  }

  get(id: string): ObjectiveStatus | undefined {
    return this.status.get(id);
  }
  all(): ObjectiveStatus[] {
    return this.defs.map((d) => this.status.get(d.id)!);
  }
}

/** Every objective's state from a whole log. */
export function deriveObjectives(defs: ObjectiveDef[], phrases: Map<string, string>, events: Iterable<ObjectiveInput>): ObjectiveStatus[] {
  const eng = new ObjectiveEngine(defs, phrases);
  for (const e of events) eng.push(e);
  return eng.all();
}

/**
 * The phrases of every span the data names, read from a ROM. Spans that are not text are left out.
 * Also the coordinates ("x,y", under starKey) of every star a system condition names, from the
 * ROM's star table: the data stores only the star's index.
 */
export function phrasesFromRom(defs: ObjectiveDef[], rom: Uint8Array): Map<string, string> {
  const out = new Map<string, string>();
  for (const s of spansOf(defs)) {
    const p = romPhrase(rom, s);
    if (p) out.set(spanKey(s), p);
  }
  const stars = starsOf(defs);
  if (stars.length) {
    const t = findStarTable(rom);
    for (const n of stars) {
      const st = t?.stars[n];
      if (st) out.set(starKey(n), `${st.x},${st.y}`);
    }
  }
  return out;
}

/** The star indexes the data's system conditions name. */
export function starsOf(defs: ObjectiveDef[]): number[] {
  const out = new Set<number>();
  const walk = (c: Cond | null) => {
    if (!c) return;
    if ("all" in c) c.all.forEach(walk);
    else if ("any" in c) c.any.forEach(walk);
    else if ("system" in c) out.add(c.system);
  };
  for (const d of defs) {
    walk(d.unlock);
    walk(d.complete);
  }
  return [...out];
}

export function spansOf(defs: ObjectiveDef[]): Span[] {
  const out: Span[] = [];
  const walk = (c: Cond | null) => {
    if (!c) return;
    if ("all" in c) c.all.forEach(walk);
    else if ("any" in c) c.any.forEach(walk);
    else if ("text" in c) out.push(c.text);
    else if ("visit" in c) out.push(c.visit);
    else if ("land" in c) out.push(c.land);
    else if ("lead" in c) out.push(c.lead);
  };
  for (const d of defs) {
    walk(d.unlock);
    walk(d.complete);
    for (const l of d.leads ?? []) out.push(l);
  }
  return out;
}

const ID_RE = /^(start|main|side)-\d{2}$/;
const EVENT_TYPES = new Set([
  "launched",
  "docked",
  "jumped",
  "entered_system",
  "system_seen",
  "landed",
  "lifted_off",
  "orbited",
  "left_orbit",
  "readout",
  "planet_map",
  "encounter_start",
  "encounter_end",
  "balance_changed",
  "crew_changed",
  "ship_changed",
  "text_line",
  "state_discontinuity",
  "story_state",
  "item_changed",
  "place_marked",
  "story_flag",
  "cargo_changed",
]);
const whole = (v: unknown, below: number) => Number.isInteger(v) && (v as number) >= 0 && (v as number) < below;
const SHIP_KEYS = new Set(["named", "engine", "shield", "armor", "weapon", "pods"]);
const CREW_KEYS = new Set(["count", "assigned", "trained"]);

/** True when every way of satisfying c includes something the game showed (a text condition). */
export function needsText(c: Cond): boolean {
  if ("all" in c) return c.all.some(needsText);
  if ("any" in c) return c.any.length > 0 && c.any.every(needsText);
  return "text" in c;
}

/**
 * Problems with an objective file, as sentences that name ids and structure only (never content).
 * With a ROM, every span is checked to hold plain text without the game's name placeholders, and
 * every place condition to name coordinates the recogniser finds.
 */
export function validateObjectives(file: unknown, rom?: Uint8Array): string[] {
  const p: string[] = [];
  const f = file as ObjectiveFile;
  if (!f || f.format !== 1 || !Array.isArray(f.objectives)) return ["not an objective file (format 1 with a list of objectives)"];
  const ids = new Set<string>();
  for (const d of f.objectives) {
    if (!ID_RE.test(d.id ?? "")) p.push(`id "${d.id}" is not of the form group-NN`);
    else if (d.id.split("-")[0] !== d.group) p.push(`${d.id}: group "${d.group}" does not match its id`);
    if (ids.has(d.id)) p.push(`${d.id}: id used twice`);
    ids.add(d.id);
  }
  const deps = new Map<string, string[]>();
  for (const d of f.objectives) {
    const id = d.id;
    const strings: [string, unknown][] = [
      ["title", d.title],
      ["body", d.body],
      ...(d.hints ?? []).map((h, i) => [`hint ${i + 1}`, h] as [string, unknown]),
    ];
    for (const [name, s] of strings) {
      if (typeof s !== "string") {
        p.push(`${id}: ${name} missing`);
        continue;
      }
      try {
        if (!decodeString(s).trim() && name !== "body") p.push(`${id}: ${name} is empty`);
      } catch {
        p.push(`${id}: ${name} is not base64 of UTF-8`);
      }
    }
    if ((d.hints ?? []).length > 3) p.push(`${id}: more than three hints`);
    const refs: string[] = [];
    const span = (s: unknown, what: string, place: "pair" | "site" | "either" | null) => {
      if (!Array.isArray(s) || (s.length !== 2 && s.length !== 3) || !s.every((v) => Number.isInteger(v) && v >= 0)) {
        p.push(`${id}: ${what} span is not [address, length(, index)]`);
        return;
      }
      if (!rom) return;
      const sp = s as Span,
        phrase = romPhrase(rom, sp);
      const hex = "$" + sp[0].toString(16).toUpperCase().padStart(6, "0");
      if (!phrase) {
        p.push(`${id}: ${what} span at ${hex} does not hold plain text in this ROM`);
        return;
      }
      if (phrase.length < 10) p.push(`${id}: ${what} span at ${hex} is shorter than 10 characters`);
      for (let i = spanStart(rom, sp), end = i + sp[1]; i < end; i++)
        if (PLACEHOLDERS.includes(String.fromCharCode(rom[i]))) {
          p.push(`${id}: ${what} span at ${hex} contains a name placeholder`);
          break;
        }
      if (place) {
        const f = findCoordinates([phrase])[sp[2] ?? 0];
        const ok = f && (place === "either" ? true : place === "pair" ? f.kind === "galaxy" : f.kind === "surface" || !!f.site);
        if (!ok)
          p.push(
            `${id}: ${what} span at ${hex} has no ${place === "pair" ? "coordinate pair" : place === "site" ? "surface position" : "coordinates"} at index ${sp[2] ?? 0}`,
          );
      }
    };
    const walk = (c: Cond, where: string): void => {
      if (!c || typeof c !== "object") {
        p.push(`${id}: ${where} has an empty condition`);
        return;
      }
      const keys = Object.keys(c);
      if ("all" in c || "any" in c) {
        const list = "all" in c ? c.all : c.any;
        if (!Array.isArray(list) || !list.length) {
          p.push(`${id}: ${where} has an empty all/any`);
          return;
        }
        list.forEach((x) => {
          walk(x, where);
        });
      } else if ("start" in c) {
        if (d.group !== "start") p.push(`${id}: only "start" objectives may unlock at the start`);
      } else if ("text" in c) span(c.text, `${where} text`, null);
      else if ("visit" in c) span(c.visit, `${where} visit`, "pair");
      else if ("system" in c) {
        if (!whole(c.system, STAR_COUNT)) p.push(`${id}: ${where} system is not a whole number from 0 to ${STAR_COUNT - 1}`);
        else if (rom && !findStarTable(rom)?.stars[c.system]) p.push(`${id}: ${where} system names a star this ROM's table does not have`);
      } else if ("land" in c) span(c.land, `${where} land`, "site");
      else if ("lead" in c) span(c.lead, `${where} lead`, "either");
      else if ("planet" in c) {
        try {
          decodeString(c.planet);
        } catch {
          p.push(`${id}: ${where} planet key is not encoded`);
        }
        if (!["orbited", "scanned", "landed"].includes(c.did)) p.push(`${id}: ${where} planet "did" is unknown`);
      } else if ("event" in c) {
        if (!EVENT_TYPES.has(c.event)) p.push(`${id}: ${where} event type "${c.event}" is not one the log has`);
        if (c.n !== undefined && (!Number.isInteger(c.n) || c.n < 1))
          p.push(`${id}: ${where} event count is not a whole number of at least 1`);
      } else if ("ship" in c) {
        for (const k of Object.keys(c.ship)) if (!SHIP_KEYS.has(k)) p.push(`${id}: ${where} ship field "${k}" unknown`);
      } else if ("crew" in c) {
        for (const k of Object.keys(c.crew)) if (!CREW_KEYS.has(k)) p.push(`${id}: ${where} crew field "${k}" unknown`);
      } else if ("balance" in c) {
        if (typeof c.balance !== "number") p.push(`${id}: ${where} balance is not a number`);
      } else if ("done" in c) {
        if (!ids.has(c.done)) p.push(`${id}: ${where} refers to "${c.done}", which does not exist`);
        else refs.push(c.done);
      }
      // The game's own story state: numbers in range, neutral names only.
      else if ("item" in c) {
        if (!whole(c.item, ITEM_COUNT)) p.push(`${id}: ${where} item is not a whole number from 0 to ${ITEM_COUNT - 1}`);
      } else if ("place" in c) {
        if (c.place !== "any" && !whole(c.place, PLACE_COUNT))
          p.push(`${id}: ${where} place is not "any" or a whole number from 0 to ${PLACE_COUNT - 1}`);
        if (c.is !== "a" && c.is !== "b") p.push(`${id}: ${where} place mark is not "a" or "b"`);
      } else if ("flag" in c) {
        if (!STORY_FLAGS.includes(c.flag)) p.push(`${id}: ${where} flag is not one of ${STORY_FLAGS.join(", ")}`);
      } else if ("surface" in c) {
        if (!whole(c.surface, PLACE_COUNT)) p.push(`${id}: ${where} surface is not a whole number from 0 to ${PLACE_COUNT - 1}`);
      } else if ("cargo" in c) {
        if (!whole(c.cargo, CARGO_ELEMENTS)) p.push(`${id}: ${where} cargo is not a whole number from 0 to ${CARGO_ELEMENTS - 1}`);
      } else p.push(`${id}: ${where} has an unknown condition (${keys.join(", ")})`);
    };
    if (!d.unlock) p.push(`${id}: no unlock condition`);
    else {
      walk(d.unlock, "unlock");
      // The spoiler rule: past the getting-started set, nothing is known until the game has shown it.
      if (d.group !== "start" && !needsText(d.unlock)) p.push(`${id}: can unlock without any text the game showed`);
    }
    if (d.complete) walk(d.complete, "complete");
    for (const l of d.leads ?? []) span(l, "lead link", "either");
    deps.set(id, refs);
  }
  // No cycles through "done", and so every objective can be reached.
  const mark = new Map<string, 1 | 2>();
  const visit = (id: string, path: string[]): void => {
    if (mark.get(id) === 2) return;
    if (mark.get(id) === 1) {
      p.push(`cycle: ${[...path, id].join(" -> ")}`);
      return;
    }
    mark.set(id, 1);
    for (const r of deps.get(id) ?? []) visit(r, [...path, id]);
    mark.set(id, 2);
  };
  for (const id of deps.keys()) visit(id, []);
  return p;
}

// ---- What the player does: events of their own in the playthrough log ----

export type ObjectiveActionBody =
  /** The player ticked (done true) or unticked an objective. */
  | { type: "objective_marked"; objective: string; done: boolean }
  /** The player revealed hint n (1-based) of an objective. */
  | { type: "objective_hint"; objective: string; hint: number };

export interface ObjectiveView {
  id: string;
  group: ObjectiveGroup;
  state: "active" | "done";
  title: string;
  body: string;
  /** Log sequence numbers of the journal lines (or other events) that made it known. */
  learnedFrom: number[];
  knownSince: string | null;
  doneHow: "game" | "player" | null;
  doneSince: string | null;
  /** Events that showed it done (empty when ticked by the player). */
  doneBy: number[];
  /** Done by the game on the evidence of its own record, not of text or places. */
  fromMemory: boolean;
  /** True when nothing in the log can show it done: the player ticks it. */
  tickOnly: boolean;
  hintCount: number;
  /** Only the hints the player has asked for. The others are never sent. */
  hints: { n: number; text: string }[];
  /** Ids of the playthrough's leads that came from the messages this objective names. */
  leads: string[];
}

/**
 * The known objectives as the page shows them, decoded. Objectives not yet known are left out
 * entirely, and so are hints not yet revealed: the page cannot show what it never receives.
 */
export function viewObjectives(
  defs: ObjectiveDef[],
  phrases: Map<string, string>,
  statuses: ObjectiveStatus[],
  leads: { id: string; message: string; text: string }[] = [],
): ObjectiveView[] {
  const byId = new Map(statuses.map((s) => [s.id, s]));
  const out: ObjectiveView[] = [];
  for (const d of defs) {
    const st = byId.get(d.id);
    if (!st || st.state === "unknown") continue;
    const want = (d.leads ?? []).map((s) => phrases.get(spanKey(s))).filter((p): p is string => !!p);
    // A lead of a message the objective names, whose coordinates are in the named words (a message
    // can mention other places too).
    const leadIds = leads
      .filter((l) => {
        const m = normText(l.message),
          t = normText(l.text);
        return want.some((p) => m.includes(p) && p.includes(t));
      })
      .map((l) => l.id);
    const hints = d.hints ?? [];
    out.push({
      id: d.id,
      group: d.group,
      state: st.state,
      title: decodeString(d.title),
      body: decodeString(d.body),
      learnedFrom: st.unlockedBy,
      knownSince: st.unlockedAt?.stardate ?? null,
      doneHow: st.doneHow,
      doneSince: st.doneAt?.stardate ?? null,
      doneBy: st.doneBy,
      fromMemory: st.doneHow === "game" && st.doneFromMemory,
      tickOnly: !d.complete,
      hintCount: hints.length,
      hints: st.hintsRevealed.filter((n) => n >= 1 && n <= hints.length).map((n) => ({ n, text: decodeString(hints[n - 1]) })),
      leads: leadIds,
    });
  }
  return out;
}
