// Which squares the party on screen has really walked, for the Map panel's "Full layout"
// (layout.ts). Pure (no Node, no browser); reads work RAM, never writes it.
//
// The rule: a square is marked only when it is certain. Whenever another moment comes on screen (a
// saved state, a rewind, an inn's save, a new game) this record looks for that moment among the
// ones it has seen. One found: its squares. Several that look the same: only the squares they all
// share. None: no squares but the one the party stands on.
//
// In the app the game is watched at every frame (watch.ts), and walks.ts knows a saved state by the
// name of its run. What this file does by itself is for a host that only sends work RAM now and
// then. There, old moments are dropped (the limits below), and one that is gone must not be taken for one that is
// kept. So a kept moment that only looks near is no proof once any of its session are missing
// (`cut`), and one that is alike to the frame with a moment being dropped is marked (`doubt`).
//
// Squares walked before this record existed are in the automap's record, which does not say whose
// they are. They are set aside when this record begins, and go once to the party that played last.
//
// Measured on the running game, buttons only:
// - $FFFDCE goes up by one for each step, forward or back, on the frame the square changes. The
//   long $FFED74 takes the game's frame counter ($FFCB9A) some 13 to 17 frames after each step and
//   each turn, so with the clock and the square it tells one moment of play from another.
// - The main menu sets the area, x and y to $FF and starts the frame counter again. Every game
//   begun or loaded from the cartridge's save memory passes through it.
// - Left alone, the title plays a demonstration in Middlegate with a party of eight whose place
//   bytes (record +$0F) are all 0; a real party's are 0, 1, 2 and so on. After play it leaves the
//   calendar of that play in work RAM, so the calendar does not tell the two apart.

import { hashBytes } from "../shared/fog.ts";
import { u16 as word } from "../shared/bytes.ts";
import { SIZE, areaOf, calendarOf, hasCartographer, isDemo, onMap } from "./panels.ts";
import type { AreaRecord, MemberView } from "./panels.ts";
import { isTown } from "./places.ts";
import { boxOpen } from "./walk.ts";
import type { LastTime } from "./story.ts";

export const SQUARES = SIZE * SIZE;
export const AREAS = 60;
export const X = 0xf3a4;
export const Y = 0xf3a6;
const GAME_SEEN = 0xf642;
const COUNTER = 0xcb9a;
const LAST_MOVE = 0xed74;
export const MENU_AREA = 0xff;

const TIME = 0xfdce;
/** The time of day a new game starts at, on day 1. */
const NEW_GAME = 1;
const DAYS = 0xfe7c;
const YEARS = 0xfe90;
const ERAS = 10;
export const DAYS_A_YEAR = 180;
/** What an inn's save brings back unchanged and play changes: the time, the calendar, the story's flags, the Auto-Map table. */
const SAVED: [number, number][] = [
  [TIME, TIME + 2],
  [0xfe22, 0xfe40],
  [DAYS, 0xfea6],
  [0xfea8, 0xfeb2],
  [0xfec0, 0xfed8],
  [GAME_SEEN, GAME_SEEN + AREAS * 32],
];

export const VISITS_FILE = "visits.json";
export const VISITS_UNREAD =
  "The file visits.json is damaged or from another version. It is kept as it is, and squares are marked for this session only: they are not remembered until you move that file away.";
export const VISITS_LOST =
  "The file visits.json is missing or cannot be read, so squares walked earlier are not marked. If the file is there, nothing new is remembered until you move it away.";
export const VISITS_OLDER = "Squares walked earlier, maybe by another party, are not marked.";

/** The stretches of play kept; the steps and turns kept, by which a saved state is known again; the signings kept for each inn. */
export const MAX_STRETCHES = 300;
export const MAX_MOVES = 4000;
export const MAX_SAVES = 16;
const MAX_GONE = 500;
/** A move is fresh for this many frames: the first look after a load comes sooner. */
const FRESH = 40;
/** Frames between two looks, at most, while the game runs. */
const LOOK = 60;

const long = (ram: Uint8Array, at: number) => word(ram, at) * 65536 + word(ram, at + 2);

