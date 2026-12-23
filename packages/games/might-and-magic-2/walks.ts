// The record of walked squares as the app keeps it: the game is watched at every frame (watch.ts),
// so every step is in it, whatever the speed. Pure.
//
// Play is kept in runs: stretches without a break, each with a name of its own that every saved
// state and every moment to rewind to carries. A run knows which other one it left, and at which
// frame, and the squares that were new on it. So the squares of a state are those of its run up to
// its frame, and of the runs before it up to where they were left. Nothing is taken for certain
// because it looks alike:
// - The state's run is not on record (it was made before this record, or could not be written): only
//   the square the party stands on.
// - It is, but the state is later than the last thing noted, as when the app was closed: its squares
//   are the run's all the same. The game's clock counts the steps since; more than one, and some may be missing.
// - An inn's save has no name. It is known by the clock, the square and all it holds; when several
//   fit, only the squares all of them share are shown.
// Where squares may be missing the panel says so.
// The squares walked before this record began belong to no single walk. Every state without a name
// shows them, and all play that goes on from it; the panel says so while they are shown.
//
// Two files. The whole record is written at the start of a session and when enough is new; what is
// new since goes into the second one, soon after each step. They are joined run by run, so that it
// does not matter which was written last. When one of them is gone, cannot be read or is not the
// other's, both are left as they are, and a new record is begun beside them (visits-2.json and so
// on) with all that could be read.

import { areaOf } from "./panels.ts";
import type { AreaRecord, MemberView } from "./panels.ts";
import type { LastTime } from "./story.ts";
import {
  AREAS,
  MAX_SAVES,
  SQUARES,
  VISITS_OLDER,
  Visits,
  brightOf,
  list,
  markOf,
  olderSquares,
  only,
  pairs,
  text,
  whole,
} from "./visits.ts";
import { WALK, isRunName } from "./watch.ts";

/** The files of a record: the whole, and what is new. */
export const filesOf = (n: number): [whole: string, latest: string] =>
  n === 1 ? ["visits.json", "visits-now.json"] : [`visits-${n}.json`, `visits-now-${n}.json`];
const FILE = /^visits(?:-now)?(?:-(\d{1,9}))?\.json$/;
export const isWalksFile = (name: string): boolean => FILE.test(name);

export const WALKS_MISSED =
  "Squares may be missing here: this play goes back to a moment the map has no record of, or that is past what the map can remember.";
export const WALKS_UNSURE =
  "Squares may be missing here: this play goes back to a moment that is past what the map can remember, or that fits more than one walk.";
export const WALKS_CUT = "Squares may be missing here: the app was closed before the last steps were noted.";
export const WALKS_OLDER = "This save is from before each save kept its own map: squares may be from other play, or missing.";
/** In a list of members: the squares are those from before this record. No member is called so; a key has a stroke. */
const OLDER = "older";
const isOlder = (r: Run): boolean => r.tag.startsWith(`${OLDER} `);
export const walksLost = (file: string) =>
  `The file ${file} is missing, cannot be read or is not this map's. It stays as it is, and a new record was begun beside it: some squares walked earlier may not be marked.`;

/** The most runs (one begins at each load, rewind and start), and numbers in all runs: some 5 MB. The app takes no file over 8 MB. */
export const MAX_RUNS = 20_000;
export const MAX_NUMBERS = 500_000;
const MAX_GONE = 500;
/** The second file goes into the whole when it has this many numbers, but not within this many milliseconds, or frames. */
const PART = 6000;
const WHOLE_EVERY = 60_000;
const WHOLE_FRAMES = 28_800;

/** Why squares may be missing on a run: 1 walked unseen, 2 not told from another walk, 3 the last before the app was closed. */
type Gap = 0 | 1 | 2 | 3;

export interface Run {
  tag: string;
  /** The playthrough: the name of its first run. */
  play: string;
  /** The run it left, and the frame where. Null when it left none that is certain. */
  from: [tag: string, frame: number] | null;
  /** Walked before, when `from` is null: pairs of a square and a party. */
  base: number[];
  /** Threes: the frame, the square (area * 256 + y * 16 + x), the party. */
  marks: number[];
  /** In the second file: the marks before these are in the whole, with `base`. */
  skip: number;
  /** The last thing noted: the frame, the clock, the square. */
  last: [frame: number, clock: number, place: number];
  gap: Gap;
}
/** What an inn's save holds, the run, its frame, the square. */
type Save = [key: string, tag: string, frame: number, square: number];

