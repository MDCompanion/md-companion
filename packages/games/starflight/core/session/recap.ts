// "Last time": a short account of the previous play session, built only from the playthrough's
// event log. It is data, not prose: the page words it with fixed
// templates, and the only game text in it is journal lines the player has already seen.
//
// Pure logic: no I/O. The time "now" is passed in.

import type { Lead, LoggedEvent } from "./leads.ts";
import { ROUTE_ACTIONS } from "./planner.ts";

/** A gap in play longer than this, in real time, ends one session and starts the next. */
export const SESSION_GAP_MS = 30 * 60 * 1000;
/** The page offers the recap by itself when the player has been away at least this long. */
export const RECAP_AFTER_MS = 60 * 60 * 1000;

export type EndPlace = "starport" | "system" | "orbit" | "surface" | "hyperspace" | "encounter" | null;

export interface Recap {
  /** Real time of the session's first and last events (ms since 1970), and their difference. */
  start: number;
  end: number;
  durationMs: number;
  /** True when some events carry no time of their own: the host start time was used. */
  approximate: boolean;
  /** How long the player was away: from the session's end to the next session's start, or to now. */
  awayMs: number;
  stardateStart: string | null;
  stardateEnd: string | null;
  /** Where the session ended. */
  place: EndPlace;
  at: { x: number; y: number } | null;
  /** Planet number in its system's table, when the session ended at a planet. */
  planet: number | null;
  counts: {
    systemsEntered: number;
    distinctSystems: number;
    landings: number;
    planetsOrbited: number;
    planetsScanned: number;
    messages: number;
  };
  balance: { start: number; end: number } | null;
  fuel: { start: number; end: number } | null;
  /** Newest open leads (newest first), at most three. */
  leads: Lead[];
  /** Last journal lines of the session (oldest first), at most five. */
  lines: { text: string; stardate: string | null }[];
}

/** Where the ship is after each kind of event. */
const PLACE_AFTER: Partial<Record<string, EndPlace>> = {
  docked: "starport",
  launched: "system",
  jumped: "hyperspace",
  entered_system: "system",
  orbited: "orbit",
  left_orbit: "system",
  landed: "surface",
  lifted_off: "orbit",
  encounter_start: "encounter",
};

/** An event's real time: its own, or without one the start time of the host run that wrote it. */
function timeOf(e: LoggedEvent): { t: number; exact: boolean } {
  if (typeof e.t === "number") return { t: e.t, exact: true };
  const s = e.session ? Date.parse(e.session) : NaN;
  return { t: Number.isFinite(s) ? s : 0, exact: false };
}

/**
 * Splits the log into play sessions: a new session starts wherever two consecutive events are more
 * than SESSION_GAP_MS apart in real time. The player's own lead actions and route plans do not count as play (a
 * note typed while the game is not running must not make a session of its own), so they are left out.
 */
export function sessions(events: LoggedEvent[]): { from: number; to: number; start: number; end: number; exact: boolean }[] {
  const out: { from: number; to: number; start: number; end: number; exact: boolean }[] = [];
  let lastT = -Infinity;
  events.forEach((e, i) => {
    if (e.type === "lead_marked" || e.type === "lead_note" || e.type === "lead_added" || ROUTE_ACTIONS.has(e.type)) return;
    const { t, exact } = timeOf(e);
    const cur = out[out.length - 1];
    if (!cur || t - lastT > SESSION_GAP_MS) out.push({ from: i, to: i, start: t, end: t, exact });
    else {
      cur.to = i;
      cur.end = Math.max(cur.end, t);
      cur.exact &&= exact;
    }
    lastT = Math.max(lastT, t);
  });
  return out;
}

/**
 * The recap of the last finished session, or null when there is none. If the newest session is still
 * going on (its last event is less than SESSION_GAP_MS ago), the recap is of the one before it, and
 * "away" is the gap between the two; otherwise it is of the newest, and "away" runs to now.
 */