/** The game's time from its own calendar: goes up by one a step, and back only when another moment is loaded. */
export function clockOf(ram: Uint8Array): number {
  let days = 0;
  for (let era = 0; era < ERAS; era++) days += word(ram, YEARS + era * 2) * DAYS_A_YEAR + word(ram, DAYS + era * 2);
  return days * 256 + word(ram, TIME);
}

const memberKey = (m: MemberView) => `${m.name}/${m.jobNumber}`;
const savedBytes = new Uint8Array(SAVED.reduce((n, [from, to]) => n + to - from, 0));
/** The clock and a sum of what an inn's save holds: by these one is known again. */
export function saveKey(ram: Uint8Array): string {
  let at = 0;
  for (const [from, to] of SAVED) {
    savedBytes.set(ram.subarray(from, to), at);
    at += to - from;
  }
  return `${clockOf(ram)} ${hashBytes(savedBytes)}`;
}
/** Where the party is and what tells its games apart. */
export interface Facts {
  /** Area * 256 + y * 16 + x. */
  square: number;
  /** The members' keys, in order. */
  party: string[];
  /** The day, from year 0. */
  day: number;
  /** The first moment of a new game: they all start with the same one. */
  fresh: boolean;
  /** `saveKey`. */
  key: () => string;
}
export function factsOf(ram: Uint8Array, party: MemberView[]): Facts {
  const when = calendarOf(ram)!;
  return {
    square: areaOf(ram) * SQUARES + ram[Y] * SIZE + ram[X],
    party: party.map(memberKey).sort(),
    day: when.year * DAYS_A_YEAR + when.day,
    fresh: when.day === 1 && word(ram, TIME) <= NEW_GAME,
    key: () => saveKey(ram),
  };
}

/** One moment as work RAM shows it. */
interface Moment {
  clock: number;
  square: number;
  move: number;
  counter: number;
}

/** A stretch of play with no jump in it: from a load, a new game or a rewind to the next one. */
export interface Stretch {
  id: number;
  /** The playthrough it belongs to. */
  play: number;
  /** The name the player's page gave the session; saved states carry it. */
  tag: string;
  /** The moment it began from, a stretch and a move in it, when that is certain; else empty. */
  from: number[];
  /** Walked before, when `from` is empty: pairs of a square and a party. */
  base: number[];
  /** Threes: the number of the move, the square (area * 256 + y * 16 + x), the party. */
  marks: number[];
  /** The number of the first move in `moves`; earlier ones were dropped. */
  first: number;
  /** Fours, one for each step and turn: the clock, the square, the last-move word, the frame counter when seen. */
  moves: number[];
}

export interface Kept {
  version: 1;
  next: number;
  /** The parties that walked, each a list of members. */
  parties: string[][];
  /** The oldest played first, the one in play last. */
  stretches: Stretch[];
  /** A message box open in a town, as the innkeeper's is when the game saves: the clock and hash, the stretch, its move, the square. */
  saves: [string, number, number, number][];
  /** Saves dropped: they are not known again, also not as another playthrough's that looks the same. */
  gone: string[];
  /** The squares walked before this record began, until the party that played last (its names, and the day) takes them. */
  before: { names: string[]; day: number; squares: number[] } | null;
  /** Sessions with moments that are not here: dropped, or from before this record. */
  cut: string[];
  /** Kept moments a dropped one of another way was alike to: the stretch, its move, and in which way (`Found.by`). */
  doubt: [number, number, number][];
}

export const whole = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;
export const text = (s: unknown): s is string => typeof s === "string";
export const list = (v: unknown, of: (x: unknown) => boolean, by = 1): boolean => Array.isArray(v) && v.length % by === 0 && v.every(of);
export const only = (v: unknown, ...names: string[]): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).sort().join() === names.sort().join();