interface Book {
  version: 2;
  /** Tells this record from every other one. */
  id: string;
  /** Tells one writing of the whole from every other: a count, and with it the name of the newest run, which no copy of the folder shares. */
  serial: number;
  stamp: string;
  /** The stamp of the writing before. */
  after: string;
  /** The parties that walked, each a list of members. */
  parties: string[][];
  /** In the order they began. */
  runs: Run[];
  saves: Save[];
  /** Saves dropped: they are not known again, also not as another one that looks the same. */
  gone: string[];
  /** The squares walked before this record began, and the names of the party that played last. */
  before: { names: string[]; squares: number[] } | null;
}

const isSquare = (n: unknown): boolean => whole(n) && n < AREAS * SQUARES;
/** Whether a kept file is this version's and whole: anything else is somebody else's, or damaged. */
function isBook(v: unknown): v is Book {
  if (!only(v, "version", "id", "serial", "stamp", "after", "parties", "runs", "saves", "gone", "before") || v.version !== 2) return false;
  if (!text(v.id) || !text(v.stamp) || !text(v.after) || !whole(v.serial) || !list(v.parties, (p) => list(p, text)) || !list(v.gone, text))
    return false;
  const b = v.before;
  if (b !== null && !(only(b, "names", "squares") && list(b.names, text) && list(b.squares, isSquare))) return false;
  const isParty = (n: unknown): boolean => whole(n) && n < (v.parties as unknown[]).length;
  const isRun = (r: unknown): boolean =>
    only(r, "tag", "play", "from", "base", "marks", "skip", "last", "gap") &&
    text(r.tag) &&
    text(r.play) &&
    (r.from === null || (Array.isArray(r.from) && r.from.length === 2 && text(r.from[0]) && whole(r.from[1]))) &&
    list(r.base, whole, 2) &&
    (r.base as number[]).every((n, i) => (i % 2 ? isParty(n) : isSquare(n))) &&
    list(r.marks, whole, 3) &&
    (r.marks as number[]).every((n, i) => i % 3 === 0 || (i % 3 === 1 ? isSquare(n) : isParty(n))) &&
    whole(r.skip) &&
    list(r.last, whole, 3) &&
    (r.last as number[]).length === 3 &&
    [0, 1, 2, 3].includes(r.gap as number);
  if (!list(v.runs, isRun)) return false;
  return list(v.saves, (s) => Array.isArray(s) && s.length === 4 && text(s[0]) && text(s[1]) && whole(s[2]) && isSquare(s[3]));
}

const empty = (id = ""): Book => ({
  version: 2,
  id,
  serial: 0,
  stamp: "",
  after: "",
  parties: [],
  runs: [],
  saves: [],
  gone: [],
  before: null,
});

/** Adds what a second file holds to a whole record, run by run. */
function join(book: Book, part: Book): void {
  const party = part.parties.map((p) => {
    const at = book.parties.findIndex((q) => q.join("\n") === p.join("\n"));
    return at < 0 ? book.parties.push(p) - 1 : at;
  });
  const runs = new Map(book.runs.map((r) => [r.tag, r]));
  const holes = new Set<string>();
  for (const r of part.runs) {
    const marks = r.marks.map((n, i) => (i % 3 === 2 ? party[n] : n));
    const had = runs.get(r.tag);
    // What comes before its marks is in no file that is here.
    if (r.skip * 3 > (had?.marks.length ?? 0)) holes.add(r.tag);
    if (!had) {
      const more = { ...r, marks, skip: 0, base: r.base.map((n, i) => (i % 2 ? party[n] : n)) };
      runs.set(r.tag, more);
      book.runs.push(more);
      continue;
    }
    const since = had.marks.at(-3) ?? -1;
    for (let i = 0; i < marks.length; i += 3)
      if (i / 3 + r.skip >= had.marks.length / 3 || marks[i] > since) had.marks.push(...marks.slice(i, i + 3));
    if (r.last[0] > had.last[0]) had.last = r.last;
  }
  book.gone = [...new Set([...book.gone, ...part.gone])].slice(-MAX_GONE);
  const key = (s: Save) => s.join(" ");
  const saves = new Map([...book.saves, ...part.saves].map((s) => [key(s), s]));
  book.saves = [...saves.values()].filter((s) => !book.gone.includes(s[0]) && runs.has(s[1]));
  for (const r of book.runs) {
    if (r.from && !runs.has(r.from[0])) {
      holes.add(r.tag);
      r.from = null;
    } else if (r.from && holes.has(r.from[0])) holes.add(r.tag);
    if (holes.has(r.tag) && !r.gap) r.gap = 1;
  }
}

