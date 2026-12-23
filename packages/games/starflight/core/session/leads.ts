// Leads: places the game's messages point the player to.
//
// A lead is derived, never stored as such. The playthrough's event log already holds every line
// of text the game displayed; the leads are found again in those lines each time the log is read,
// and what the player does to them (ticks, dismissals, notes, leads added by hand) is appended to
// the same log as small events of its own. The log stays the single source of truth, and a lead
// can never be doubled by loading an older state: the text lines it comes from are only logged
// once, and a lead's identity is its coordinates plus the message it came from.
//
// Pure logic: no I/O, no clocks.

import type { EventContext, GameEvent } from "./tracker.ts";
import type { RouteAction } from "./planner.ts";
import type { ObjectiveActionBody } from "./objectives.ts";

/** Galaxy map bounds. Every star in the game's own table lies inside them (rom/stars.ts). */
export const GALAXY_MAX_X = 250;
export const GALAXY_MAX_Y = 220;

/** A place on a planet's surface, as messages write it: latitude N/S and longitude E/W. */
export interface SurfaceSite {
  /** Degrees, north positive. */
  lat: number;
  /** Degrees, east positive. */
  lon: number;
  /** As written, with line breaks made spaces (for example "12N X 34E"). */
  text: string;
}

export type CoordinateFind =
  | {
      kind: "galaxy";
      x: number;
      y: number;
      /** As written, for example "123,45". */
      text: string;
      /** Index of the line the pair starts on. */
      line: number;
      /** The sentence it stands in, line breaks made spaces. */
      sentence: string;
      /** A planet number mentioned with it ("planet 3 of ...", "3rd planet"), if any. */
      planet: number | null;
      /** A surface position mentioned with it, if any. */
      site: SurfaceSite | null;
      /** True when a word that announces a place stood right before it ("coordinates", "system", "at"). */
      cue: boolean;
    }
  | { kind: "surface"; site: SurfaceSite; text: string; line: number; sentence: string };

/** Words that announce a place. A pair right after one of them is taken without further doubt. */
const CUE_BEFORE = new Set([
  "COORDINATES",
  "COORDINATE",
  "COORDS",
  "COORD",
  "SYSTEM",
  "STAR",
  "SECTOR",
  "LOCATION",
  "POSITION",
  "AT",
  "NEAR",
  "TO",
  "OF",
  "IN",
]);
/** Of those, the ones strong enough to allow a pair broken across two lines right after its comma. */
const STRONG_CUE = new Set(["COORDINATES", "COORDINATE", "COORDS", "COORD", "SYSTEM", "STAR", "SECTOR", "LOCATION", "POSITION", "AT"]);
/** A number followed (within three words) by one of these is an amount, not a place. */
const UNIT_AFTER = new Set([
  "MU",
  "MUS",
  "MONETARY",
  "CREDIT",
  "CREDITS",
  "DOLLARS",
  "UNITS",
  "UNIT",
  "TONS",
  "TON",
  "TONNES",
  "KG",
  "KILOGRAMS",
  "GRAMS",
  "METERS",
  "METRES",
  "KILOMETERS",
  "KILOMETRES",
  "KM",
  "CUBIC",
  "M3",
  "LITERS",
  "LITRES",
  "PERCENT",
  "PCT",
  "YEARS",
  "YEAR",
  "DAYS",
  "DAY",
  "HOURS",
  "HOUR",
  "MINUTES",
  "SECONDS",
  "PIECES",
  "ITEMS",
  "PEOPLE",
  "CREW",
]);
/** A number preceded (within three words) by one of these is a price or a sum. */
const PRICE_BEFORE = new Set([
  "PRICE",
  "PRICES",
  "PRICED",
  "COST",
  "COSTS",
  "PAY",
  "PAYS",
  "PAID",
  "FEE",
  "FEES",
  "SUM",
  "BALANCE",
  "TOTAL",
  "WORTH",
  "VALUE",
  "VALUED",
  "BUY",
  "BUYS",
  "SELL",
  "SELLS",
  "SOLD",
  "OFFER",
  "OFFERS",
  "BID",
  "CHARGE",
  "CHARGES",
  "REWARD",
  "BOUNTY",
  "FINE",
  "DEBT",
  "OWE",
  "OWES",
]);
const ORDINAL_WORDS: Record<string, number> = {
  FIRST: 1,
  SECOND: 2,
  THIRD: 3,
  FOURTH: 4,
  FIFTH: 5,
  SIXTH: 6,
  SEVENTH: 7,
  EIGHTH: 8,
  NINTH: 9,
  TENTH: 10,
};