/** Whether a kept record is this version's and whole: anything else is somebody else's, or damaged. */
export function isKept(v: unknown): v is Kept {
  if (!only(v, "version", "next", "parties", "stretches", "saves", "gone", "before", "cut", "doubt") || v.version !== 1 || !whole(v.next))
    return false;
  if (!list(v.parties, (p) => list(p, text)) || !list(v.gone, text) || !list(v.cut, text)) return false;
  const parties = (v.parties as unknown[]).length;
  const isSquare = (n: number) => n < AREAS * SQUARES;
  const b = v.before;
  if (b !== null && !(only(b, "names", "day", "squares") && list(b.names, text) && whole(b.day))) return false;
  if (b !== null && !list(b.squares, (n) => whole(n) && isSquare(n))) return false;
  const isStretch = (s: unknown): boolean =>
    only(s, "id", "play", "tag", "from", "base", "marks", "first", "moves") &&
    whole(s.id) &&
    whole(s.play) &&
    text(s.tag) &&
    whole(s.first) &&
    list(s.from, whole, 2) &&
    (s.from as number[]).length <= 2 &&
    ((s.from as number[]).length === 0 || (s.base as number[]).length === 0) &&
    list(s.base, whole, 2) &&
    list(s.marks, whole, 3) &&
    list(s.moves, whole, 4) &&
    (s.base as number[]).every((n, i) => (i % 2 ? n < parties : isSquare(n))) &&
    (s.marks as number[]).every((n, i) => i % 3 === 0 || (i % 3 === 1 ? isSquare(n) : n < parties));
  if (!list(v.stretches, isStretch)) return false;
  // A stretch begins from older ones only, so that no way back goes round.
  const seen = new Set<number>();
  for (const s of (v.stretches as Stretch[]).slice().sort((a, b) => a.id - b.id)) {
    if (seen.has(s.id) || (s.from.length && !seen.has(s.from[0])) || s.id >= (v.next as number)) return false;
    seen.add(s.id);
  }
  if (!list(v.doubt, (d) => list(d, whole) && (d as number[]).length === 3 && seen.has((d as number[])[0]))) return false;
  return list(
    v.saves,
    (s) => Array.isArray(s) && s.length === 4 && text(s[0]) && seen.has(s[1]) && whole(s[2]) && whole(s[3]) && isSquare(s[3] as number),
  );
}

/** The squares walked before this record began, out of the automap's. */
export const olderSquares = (older: ReadonlyMap<number, AreaRecord>): number[] =>
  [...older].flatMap(([area, r]) =>
    area >= 0 && area < AREAS ? [...r.stood].flatMap((c, i) => (c === "1" ? [area * SQUARES + i] : [])) : [],
  );

/** A square and the party that walked it, as one number. */
export const PARTIES = 65536;
export const markOf = (square: number, party: number) => square * PARTIES + party;
export const pairs = (marks: number[]): number[] => marks.flatMap((m) => [Math.floor(m / PARTIES), m % PARTIES]);

export class Visits {
  changed = false;
  /** True when the record kept earlier could not be read: it is left as it is, and nothing is written. */
  unread: boolean;
  private kept: Kept = {
    version: 1,
    next: 1,
    parties: [],
    stretches: [],
    saves: [],
    gone: [],
    before: null,
    cut: [],
    doubt: [],
  };
  /** The page kept such a record once, and it is not there now. */
  private lost: boolean;
  private now: Stretch | null = null;
  private known = new Set<number>();
  private at: Moment = { clock: 0, square: 0, move: 0, counter: 0 };
  private tag = "";
  private party: string[] = [];
  /** Another moment was put into the machine (a saved state, a rewind) and is not looked up yet. */
  private jumped = false;
  /** The main menu or the demonstration was seen: what comes next is begun or loaded from the cartridge. */
  private menu = false;
  /** The last moment noted as a save, with its stretch. */
  private noted = "";

  /**
   * `saved` is the record kept last time; undefined when there is none. Then, unless there was one
   * `once`, this is its beginning, and `older` holds the squares walked before it, `lastTime` who played last.
   */
  constructor(saved: unknown, once: boolean, lastTime: LastTime | null, older: ReadonlyMap<number, AreaRecord>) {
    this.unread = saved !== undefined && !isKept(saved);
    this.lost = saved === undefined && once;
    if (isKept(saved)) this.kept = saved;
    if (saved !== undefined || once) return;
    const squares = olderSquares(older);
    if (!squares.length) return;
    // Day 0 is the title's demonstration, not a party that played.
    const names = lastTime && lastTime.day > 0 ? lastTime.party.map((m) => m.name) : [];
    this.kept.before = { names, day: lastTime ? lastTime.year * DAYS_A_YEAR + lastTime.day : 0, squares };
    this.changed = true;
  }