export class Walks {
  /** The number of the record in use. */
  n: number;
  /** The watch runs: from then on what it tells is all this record goes by. Before, or for a host with none: visits.ts. */
  watching = false;
  readonly looks: Visits;
  private readonly book: Book;
  private readonly runs: Map<string, Run>;
  /** A file that is not there, cannot be read or is another's. */
  private readonly lost: string = "";
  /** Squares of Middlegate that the automap's old record had; those not in `before` were taken out of it (mend.ts), walked or not. */
  private readonly way: readonly number[];
  private now: Run | null = null;
  private known = new Set<number>();
  private party: string[] = [];
  /** A run that has begun and has no square yet, and how squares may be missing on it. */
  private next: { tag: string; gap: Gap; cartridge: boolean } | null = null;
  /** The name the state came with that is in play; "" when it had none, or none is known. */
  private origin = "";
  /** The runs of this session: on them nothing is missing after the last thing noted. */
  private readonly live = new Set<string>();
  private noted = "";
  private frame = 0;
  private changed = false;
  /** What the whole on the disk has: how many marks of each run, how many saves noted and dropped since. */
  private disk = new Map<string, number>();
  private fresh: { saves: Save[]; gone: string[]; numbers: number } = { saves: [], gone: [], numbers: 0 };
  private touched = new Set<string>();
  private numbers = 0;
  private begun = false;
  private wholeAt = { ms: 0, frame: 0 };

  /** `known` is the number of the last record that was begun, as noted beside it; 0 when none was. */
  constructor(
    kept: Record<string, unknown>,
    known: number,
    lastTime: LastTime | null,
    older: ReadonlyMap<number, AreaRecord>,
    way: readonly number[] = [],
  ) {
    this.way = way;
    this.looks = new Visits(kept["visits.json"], known > 0, lastTime, older);
    const there = Object.keys(kept).flatMap((name) => (isWalksFile(name) ? [Number(FILE.exec(name)![1] ?? 1)] : []));
    const n = Math.max(1, known, ...there);
    const [name, latest] = filesOf(n);
    const saved = kept[name];
    const part = kept[latest];
    this.n = n;
    this.book = isBook(saved) ? saved : empty(isBook(part) ? part.id : "");
    for (const r of this.book.runs) this.disk.set(r.tag, r.marks.length / 3);
    const own = isBook(part) && part.id === this.book.id ? part : null;
    if (own) {
      if (!isBook(saved)) this.book.before = own.before;
      join(this.book, own);
      for (const r of own.runs) this.touched.add(r.tag);
      this.fresh = { saves: own.saves.slice(), gone: own.gone.slice(), numbers: 0 };
    }
    if (!there.length && !known) {
      const squares = olderSquares(older);
      // Day 0 is the title's demonstration, not a party that played.
      const names = lastTime && lastTime.day > 0 ? lastTime.party.map((m) => m.name) : [];
      if (squares.length) this.book.before = { names, squares };
    } else {
      // Written together; or stopped after the first of the two; or the first of them did not land. Any other is not this one's.
      const goes = own && isBook(saved) && (own.stamp === saved.stamp || own.stamp === saved.after || own.after === saved.stamp);
      // Else it goes on in two new files, and the ones before stay as they are.
      if (!goes) {
        this.lost = isBook(saved) ? latest : name;
        this.n++;
        this.book.id = "";
        this.disk.clear();
        for (const r of this.book.runs) this.touched.add(r.tag);
        this.fresh = { saves: this.book.saves.slice(), gone: this.book.gone.slice(), numbers: 0 };
      }
    }
    this.runs = new Map(this.book.runs.map((r) => [r.tag, r]));
    this.numbers = this.book.runs.reduce((sum, r) => sum + r.marks.length + r.base.length, 0);
  }

  get unread(): boolean {
    return !this.watching && this.looks.unread;
  }

