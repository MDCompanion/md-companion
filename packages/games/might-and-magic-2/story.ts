// Might and Magic II: the journal of every message the game shows, kept with the area and the square
// it appeared on, and the "Last time" card for a player coming back after an hour or more. Pure (no
// Node, no browser).
//
// Measured on US/Europe revision 01, buttons only:
// - The message on screen is a length byte at $FFF19E and its letters from $FFF19F, lines broken
//   by $0A, the quote marks those of the old Macintosh set ($D2/$D3, $D4/$D5). The whole message is
//   there at once (the box scrolls it with "C to Continue"). The length stays when the box is
//   closed, until the next message replaces it; at 0 there is no message. Seen: the greeting at
//   C2 7,4 (215 letters), the signpost at C2 7,7 (only the sign's own words: the screen adds "A
//   sign here reads:" itself, and shows "]" as an arrow to the left), the pit's question at C2
//   4,4. Fight messages are not kept there.
// - What a sector or town can say is unpacked to $FF5AC2 (and $FFBA70) as a whole block; that is
//   not what the player has seen, so it is never read.

import { areaOf, calendarOf, onMap } from "./panels.ts";
import type { MemberView } from "./panels.ts";
import { placeName } from "./places.ts";
import { AGE_WARN } from "./world.ts";

const MESSAGE = 0xf19e;
const X = 0xf3a4;
const Y = 0xf3a6;

/** The names the records are kept under (files on the PC, keys in IndexedDB in the page). */
export const JOURNAL_FILE = "journal.json";
export const LAST_TIME_FILE = "lasttime.json";

/** The most lines the journal keeps; the oldest go first. */
export const JOURNAL_MOST = 5000;
/** Away for this long (an hour), the panels show the "Last time" card. */
export const AWAY_MS = 60 * 60 * 1000;
/** Where the party is is kept at most this often while playing (and when the game page closes). */
export const LAST_TIME_EVERY_MS = 60 * 1000;

/** One of the game's letters as ours: the old Macintosh quote marks, and the arrows a signpost draws. */
function letter(c: number): string {
  if (c === 0x0a) return " ";
  if (c === 0xd2 || c === 0xd3) return '"';
  if (c === 0xd4 || c === 0xd5) return "'";
  if (c === 0x5d) return "←"; // drawn as an arrow to the left (the signpost at C2 7,7)
  if (c === 0x5c) return "→"; // the same signs' other arrow (probable: not seen drawn)
  return c >= 32 && c < 127 ? String.fromCharCode(c) : "";
}

/** The message the game has on screen (or last had: the box may be closed), as one line; "" for none. */
export function messageOf(ram: Uint8Array): string {
  const n = ram[MESSAGE];
  let s = "";
  for (let i = 0; i < n && MESSAGE + 1 + i < ram.length; i++) s += letter(ram[MESSAGE + 1 + i]);
  return s.replace(/\s+/g, " ").trim();
}

export interface JournalEntry {
  text: string;
  area: number;
  x: number;
  y: number;
  /** The game's day and year when it was shown (0 when the calendar could not be read). */
  day: number;
  year: number;
  /** When, by the player's clock (milliseconds since 1970). */
  at: number;
}

/** The journal: every message the game showed, once each time it appeared, with where and when. */
export class Journal {
  entries: JournalEntry[] = [];
  /** The hundreds of every year the party has been in (9 for the 900s): time travel shows here. */
  centuries = new Set<number>();
  changed = false;
  private last = "";

  load(saved: unknown): void {
    if (!saved || typeof saved !== "object") return;
    const s = saved as { entries?: unknown; centuries?: unknown };
    if (Array.isArray(s.entries)) {
      this.entries = s.entries
        .filter(
          (e): e is JournalEntry =>
            !!e && typeof e.text === "string" && Number.isInteger(e.area) && Number.isInteger(e.x) && Number.isInteger(e.y),
        )
        .map((e) => ({
          text: e.text.slice(0, 300),
          area: e.area,
          x: e.x,
          y: e.y,
          day: Number(e.day) || 0,
          year: Number(e.year) || 0,
          at: Number(e.at) || 0,
        }))
        .slice(-JOURNAL_MOST);
    }
    if (Array.isArray(s.centuries)) for (const c of s.centuries) if (Number.isInteger(c) && c >= 0 && c < 100) this.centuries.add(c);
  }

  save(): { entries: JournalEntry[]; centuries: number[] } {
    return { entries: this.entries, centuries: [...this.centuries].sort((a, b) => a - b) };
  }

  /**
   * One snapshot of work RAM with a party on a map. A message is kept when it differs from the
   * one seen last; the same message on the same square as the latest line is not kept twice (a
   * page opened again finds the last message still in the buffer).
   */
  observe(ram: Uint8Array, now: number): void {
    const date = calendarOf(ram);
    if (date && !this.centuries.has(Math.floor(date.year / 100))) {
      this.centuries.add(Math.floor(date.year / 100));
      this.changed = true;
    }
    const text = messageOf(ram);
    if (text === this.last) return;
    this.last = text;
    if (!text) return;
    const area = areaOf(ram);
    const x = ram[X];
    const y = ram[Y];
    const latest = this.entries.at(-1);
    if (latest && latest.text === text && latest.area === area && latest.x === x && latest.y === y) return;
    this.entries.push({ text, area, x, y, day: date?.day ?? 0, year: date?.year ?? 0, at: now });
    if (this.entries.length > JOURNAL_MOST) this.entries.splice(0, this.entries.length - JOURNAL_MOST);
    this.changed = true;
  }

  /** True when a line was kept on this square. */
  shownAt(area: number, x: number, y: number): boolean {
    return this.entries.some((e) => e.area === area && e.x === x && e.y === y);
  }
}