  /** What the player must know of this record on the map of the area in a snapshot; "" when all is well. */
  notice(ram: Uint8Array): string {
    if (this.unread) return VISITS_UNREAD;
    if (this.lost) return VISITS_LOST;
    return this.kept.before?.squares.some((s) => Math.floor(s / SQUARES) === areaOf(ram)) ? VISITS_OLDER : "";
  }

  save(): unknown {
    return this.kept;
  }

  /** What is to be written at a time, by the name of its file. */
  due(_at: number): [name: string, value: unknown][] {
    if (!this.changed) return [];
    this.changed = false;
    return [[VISITS_FILE, this.save()]];
  }

  /** The page's word on which session this is ("campaign") and that time jumped ("jump"). */
  event(kind: string, fields: Record<string, string>): void {
    const id = fields.id ?? "";
    if (kind === "jump") {
      this.now = null;
      this.jumped = true;
      this.menu = false;
    } else if (kind === "campaign" && id !== this.tag) {
      this.tag = id;
      this.now = null;
      this.menu = false;
    }
  }

  /** One snapshot of work RAM; `known` is false when its squares are not the area's (layout.ts). */
  observe(ram: Uint8Array, known: boolean, party: MemberView[]): void {
    if (areaOf(ram) === MENU_AREA || isDemo(ram)) {
      this.now = null;
      this.menu = true;
      return;
    }
    if (!known || !onMap(ram) || !party.length || !calendarOf(ram)) return;
    const facts = factsOf(ram, party);
    this.party = facts.party;
    const moment = {
      clock: clockOf(ram),
      square: facts.square,
      move: long(ram, LAST_MOVE),
      counter: long(ram, COUNTER),
    };
    // Back in time with no word of a jump: the game itself loaded its save.
    if (this.now && (moment.clock < this.at.clock || moment.counter < this.at.counter)) {
      this.now = null;
      this.menu = true;
    }
    let save = isTown(areaOf(ram)) && boxOpen(ram);
    if (!this.now) {
      const menu = this.menu;
      const state = this.isState();
      const can = state ? this.find(moment) : this.findSave(facts);
      // Begun in the middle of a play this record has not seen.
      if (!can?.length && !menu) this.cut(this.tag);
      this.now = this.begin(can ?? [], can?.length === 0 ? this.takeOver(facts) : []);
      // It may be loaded again before anything else is saved.
      save ||= !state;
    }
    this.at = moment;
    this.log(this.now, moment);
    if (save) this.note(this.now, lastMove(this.now), moment.square, facts.key());
  }

  /** Whether what comes on screen is a state: one starts in the middle of play. A session that begins there with a name known does too. */
  private isState(): boolean {
    const state = !this.menu && (this.jumped || this.kept.stretches.some((s) => s.tag === this.tag));
    this.jumped = false;
    this.menu = false;
    return state;
  }

  /** The moments seen earlier that a state can be: a stretch and a move in it. Null when it may as well be one that was dropped. */
  private find(moment: Moment): [Stretch, number][] | null {
    const held = this.kept.stretches.filter((s) => s.tag === this.tag);
    // A last-move word of 0, as a wall leaves it, names no move: then nothing is claimed for a session that held two games.
    if (!moment.move && held.some((s) => s.play !== held[0].play)) return null;
    const can = held.flatMap((s) => moveIn(s, moment));
    // The last-move word names a move to the frame: with it, those that are only near do not count.
    const sure = can.filter((c) => c.by >= 0);
    if (!sure.length && this.kept.cut.includes(this.tag)) return null;
    const alike = (c: Found) => this.kept.doubt.some(([id, move, by]) => id === c.stretch.id && move === c.move && by === c.by);
    if (sure.some(alike)) return null;
    return (sure.length ? sure : can).map((c) => [c.stretch, c.move]);
  }