/** A whole number as coordinates are written: 1 to 3 digits, no leading zero (so "5,000" is not 5 and 0). */
function plainNumber(s: string): number | null {
  if (!/^\d{1,3}$/.test(s) || (s.length > 1 && s[0] === "0")) return null;
  return Number(s);
}

/** The words of `text` before `at` (nearest last) or after `at` (nearest first), letters only, upper case. */
function wordsBefore(text: string, at: number, n: number): string[] {
  return text
    .slice(Math.max(0, at - 80), at)
    .split(/\s+/)
    .filter(Boolean)
    .slice(-n)
    .map((w) => w.toUpperCase().replace(/[^A-Z0-9]/g, ""));
}
function wordsAfter(text: string, at: number, n: number): string[] {
  return text
    .slice(at, at + 80)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, n)
    .map((w) => w.toUpperCase().replace(/[^A-Z0-9]/g, ""));
}

/** Sentence spans of the text: a sentence ends at . ! or ? followed by white space or the end. */
function sentenceSpans(text: string): [number, number][] {
  const out: [number, number][] = [];
  let start = 0;
  const re = /[.!?]+(?=\s|$)/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    out.push([start, m.index + m[0].length]);
    start = m.index + m[0].length;
  }
  if (start < text.length) out.push([start, text.length]);
  return out;
}
const tidy = (s: string) => s.replace(/\s+/g, " ").trim();

/**
 * Finds the coordinates in one message, given as the lines the game displayed, in order.
 *
 * Galaxy pairs are written "x,y": two whole numbers joined by a comma with no space, as every
 * message seen so far writes them. Rules, in order:
 *  - each number is 1 to 3 digits without a leading zero; x is at most 250 and y at most 220;
 *  - the pair must stand alone: not part of a longer run ("1,234,567", "1,2,3"), not a decimal,
 *    not after "$", "#", "-" or "+";
 *  - not an amount: no currency or unit word in the three words after it ("12,500 MU") and no
 *    price word in the three words before it ("a fee of 12,150"), unless a place word stands
 *    right before it ("system 12,150");
 *  - a pair broken across two lines right after its comma is taken only after a strong place word
 *    ("coordinates", "system", "at" ...), because a comma at the end of a line is usually a list.
 * Dates (written with dashes), times (colons) and single numbers never match.
 *
 * Surface positions are written "<lat>N|S X <lon>E|W" (the "X" may also be "BY", "AND" or a
 * comma, or absent), latitude at most 90 and longitude at most 180. A surface position, and a
 * planet number ("planet 3 of", "3rd planet", "third planet"), belong to the nearest galaxy pair
 * in the same sentence. A surface position with no galaxy pair in its sentence is a find of its own.
 */