export type JournalFilter = "all" | "area";
export const JOURNAL_FILTERS: { value: JournalFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "area", label: "This area" },
];
export function journalFilter(text: string | null | undefined): JournalFilter {
  return text === "area" ? "area" : "all";
}

export interface JournalLine {
  text: string;
  /** "Sector C2, 7,4" */
  where: string;
  /** "Day 1, 900", or "". */
  when: string;
}

export interface JournalView {
  filter: JournalFilter;
  search: string;
  /** Lines kept in all. */
  total: number;
  /** Lines that match, before the cut to `JOURNAL_SHOWN`. */
  matched: number;
  /** Newest first. */
  lines: JournalLine[];
}

/** The most lines a view carries (newest first); a search finds older ones. */
export const JOURNAL_SHOWN = 150;

const lineOf = (e: JournalEntry): JournalLine => ({
  text: e.text,
  where: `${placeName(e.area)}, ${e.x},${e.y}`,
  when: e.year ? `Day ${e.day}, ${e.year}` : "",
});

/** The journal, newest first: all of it or this area's, and only lines with the searched words (text or place). */
export function journalView(journal: Journal, filter: JournalFilter, search: string, area: number | null): JournalView {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const out: JournalLine[] = [];
  let matched = 0;
  for (let i = journal.entries.length - 1; i >= 0; i--) {
    const e = journal.entries[i];
    if (filter === "area" && e.area !== area) continue;
    if (words.length) {
      const hay = `${e.text} ${placeName(e.area)}`.toLowerCase();
      if (!words.every((w) => hay.includes(w))) continue;
    }
    matched++;
    if (out.length < JOURNAL_SHOWN) out.push(lineOf(e));
  }
  return { filter, search, total: journal.entries.length, matched, lines: out };
}

/** Where the party was when the player last played: kept about once a minute. */
export interface LastTime {
  at: number;
  area: number;
  x: number;
  y: number;
  day: number;
  year: number;
  party: { name: string; hp: number; hpMax: number; condition: string; age: number }[];
}

/** The record from a snapshot with a party on a map, or null. */
export function lastTimeOf(ram: Uint8Array, party: MemberView[], now: number): LastTime | null {
  if (!party.length || !onMap(ram)) return null;
  const date = calendarOf(ram);
  return {
    at: now,
    area: areaOf(ram),
    x: ram[X],
    y: ram[Y],
    day: date?.day ?? 0,
    year: date?.year ?? 0,
    party: party.map((m) => ({ name: m.name, hp: m.hp, hpMax: m.hpMax, condition: m.condition, age: m.age })),
  };
}

/** A kept record read back, or null when it is not the right shape. */
export function lastTimeFrom(saved: unknown): LastTime | null {
  if (!saved || typeof saved !== "object") return null;
  const s = saved as LastTime;
  if (!Number.isFinite(s.at) || !Number.isInteger(s.area) || !Number.isInteger(s.x) || !Number.isInteger(s.y) || !Array.isArray(s.party))
    return null;
  return {
    at: s.at,
    area: s.area,
    x: s.x,
    y: s.y,
    day: Number(s.day) || 0,
    year: Number(s.year) || 0,
    party: s.party
      .filter((m) => m && typeof m.name === "string")
      .map((m) => ({
        name: m.name,
        hp: Number(m.hp) || 0,
        hpMax: Number(m.hpMax) || 0,
        condition: typeof m.condition === "string" ? m.condition : "Good",
        age: Number(m.age) || 0,
      })),
  };
}

export interface RecapView {
  on: boolean;
  /** Which absence it is about (the time it began), so a panel can remember it was closed. */
  id: number;
  /** "3 hours", "2 days" */
  away: string;
  where: string;
  when: string;
  /** One line per member hurt or not in good condition. */
  hurt: string[];
  /** One line per member at the old-age warning or past it. */
  old: string[];
  /** The last few journal lines, oldest first. */
  lines: JournalLine[];
}

export const NO_RECAP: RecapView = { on: false, id: 0, away: "", where: "", when: "", hurt: [], old: [], lines: [] };

/** How long, in words a person would use. */
export function awayText(ms: number): string {
  const hours = ms / 3600000;
  if (hours < 1.5) return "about an hour";
  if (hours < 36) return `${Math.round(hours)} hours`;
  const days = Math.round(hours / 24);
  if (days < 14) return `${days} days`;
  const weeks = Math.round(days / 7);
  return weeks < 9 ? `${weeks} weeks` : `${Math.round(days / 30)} months`;
}

/** The "Last time" card, when the player has been away an hour or more; NO_RECAP otherwise. */
export function recapView(last: LastTime | null, journal: Journal, now: number, lines = 4): RecapView {
  if (!last || now - last.at < AWAY_MS) return NO_RECAP;
  const hurt = last.party
    .filter((m) => m.condition !== "Good" || m.hp < m.hpMax)
    .map((m) =>
      m.condition !== "Good"
        ? `${m.name}: ${m.condition}, ${m.hp} of ${m.hpMax} hit points`
        : `${m.name}: ${m.hp} of ${m.hpMax} hit points`,
    );
  const old = last.party.filter((m) => m.age >= AGE_WARN).map((m) => `${m.name} is ${m.age}`);
  return {
    on: true,
    id: last.at,
    away: awayText(now - last.at),
    where: `${placeName(last.area)}, square ${last.x}, ${last.y}`,
    when: last.year ? `Day ${last.day}, year ${last.year}` : "",
    hurt,
    old,
    lines: journal.entries.slice(-lines).map(lineOf),
  };
}