  /** The same for what is begun or loaded from the cartridge. Every new game starts with the same moment, so that one says nothing. */
  private findSave(facts: Facts): [Stretch, number][] {
    const { stretches, saves, gone } = this.kept;
    if (facts.fresh || gone.includes(facts.key())) return [];
    return saves.filter((s) => s[0] === facts.key() && s[3] === facts.square).map((s) => [stretches.find((q) => q.id === s[1])!, s[2]]);
  }

  /**
   * The squares from before this record, as marks: once, to the members of the party that played
   * last, not before that day, and never to a new game nor to a moment this record knew and dropped.
   */
  private takeOver(facts: Facts): number[] {
    const { before, gone, stretches } = this.kept;
    if (!before || facts.day < before.day || facts.fresh) return [];
    if (gone.includes(facts.key()) || stretches.some((s) => s.tag === this.tag && s.first > 0)) return [];
    // A key is the name and the class.
    const members = facts.party.filter((m) => before.names.includes(m.slice(0, m.lastIndexOf("/"))));
    if (!members.length) return [];
    this.kept.before = null;
    const group = this.partyOf(members);
    return before.squares.map((square) => markOf(square, group));
  }

  /** The number of a party, a list of members in order. */
  private partyOf(members: string[]): number {
    const key = members.join("\n");
    const at = this.kept.parties.findIndex((p) => p.join("\n") === key);
    return at < 0 ? this.kept.parties.push(members) - 1 : at;
  }

  /** A new stretch from the moments it can be, with the squares they all share; from none of them, with those taken over. */
  private begin(can: [Stretch, number][], taken: number[]): Stretch {
    const { kept } = this;
    const id = kept.next++;
    const now: Stretch = { id, play: can[0]?.[0].play ?? id, tag: this.tag, from: [], base: [], marks: [], first: 0, moves: [] };
    const sets = can.map(([s, move]) => this.walked(s, move));
    const all = sets.length ? [...sets[0]].filter((m) => sets.every((s) => s.has(m))) : taken;
    const one = sets.findIndex((s) => s.size === all.length);
    if (one >= 0) now.from = [can[one][0].id, can[one][1]];
    else now.base = pairs(all);
    // The playthrough in play goes last.
    kept.stretches = [...kept.stretches.filter((s) => s.play !== now.play), ...kept.stretches.filter((s) => s.play === now.play), now];
    this.known = new Set(all);
    this.changed = true;
    return now;
  }

  /** Every square walked up to a move of a stretch, each with its party. */
  private walked(s: Stretch, upTo: number): Set<number> {
    const out = new Set<number>();
    for (let at: Stretch | undefined = s, end = upTo; at; end = at.from[1], at = this.kept.stretches.find((q) => q.id === at!.from[0])) {
      for (let i = 0; i < at.marks.length && at.marks[i] <= end; i += 3) out.add(markOf(at.marks[i + 1], at.marks[i + 2]));
      for (let i = 0; i < at.base.length; i += 2) out.add(markOf(at.base[i], at.base[i + 1]));
    }
    return out;
  }

  /** Writes down a step or a turn, and the square if it is new to this party. */
  private log(now: Stretch, m: Moment): void {
    const { moves } = now;
    const end = moves.length - 4;
    const same = end >= 0 && moves[end] === m.clock && moves[end + 1] === m.square;
    if (!same || moves[end + 2] !== m.move) {
      // The last-move word follows its step a moment later: the same move, not another.
      if (same && end >= 4 && moves[end + 2] === moves[end - 2]) moves[end + 2] = m.move;
      else moves.push(m.clock, m.square, m.move, m.counter);
      this.changed = true;
      this.tidy(now);
    }
    this.mark(now, lastMove(now), m.square);
  }

  /** Marks as they are kept: pairs of a square and a party. */
  private squares(marks: Set<number>): number[] {
    return pairs([...marks]);
  }

  /** Writes down a square, if it is new to this party. */
  private mark(now: Stretch, move: number, square: number): void {
    const party = this.partyOf(this.party);
    if (this.known.has(markOf(square, party))) return;
    this.known.add(markOf(square, party));
    now.marks.push(move, square, party);
    this.changed = true;
  }