  /** What the player must know of this record on the map of the area in a snapshot; "" when all is well. */
  notice(ram: Uint8Array): string {
    if (!this.watching) return this.looks.notice(ram);
    const gap = this.now?.gap ?? 0;
    const before = this.book.before?.squares ?? [];
    const inArea = (s: number) => Math.floor(s / SQUARES) === areaOf(ram);
    const here = before.filter(inArea);
    const taken = this.way.filter((s) => inArea(s) && !before.includes(s));
    const { parties } = this.book;
    const group = parties.findIndex((p, i) => p[0] === OLDER && before.some((s) => this.known.has(markOf(s, i))));
    const kinds = parties.flatMap((p, i) => (p[0] !== OLDER ? [i] : []));
    // Only while one is shown, or was taken out, that was not walked since.
    const older = group >= 0 && [...here, ...taken].some((s) => !kinds.some((i) => this.known.has(markOf(s, i))));
    const missing =
      gap === 1 && here.length && group < 0 && !isRunName(this.origin)
        ? VISITS_OLDER
        : (gap === 1 || gap === 3) && this.lost
          ? walksLost(this.lost)
          : ["", WALKS_MISSED, WALKS_UNSURE, WALKS_CUT][gap];
    return [missing, older ? WALKS_OLDER : ""].filter((s) => s).join(" ");
  }

  observe(ram: Uint8Array, known: boolean, party: MemberView[]): void {
    if (!this.watching) this.looks.observe(ram, known, party);
  }

  visited(ram: Uint8Array): string {
    if (!this.watching) return this.looks.visited(ram);
    return this.now ? brightOf(ram, this.known, this.book.parties, this.party) : "0".repeat(SQUARES);
  }

  event(kind: string, fields: Record<string, string>): void {
    if (kind !== WALK) {
      if (!this.watching) this.looks.event(kind, fields);
      return;
    }
    if (!this.watching) {
      this.watching = true;
      // Its first run has a name no other has.
      this.book.id ||= fields.tag;
    }
    this.frame = Number(fields.at);
    if (fields.did === "run") this.run(fields);
    else this.look(this.frame, fields);
  }

  private run(fields: Record<string, string>): void {
    const { tag, how } = fields;
    this.now = null;
    this.live.add(tag);
    this.origin = fields.from ?? "";
    this.next = how === "menu" ? null : { tag, gap: 1, cartridge: how === "cartridge" };
    if (how !== "back") return;
    const to = Number(fields.to);
    const from = this.runs.get(fields.from);
    if (from) {
      const missing = to > from.last[0] && !this.live.has(from.tag) && stepsMissing(from.last, Number(fields.clock), Number(fields.place));
      this.begin(tag, [[from, to]], missing ? 3 : 0).last = [to, Number(fields.clock), Number(fields.place)];
    }
    // The party does stand there, whatever is known.
    if (fields.square !== undefined) this.look(to, fields);
  }

  private look(at: number, fields: Record<string, string>): void {
    if (fields.square !== undefined) {
      this.party = fields.party.split("\n");
      const square = Number(fields.square);
      const { next } = this;
      let first = false;
      if (!this.now && next) {
        first = next.cartridge;
        const fresh = fields.fresh === "1";
        const dropped = this.book.gone.includes(fields.key);
        let can = next.cartridge && !fresh && !dropped ? this.findSave(fields.key, square) : [];
        if (!can.length && !fresh && !dropped && !isRunName(this.origin)) can = this.older();
        this.begin(next.tag, can, can.length || fresh ? 0 : next.gap);
      }
      if (!this.now) return;
      this.mark(this.now, at, square);
      if (fields.key && (first || fields.box)) this.note(this.now, at, square, fields.key);
    }
    if (!this.now) return;
    this.now.last = [at, Number(fields.clock), Number(fields.place)];
    this.touched.add(this.now.tag);
    this.changed = true;
  }

  private findSave(key: string, square: number): [Run, number][] {
    return this.book.saves.flatMap((s) => (s[0] === key && s[3] === square ? [[this.runs.get(s[1])!, s[2]] as [Run, number]] : []));
  }