export function findCoordinates(lines: string[]): CoordinateFind[] {
  const text = lines.join("\n");
  const lineStarts: number[] = [];
  {
    let o = 0;
    for (const l of lines) {
      lineStarts.push(o);
      o += l.length + 1;
    }
  }
  const lineOf = (at: number) => {
    let i = 0;
    while (i + 1 < lineStarts.length && lineStarts[i + 1] <= at) i++;
    return i;
  };
  const spans = sentenceSpans(text);
  const sentenceAt = (at: number) => spans.findIndex(([a, b]) => at >= a && at < b);

  type Pair = { x: number; y: number; start: number; end: number; text: string; cue: boolean };
  const pairs: Pair[] = [];
  const pairRe = /(\d+),(\n?)(\d+)/g;
  for (let m = pairRe.exec(text); m; m = pairRe.exec(text)) {
    const start = m.index,
      end = start + m[0].length;
    const before = text[start - 1] ?? " ",
      after = text[end] ?? " ",
      after2 = text[end + 1] ?? " ";
    if (/[\d,$#+-]/.test(before) || (before === "." && /\d/.test(text[start - 2] ?? " "))) continue; // part of a longer number
    if (/\d/.test(after) || (/[,.]/.test(after) && /\d/.test(after2))) {
      pairRe.lastIndex = end;
      continue;
    } // a run of numbers or a decimal
    if (/[A-Za-z]/.test(before) || /[A-Za-z]/.test(after)) continue; // glued to a word
    const x = plainNumber(m[1]),
      y = plainNumber(m[3]);
    if (x === null || y === null || x > GALAXY_MAX_X || y > GALAXY_MAX_Y) continue;
    const prev = wordsBefore(text, start, 3),
      next = wordsAfter(text, end, 3);
    const cue = prev.length > 0 && CUE_BEFORE.has(prev[prev.length - 1]);
    if (next.some((w) => UNIT_AFTER.has(w))) continue;
    if (!cue && prev.some((w) => PRICE_BEFORE.has(w))) continue;
    if (m[2] && !(prev.length > 0 && STRONG_CUE.has(prev[prev.length - 1]))) continue;
    pairs.push({ x, y, start, end, text: m[1] + "," + m[3], cue });
  }

  type Site = SurfaceSite & { start: number; end: number };
  const sites: Site[] = [];
  const siteRe = /(\d{1,2})\s?([NS])\s*(?:(?:X|BY|AND|,)\s*)?(\d{1,3})\s?([EW])/g;
  for (let m = siteRe.exec(text); m; m = siteRe.exec(text)) {
    const start = m.index,
      end = start + m[0].length;
    if (/[A-Za-z0-9]/.test(text[start - 1] ?? " ") || /[A-Za-z0-9]/.test(text[end] ?? " ")) continue;
    const lat = Number(m[1]),
      lon = Number(m[3]);
    if (lat > 90 || lon > 180) continue;
    sites.push({ lat: m[2] === "S" ? -lat : lat, lon: m[4] === "W" ? -lon : lon, text: tidy(m[0]), start, end });
  }

  type Planet = { n: number; start: number };
  const planetsMentioned: Planet[] = [];
  for (const m of text.matchAll(/\bPLANET\s+(?:NUMBER\s+|NO\.?\s*)?(\d{1,2})\b(?![,\d])/gi))
    planetsMentioned.push({ n: Number(m[1]), start: m.index! });
  for (const m of text.matchAll(/\b(\d{1,2})(?:ST|ND|RD|TH)\s+PLANET\b/gi)) planetsMentioned.push({ n: Number(m[1]), start: m.index! });
  for (const m of text.matchAll(/\b(FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH)\s+PLANET\b/gi))
    planetsMentioned.push({ n: ORDINAL_WORDS[m[1].toUpperCase()], start: m.index! });

  // Details go to the nearest galaxy pair in the same sentence.
  const nearestPair = (at: number): Pair | null => {
    const s = sentenceAt(at);
    let best: Pair | null = null;
    for (const p of pairs) if (sentenceAt(p.start) === s && (!best || Math.abs(p.start - at) < Math.abs(best.start - at))) best = p;
    return best;
  };
  const siteOf = new Map<Pair, Site>(),
    planetOf = new Map<Pair, number>();
  const loose: Site[] = [];
  // A second surface position near the same pair is not dropped: it becomes a find of its own.
  for (const s of sites) {
    const p = nearestPair(s.start);
    if (p && !siteOf.has(p)) siteOf.set(p, s);
    else loose.push(s);
  }
  for (const pl of planetsMentioned) {
    const p = nearestPair(pl.start);
    if (p && !planetOf.has(p)) planetOf.set(p, pl.n);
  }

  const sentenceText = (at: number) => {
    const s = spans[sentenceAt(at)];
    return s ? tidy(text.slice(s[0], s[1])) : "";
  };
  const out: (CoordinateFind & { at: number })[] = [];
  for (const p of pairs) {
    const s = siteOf.get(p);
    out.push({
      kind: "galaxy",
      x: p.x,
      y: p.y,
      text: p.text,
      line: lineOf(p.start),
      sentence: sentenceText(p.start),
      planet: planetOf.get(p) ?? null,
      site: s ? { lat: s.lat, lon: s.lon, text: s.text } : null,
      cue: p.cue,
      at: p.start,
    });
  }
  for (const s of loose)
    out.push({
      kind: "surface",
      site: { lat: s.lat, lon: s.lon, text: s.text },
      text: s.text,
      line: lineOf(s.start),
      sentence: sentenceText(s.start),
      at: s.start,
    });
  return out.sort((a, b) => a.at - b.at).map(({ at: _at, ...f }) => f as CoordinateFind);
}

// ---- What the player does to leads: events of their own in the playthrough log ----

export type LeadState = "new" | "visited" | "dismissed";

export type LeadActionBody =
  /** The player (or the host, when the ship flew over the spot: auto "passed") set a lead's state. */
  | { type: "lead_marked"; lead: string; state: LeadState; auto?: "passed" }
  | { type: "lead_note"; lead: string; note: string }
  /** A lead the player added by hand. */
  | { type: "lead_added"; lead: string; x: number; y: number; note: string };

export type LeadAction = LeadActionBody & EventContext;

/** What the derivation needs of a logged event: the event itself plus the store's sequence and time. */
export type LoggedEvent = (GameEvent | LeadAction | RouteAction | (ObjectiveActionBody & EventContext)) & {
  seq?: number;
  t?: number;
  session?: string;
};

export interface Lead {
  /** Stable identity: kind, coordinates and the message they came from. */
  id: string;
  origin: "heard" | "manual";
  kind: "galaxy" | "surface";
  /** Galaxy coordinates; null for a surface position heard without them. */
  system: { x: number; y: number } | null;
  planet: number | null;
  site: SurfaceSite | null;
  /** The coordinates as written in the message (or as typed). */
  text: string;
  /** The sentence they stand in, and the whole message, as the game displayed them. */
  sentence: string;
  message: string;
  /** When and where the lead was heard (or added). */
  stardate: string | null;
  heardAt: { x: number; y: number } | null;
  seq: number;
  t: number | null;
  state: LeadState;
  /** How the present state came about: "player", "entered", "landed", "passed", "here" (heard while there), or null for new. */
  stateBy: "player" | "entered" | "landed" | "passed" | "here" | null;
  stateStardate: string | null;
  note: string;
}

/** Entering a star system within this distance of a lead's coordinates visits it. */
export const VISIT_SYSTEM_RADIUS = 2;
/** Flying over the spot in hyperspace, within this distance, visits a lead (for places that are not a system). */
export const VISIT_PASS_RADIUS = 1.5;
/** Landing within this many map cells (each way) of a lead's surface position visits it. */
export const VISIT_SITE_CELLS = 3;

/** FNV-1a of a text, 8 hex digits: a lead's message key, an objective's and the log's text ids must agree. */
export function hash32(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** A lead's id: what it points at, and which message said so. */
export function leadId(find: CoordinateFind, messageKey: string): string {
  return find.kind === "galaxy" ? `g:${find.x},${find.y}@${messageKey}` : `s:${find.site.lat},${find.site.lon}@${messageKey}`;
}
export function manualLeadId(x: number, y: number): string {
  return `g:${x},${y}@manual`;
}

/** Surface position as a cell of the game's 128 by 64 planet map (the cells landings are logged in). */
export function siteCell(site: SurfaceSite): { x: number; y: number } {
  return { x: ((site.lon + 180) / 360) * 128 - 0.5, y: ((90 - site.lat) / 180) * 64 - 0.5 };
}

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Every lead of a playthrough, from its event log (in log order). Messages are the runs of
 * consecutive text lines with the same message address. A message's identity is the address of
 * its first line when it came from the cartridge, else the text of its first line, so a message
 * heard again after loading an older state gives the same leads, not new ones.
 *
 * Visited, automatically:
 *  - a galaxy lead without a surface position, when the ship enters a star system within
 *    VISIT_SYSTEM_RADIUS of it, or was in such a system when the message was shown;
 *  - a lead with a surface position, when the ship lands within VISIT_SITE_CELLS of it on a planet
 *    of a system within VISIT_SYSTEM_RADIUS of its galaxy coordinates;
 *  - by a "lead_marked" event with auto "passed", which the host appends when the ship flies over
 *    the spot in hyperspace (see leadsPassedBy).
 * A dismissed lead is never ticked automatically. The player's own marks are applied in log order
 * like everything else: a lead unticked by hand is ticked again by a later visit.
 */
export function deriveLeads(events: Iterable<LoggedEvent>): Lead[] {
  const leads = new Map<string, Lead>();
  let group: { message: number; key: string; lines: string[]; events: LoggedEvent[]; seqs: number[]; ids: Set<string> } | null = null;
  let n = 0;

  const setState = (l: Lead, state: LeadState, by: Lead["stateBy"], e: LoggedEvent) => {
    l.state = state;
    l.stateBy = state === "new" ? null : by;
    l.stateStardate = state === "new" ? null : (e.stardate ?? null);
  };

  const scanGroup = () => {
    if (!group) return;
    const finds = findCoordinates(group.lines);
    const message = tidy(group.lines.join(" "));
    // The message is read again whole each time a line arrives, and a later line can change what an
    // earlier one meant ("12,150" followed by "monetary units"; a surface position whose pair comes
    // next). What the whole message no longer supports is withdrawn. Nothing the player did can be
    // lost by this: a message's lines are logged together, before any action on its leads.
    const ids = new Set(finds.map((f) => leadId(f, group!.key)));
    for (const old of group.ids) if (!ids.has(old)) leads.delete(old);
    group.ids = ids;
    for (const f of finds) {
      const id = leadId(f, group.key);
      const at = group.events[f.line];
      const have = leads.get(id);
      if (have) {
        // More lines of the message may have arrived: the details can only grow.
        have.sentence = f.sentence;
        have.message = message;
        if (f.kind === "galaxy") {
          have.site ??= f.site;
          have.planet ??= f.planet;
        }
        continue;
      }
      const lead: Lead = {
        id,
        origin: "heard",
        kind: f.kind,
        system: f.kind === "galaxy" ? { x: f.x, y: f.y } : null,
        planet: f.kind === "galaxy" ? f.planet : null,
        site: f.site,
        text: f.text,
        sentence: f.sentence,
        message,
        stardate: at.stardate ?? null,
        heardAt: at.galaxy ?? null,
        seq: at.seq ?? group.seqs[f.line],
        t: at.t ?? null,
        state: "new",
        stateBy: null,
        stateStardate: null,
        note: "",
      };
      // A message about the system the ship is in is not somewhere to go.
      if (lead.system && !lead.site && at.galaxy && dist(lead.system, at.galaxy) <= VISIT_SYSTEM_RADIUS)
        setState(lead, "visited", "here", at);
      leads.set(id, lead);
    }
  };

  for (const e of events) {
    n++;
    if (e.type === "text_line") {
      const fromRom = e.id.startsWith("rom:");
      if (group && e.message === group.message && e.message !== 0) {
        group.lines.push(e.text);
        group.events.push(e);
        group.seqs.push(n);
      } else
        group = {
          message: e.message,
          key: fromRom ? `m${e.message.toString(16)}` : `t${hash32(e.text)}`,
          lines: [e.text],
          events: [e],
          seqs: [n],
          ids: new Set(),
        };
      scanGroup();
      continue;
    }
    if (e.type === "entered_system" && e.system) {
      for (const l of leads.values())
        if (l.state === "new" && l.system && !l.site && dist(l.system, e.system) <= VISIT_SYSTEM_RADIUS)
          setState(l, "visited", "entered", e);
    } else if (e.type === "landed" && e.planet && e.site) {
      for (const l of leads.values()) {
        if (l.state !== "new" || !l.site || !l.system || dist(l.system, e.planet.system) > VISIT_SYSTEM_RADIUS) continue;
        const c = siteCell(l.site);
        let dx = Math.abs(c.x - e.site.x);
        if (dx > 64) dx = 128 - dx; // the map wraps east-west
        if (dx <= VISIT_SITE_CELLS && Math.abs(c.y - e.site.y) <= VISIT_SITE_CELLS) setState(l, "visited", "landed", e);
      }
    } else if (e.type === "lead_marked") {
      const l = leads.get(e.lead);
      if (l && !(e.auto && l.state === "dismissed")) setState(l, e.state, e.auto ?? "player", e);
    } else if (e.type === "lead_note") {
      const l = leads.get(e.lead);
      if (l) l.note = e.note;
    } else if (e.type === "lead_added") {
      const have = leads.get(e.lead);
      if (have) {
        setState(have, "new", null, e);
        if (e.note) have.note = e.note;
        continue;
      }
      leads.set(e.lead, {
        id: e.lead,
        origin: "manual",
        kind: "galaxy",
        system: { x: e.x, y: e.y },
        planet: null,
        site: null,
        text: `${e.x},${e.y}`,
        sentence: "",
        message: "",
        stardate: e.stardate ?? null,
        heardAt: e.galaxy ?? null,
        seq: e.seq ?? n,
        t: e.t ?? null,
        state: "new",
        stateBy: null,
        stateStardate: null,
        note: e.note,
      });
    }
  }
  return [...leads.values()];
}

/** Open galaxy leads (no surface position) the ship is now over, in hyperspace: they count as visited. */
export function leadsPassedBy(leads: Lead[], at: { x: number; y: number }): Lead[] {
  return leads.filter((l) => l.state === "new" && l.kind === "galaxy" && l.system && !l.site && dist(l.system, at) <= VISIT_PASS_RADIUS);
}