  /** Writes down a moment the game may be saving at. */
  private note(now: Stretch, move: number, square: number, key: string): void {
    const { kept } = this;
    if (this.noted === `${key} ${now.id}`) return;
    this.noted = `${key} ${now.id}`;
    // The newest go last, with all that look the same. One with the same squares says nothing more.
    const same = kept.saves.filter((s) => s[0] === key);
    kept.saves = [...kept.saves.filter((s) => s[0] !== key), ...same];
    const alike = (s: Kept["saves"][number]) => {
      if (s[3] !== square) return false;
      const squares = this.walked(kept.stretches.find((q) => q.id === s[1])!, s[2]);
      return squares.size === this.known.size && [...squares].every((q) => this.known.has(q));
    };
    if (!same.some(alike)) kept.saves.push([key, now.id, move, square]);
    this.changed = true;
    const here = kept.saves.filter((s) => s[3] === square && kept.stretches.some((q) => q.id === s[1] && q.play === now.play));
    if (new Set(here.map((s) => s[0])).size > MAX_SAVES) this.forget([here[0][0]]);
  }

  /** Drops saves by their keys, all that look the same together. */
  private forget(keys: string[]): void {
    const { kept } = this;
    kept.saves = kept.saves.filter((s) => !keys.includes(s[0]));
    kept.gone = [...new Set([...kept.gone, ...keys])].slice(-MAX_GONE);
  }

  /** Writes down that not every moment of a session is here. */
  private cut(tag: string): void {
    if (!this.kept.cut.includes(tag)) this.kept.cut.push(tag);
  }

  /** Before the first `count` moves of a stretch are dropped: marks the kept moments they could be taken for later. */
  private leave(s: Stretch, count: number): void {
    if (!count) return;
    const { kept } = this;
    this.cut(s.tag);
    const others = new Map<number, [Stretch, number][]>();
    for (const q of kept.stretches) {
      if (q === s || q.tag !== s.tag) continue;
      for (let j = 0; j < q.moves.length; j += 4) {
        const at = others.get(q.moves[j]);
        if (at) at.push([q, j]);
        else others.set(q.moves[j], [[q, j]]);
      }
    }
    for (let i = 0; i < count * 4; i += 4)
      for (const [q, j] of others.get(s.moves[i]) ?? []) {
        const here = q.moves[j + 1] === s.moves[i + 1];
        const word = q.moves[j + 2] === s.moves[i + 2];
        const before = i > 0 && j > 0 && q.moves[j - 2] === s.moves[i - 2];
        const ways = [word, here && word, here && before].flatMap((is, by) => (is ? [by] : []));
        if (!ways.length) continue;
        const own = this.walked(s, s.first + i / 4);
        // A way on from the same moment has the same squares: nothing wrong could show.
        if ([...this.walked(q, q.first + j / 4)].every((m) => own.has(m))) continue;
        for (const by of ways) {
          const doubt: Kept["doubt"][number] = [q.id, q.first + j / 4, by];
          if (!kept.doubt.some((d) => d.join() === doubt.join())) kept.doubt.push(doubt);
        }
      }
  }

  /** Keeps the record within its limits: other playthroughs go first, the longest unplayed before the rest; then this one's oldest moves. */
  private tidy(now: Stretch): void {
    const { kept } = this;
    let moves = kept.stretches.reduce((n, s) => n + s.moves.length / 4, 0);
    const over = () => moves > MAX_MOVES || kept.stretches.length > MAX_STRETCHES;
    if (!over()) return;
    while (over() && kept.stretches[0].play !== now.play) {
      const old = kept.stretches.filter((s) => s.play === kept.stretches[0].play);
      for (const s of old) this.leave(s, s.moves.length / 4);
      kept.stretches = kept.stretches.slice(old.length);
      moves -= old.reduce((n, s) => n + s.moves.length / 4, 0);
      this.forget(kept.saves.filter((s) => old.some((o) => o.id === s[1])).map((s) => s[0]));
    }
    for (const s of kept.stretches.slice(0, -1)) {
      if (!over()) break;
      this.leave(s, s.moves.length / 4);
      moves -= s.moves.length / 4;
      s.first += s.moves.length / 4;
      s.moves = [];
      if (kept.stretches.length <= MAX_STRETCHES || kept.saves.some((v) => v[1] === s.id)) continue;
      for (const next of kept.stretches) {
        if (next.from[0] !== s.id) continue;
        next.base = pairs([...this.walked(next, -1)]);
        next.from = [];
      }
      kept.stretches = kept.stretches.filter((q) => q !== s);
    }
    if (moves > MAX_MOVES) {
      const drop = Math.ceil(MAX_MOVES / 8);
      this.leave(now, drop);
      now.moves = now.moves.slice(drop * 4);
      now.first += drop;
    }
    // What was said of a moment goes with it, and of a session with its last stretch.
    const first = new Map(kept.stretches.map((s) => [s.id, s.first]));
    kept.doubt = kept.doubt.filter(([id, move]) => move >= (first.get(id) ?? Infinity));
    kept.cut = kept.cut.filter((tag) => kept.stretches.some((s) => s.tag === tag));
  }