  /** The squares from before this record, as a run of their own that others go on from: for the members of the party that played last. */
  private older(): [Run, number][] {
    const { before } = this.book;
    // A key is the name and the class.
    const members = before ? this.party.filter((m) => before.names.includes(m.slice(0, m.lastIndexOf("/")))) : [];
    if (!before || !members.length) return [];
    const group = this.partyOf([OLDER, ...members]);
    const tag = `${OLDER} ${group}`;
    const had = this.runs.get(tag);
    if (had) return [[had, 0]];
    const base = before.squares.flatMap((square) => [square, group]);
    const run: Run = { tag, play: tag, from: null, base, marks: [], skip: 0, last: [0, 0, 0], gap: 0 };
    this.add(run);
    return [[run, 0]];
  }

  private add(run: Run): void {
    this.book.runs.push(run);
    this.runs.set(run.tag, run);
    this.numbers += run.base.length;
    this.fresh.numbers += run.base.length + 20;
    this.touched.add(run.tag);
    this.changed = true;
  }

  /** The number of a party, a list of members in order. */
  private partyOf(members: string[]): number {
    const key = members.join("\n");
    const at = this.book.parties.findIndex((p) => p.join("\n") === key);
    return at < 0 ? this.book.parties.push(members) - 1 : at;
  }

  /** A run begins from the moments it can be, with the squares they all share. */
  private begin(tag: string, can: [Run, number][], gap: Gap): Run {
    const sets = can.map(([r, frame]) => this.walked(r, frame));
    const all = sets.length ? [...sets[0]].filter((m) => sets.every((s) => s.has(m))) : [];
    const one = sets.findIndex((s) => s.size === all.length);
    const unsure = sets.some((s) => s.size !== all.length) ? 2 : 0;
    const now: Run = {
      tag,
      play: can.length && !isOlder(can[0][0]) ? can[0][0].play : tag,
      from: one >= 0 ? [can[one][0].tag, can[one][1]] : null,
      base: one >= 0 ? [] : pairs(all),
      marks: [],
      skip: 0,
      last: [this.frame, 0, 0],
      gap: (gap || unsure || Math.max(0, ...can.map(([r]) => r.gap))) as Gap,
    };
    this.add(now);
    this.now = now;
    this.next = null;
    this.known = new Set(all);
    this.tidy();
    return now;
  }

  /** Every square walked up to a frame of a run, each with its party. */
  private walked(r: Run, upTo: number): Set<number> {
    const out = new Set<number>();
    for (let at: Run | undefined = r, end = upTo; at; end = at.from?.[1] ?? 0, at = at.from ? this.runs.get(at.from[0]) : undefined) {
      for (let i = 0; i < at.marks.length && at.marks[i] <= end; i += 3) out.add(markOf(at.marks[i + 1], at.marks[i + 2]));
      for (let i = 0; i < at.base.length; i += 2) out.add(markOf(at.base[i], at.base[i + 1]));
    }
    return out;
  }

  /** Writes down a square, if it is new to this party. */
  private mark(now: Run, frame: number, square: number): void {
    const party = this.partyOf(this.party);
    if (this.known.has(markOf(square, party))) return;
    this.known.add(markOf(square, party));
    now.marks.push(frame, square, party);
    this.numbers += 3;
    this.fresh.numbers += 3;
  }

  /** Writes down a moment the game may be saving at. */
  private note(now: Run, frame: number, square: number, key: string): void {
    if (this.noted === `${key} ${now.tag}`) return;
    this.noted = `${key} ${now.tag}`;
    const { book } = this;
    // The newest go last, with all that look the same. One with the same squares says nothing more.
    const same = book.saves.filter((s) => s[0] === key);
    book.saves = [...book.saves.filter((s) => s[0] !== key), ...same];
    const alike = ([, tag, at, here]: Save) => {
      if (here !== square) return false;
      const squares = this.walked(this.runs.get(tag)!, at);
      return squares.size === this.known.size && [...squares].every((q) => this.known.has(q));
    };
    if (!same.some(alike)) {
      const save: Save = [key, now.tag, frame, square];
      book.saves.push(save);
      this.fresh.saves.push(save);
      this.fresh.numbers += 8;
    }
    const here = book.saves.filter((s) => s[3] === square && this.runs.get(s[1])!.play === now.play);
    if (new Set(here.map((s) => s[0])).size > MAX_SAVES) this.forget([here[0][0]]);
  }