export function buildRecap(events: LoggedEvent[], leads: Lead[], now: number): Recap | null {
  const all = sessions(events);
  if (!all.length) return null;
  const newest = all[all.length - 1];
  const ongoing = now - newest.end <= SESSION_GAP_MS;
  const s = ongoing ? all[all.length - 2] : newest;
  if (!s) return null;
  const awayMs = (ongoing ? newest.start : now) - s.end;
  const evs = events.slice(s.from, s.to + 1);

  // Where it ended: the last event that says where the ship is. A return to the title screen at the
  // end is how a session usually stops and does not move the ship; any other break in time does,
  // so the place before it is not trusted.
  let place: EndPlace = null,
    planet: number | null = null,
    encounterOver = false;
  for (let i = evs.length - 1; i >= 0 && place === null; i--) {
    const e = evs[i];
    if (e.type === "state_discontinuity") {
      if (e.reason === "returned_to_title") continue;
      break;
    }
    if (e.type === "encounter_end") {
      encounterOver = true;
      continue;
    } // over: where the ship was before it counts
    if (e.type === "encounter_start" && encounterOver) continue;
    const p = PLACE_AFTER[e.type];
    if (p !== undefined) {
      place = p;
      if (e.type === "orbited") planet = e.planet.index ?? null;
      if (e.type === "landed") planet = e.planet?.index ?? null;
    }
  }
  let at: { x: number; y: number } | null = null;
  for (let i = evs.length - 1; i >= 0 && !at; i--) at = evs[i].galaxy ?? null;

  const systems = new Set<string>(),
    orbited = new Set<string>(),
    scanned = new Set<string>();
  let systemsEntered = 0,
    landings = 0,
    messages = 0,
    lastMessage: number | null = null;
  for (const e of evs) {
    if (e.type === "entered_system") {
      systemsEntered++;
      if (e.system) systems.add(`${e.system.x},${e.system.y}`);
    }
    if (e.type === "landed") landings++;
    if (e.type === "orbited") orbited.add(e.planet.key);
    if (e.type === "readout") scanned.add(e.planet.key);
    if (e.type === "text_line") {
      if (e.message !== lastMessage || e.message === 0) messages++;
      lastMessage = e.message;
    }
  }

  // Balance and fuel: from the context each event carries, else from balance changes.
  const first = <T>(pick: (e: LoggedEvent) => T | null | undefined): T | null => {
    for (const e of evs) {
      const v = pick(e);
      if (v !== null && v !== undefined) return v;
    }
    return null;
  };
  const last = <T>(pick: (e: LoggedEvent) => T | null | undefined): T | null => {
    for (let i = evs.length - 1; i >= 0; i--) {
      const v = pick(evs[i]);
      if (v !== null && v !== undefined) return v;
    }
    return null;
  };
  let balance: Recap["balance"] = null;
  const m0 = first((e) => e.money),
    m1 = last((e) => e.money);
  if (m0 !== null && m1 !== null) balance = { start: m0, end: m1 };
  else {
    const b0 = first((e) => (e.type === "balance_changed" ? e.balance - e.delta : null)),
      b1 = last((e) => (e.type === "balance_changed" ? e.balance : null));
    if (b0 !== null && b1 !== null) balance = { start: b0, end: b1 };
  }
  const f0 = first((e) => e.fuel),
    f1 = last((e) => e.fuel);
  const fuel = f0 !== null && f1 !== null ? { start: f0, end: f1 } : null;

  // Open leads, newest first; journal lines of the session, last five.
  const open = leads
    .filter((l) => l.state === "new")
    .sort((a, b) => b.seq - a.seq)
    .slice(0, 3);
  const lines = evs
    .filter((e) => e.type === "text_line")
    .slice(-5)
    .map((e) => ({ text: (e as { text: string }).text, stardate: e.stardate ?? null }));

  return {
    start: s.start,
    end: s.end,
    durationMs: s.end - s.start,
    approximate: !s.exact,
    awayMs,
    stardateStart: first((e) => e.stardate),
    stardateEnd: last((e) => e.stardate),
    place,
    at,
    planet,
    counts: {
      systemsEntered,
      distinctSystems: systems.size,
      landings,
      planetsOrbited: orbited.size,
      planetsScanned: scanned.size,
      messages,
    },
    balance,
    fuel,
    leads: open,
    lines,
  };
}