  /**
   * 256 characters, "1" for each square of the area in the snapshot that a member of the party has
   * walked; with a Cartographer in the party, also those on the game's own Auto-Map of the area.
   */
  visited(ram: Uint8Array): string {
    return this.now ? brightOf(ram, this.known, this.kept.parties, this.party) : "0".repeat(SQUARES);
  }
}

/**
 * 256 characters, "1" for each square of the area in the snapshot among `known` (squares, each with
 * its party) that a member of `party` has walked, and, with a Cartographer, those on the game's own map.
 */
export function brightOf(ram: Uint8Array, known: ReadonlySet<number>, parties: string[][], party: string[]): string {
  const area = areaOf(ram);
  const out: string[] = new Array(SQUARES).fill("0");
  if (isDemo(ram)) return out.join("");
  const mine = parties.map((p) => p.some((m) => party.includes(m)));
  for (const m of known) {
    const square = Math.floor(m / PARTIES);
    if (mine[m % PARTIES] && Math.floor(square / SQUARES) === area) out[square % SQUARES] = "1";
  }
  if (hasCartographer(ram)) for (let i = 0; i < SQUARES; i++) if (ram[GAME_SEEN + area * 32 + (i >> 3)] & (0x80 >> (i & 7))) out[i] = "1";
  return out.join("");
}

const lastMove = (s: Stretch): number => s.first + s.moves.length / 4 - 1;

/** A move of a stretch that a snapshot can be. */
interface Found {
  stretch: Stretch;
  move: number;
  /**
   * What the last-move word says: 0 the snapshot is one step on from it, 1 it is that move, 2 it is
   * that move, the word still the one before it, as in the first frames of a step; -1 nothing: it is only near in time.
   */
  by: number;
}

/** The move of a stretch that a snapshot after a load can be, or none. */
function moveIn(s: Stretch, now: Moment): Found[] {
  const near = (square: number) =>
    Math.floor(square / SQUARES) === Math.floor(now.square / SQUARES) &&
    Math.abs((square % SIZE) - (now.square % SIZE)) + Math.abs((square >> 4) - (now.square >> 4)) === 1;
  const fresh = now.counter >= now.move && now.counter - now.move <= FRESH;
  let best = -1;
  let rank = 0;
  let by = -1;
  for (let i = 0; i < s.moves.length; i += 4) {
    const [clock, square, move, seen] = s.moves.slice(i, i + 4);
    const here = clock === now.clock && square === now.square;
    // One step on at once, before the first look after the load.
    const next = clock === now.clock - 1 && near(square);
    if (!here && !next) continue;
    let found = 0;
    const before = i > 0 && s.moves[i - 2] === now.move;
    if (here && move === now.move) found = 4;
    else if (here && before) found = 3;
    else if (next && move === now.move) found = 2;
    else if (fresh && seen <= now.counter && (i + 4 >= s.moves.length || s.moves[i + 7] >= now.counter - LOOK - FRESH)) found = 1;
    if (found && found >= rank) {
      rank = found;
      by = [-1, 0, 2, 1][found - 1];
      best = i / 4;
    }
  }
  return best < 0 ? [] : [{ stretch: s, move: s.first + best, by }];
}