  /** Drops saves by their keys, all that look the same together. */
  private forget(keys: string[]): void {
    const { book, fresh } = this;
    book.saves = book.saves.filter((s) => !keys.includes(s[0]));
    fresh.saves = fresh.saves.filter((s) => !keys.includes(s[0]));
    book.gone = [...new Set([...book.gone, ...keys])].slice(-MAX_GONE);
    fresh.gone.push(...keys);
  }

  /** Keeps the record within its limits: other playthroughs go first, the longest unplayed before the rest; then this one's oldest runs. */
  private tidy(): void {
    const { book, now } = this;
    if (book.runs.length <= MAX_RUNS && this.numbers <= MAX_NUMBERS) return;
    const lastOf = new Map(book.runs.map((r, i) => [r.play, i]));
    const gone = new Set<Run>();
    let numbers = this.numbers;
    const plenty = () => book.runs.length - gone.size <= MAX_RUNS * 0.9 && numbers <= MAX_NUMBERS * 0.9;
    const order = book.runs
      .map((r, i) => ({ r, last: r.play === now!.play ? Infinity : lastOf.get(r.play)!, i }))
      .sort((a, b) => (a.last === b.last ? a.i - b.i : a.last - b.last));
    for (const { r } of order) {
      if (plenty()) break;
      if (r === now || isOlder(r)) continue;
      gone.add(r);
      numbers -= r.marks.length + r.base.length;
    }
    for (const r of book.runs) {
      const from = r.from && this.runs.get(r.from[0]);
      if (gone.has(r) || !from || !gone.has(from)) continue;
      r.base = pairs([...this.walked(from, r.from![1])]);
      r.from = null;
      numbers += r.base.length;
    }
    this.forget(book.saves.filter((s) => gone.has(this.runs.get(s[1])!)).map((s) => s[0]));
    book.runs = book.runs.filter((r) => !gone.has(r));
    for (const r of gone) this.runs.delete(r.tag);
    this.numbers = numbers;
    // What is on the disk no longer goes with this.
    this.begun = false;
  }

  /** What is to be written at a time, by the names of the files; `all` when the page or the host closes. */
  due(ms: number, all = false): [name: string, value: unknown][] {
    if (!this.watching) return this.looks.due(ms);
    if (!this.changed) return [];
    const { book, fresh, wholeAt } = this;
    const [name, latest] = filesOf(this.n);
    const long = all || ms - wholeAt.ms >= WHOLE_EVERY || Math.abs(this.frame - wholeAt.frame) >= WHOLE_FRAMES;
    this.changed = false;
    if (this.begun && !(fresh.numbers > PART && long)) return [[latest, this.latest()]];
    this.wholeAt = { ms, frame: this.frame };
    book.serial++;
    book.after = book.stamp;
    book.stamp = `${book.serial} ${book.runs.at(-1)?.tag ?? ""}`;
    // At the start of a session the second file keeps what it had, until that is read back from the whole: that may not land.
    const more = [...this.touched].reduce((sum, tag) => sum + 20 + (this.runs.get(tag)?.marks.length ?? 0), 0);
    if (this.begun || more > PART) this.wrote();
    this.begun = true;
    return [
      [name, book],
      [latest, this.latest()],
    ];
  }

  /** The whole on the disk has everything there is now. */
  private wrote(): void {
    this.disk = new Map(this.book.runs.map((r) => [r.tag, r.marks.length / 3]));
    this.touched.clear();
    this.fresh = { saves: [], gone: [], numbers: 0 };
  }

  /** What is new since the whole was written. */
  private latest(): Book {
    const { book, fresh } = this;
    const runs = [...this.touched].flatMap((tag) => {
      const r = this.runs.get(tag);
      const skip = this.disk.get(tag);
      if (!r) return [];
      return [skip === undefined ? r : { ...r, base: [], skip, marks: r.marks.slice(skip * 3) }];
    });
    return { ...book, runs, saves: fresh.saves, gone: fresh.gone.slice(-MAX_GONE) };
  }
}

/** Whether steps may be missing between the last thing noted of a run and a later moment of it. */
function stepsMissing([, was, from]: Run["last"], clock: number, to: number): boolean {
  const far = from >> 8 === to >> 8 ? Math.abs((from & 15) - (to & 15)) + Math.abs(((from >> 4) & 15) - ((to >> 4) & 15)) : 2;
  return !(clock - was <= 1 && far <= clock - was);
}
