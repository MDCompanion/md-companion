// Shadowrun's runs: the run on offer or taken (a card and a mark on the map), a guide to the
// taxi, and a log of the runs taken with nuyen and karma over time. Pure.
//
// Measured with the route follower (bot/), by buttons only, from the saved position on the first
// street:
//   $FFFBEC  the run record (bot/follow.ts): word type ($FFFF none, 0 a ghoul hunt, 1 an escort,
//            2 a delivery), district and place to collect from (+2, +3), district and place to
//            deliver to (+5, +6), pay (word +8). Written while the fixer names the pay; turning it
//            down sets the type to $FFFF at once (the rest stays); taking it leaves it as it is;
//            being paid sets the type to $FFFF again.
//   $FFFC1C  1 from the moment the package (or the client) is collected until the run ends, else
//            0: seen on a delivery and on an escort.
// "Taken" is therefore told by the companion, not read: a record that is still there once the
// player character has left the area it was offered in (or holds the package).
// The places' numbers are the ways in's kinds less $C0 and the districts' are their streets' area
// numbers, so names.ts names both and the map's mark is the way in of that kind.

import { districtName, placeName } from "./names.ts";

/** The districts' streets (their area numbers are the districts' numbers). */
const TAXI_STREETS = [0, 1, 2, 3, 4, 5, 6];

export const RUN = 0xfbec;
export const RUN_NONE = 0xffff;
export const CARRYING = 0xfc1c;

export interface RunRecord {
  type: number;
  fromDistrict: number;
  fromPlace: number;
  toDistrict: number;
  toPlace: number;
  pay: number;
}

/** The run record, or null when it holds none. */
export function readRun(ram: Uint8Array): RunRecord | null {
  if (ram.length < 0x10000) return null;
  const type = (ram[RUN] << 8) | ram[RUN + 1];
  if (type === RUN_NONE) return null;
  return {
    type,
    fromDistrict: ram[RUN + 2],
    fromPlace: ram[RUN + 3],
    toDistrict: ram[RUN + 5],
    toPlace: ram[RUN + 6],
    pay: (ram[RUN + 8] << 8) | ram[RUN + 9],
  };
}

export const RUN_TYPES = ["Ghoul hunt", "Escort", "Delivery"];

export function runTypeName(type: number): string {
  return RUN_TYPES[type] ?? `Run of type ${type}`;
}

export interface RunPlace {
  district: number;
  place: number;
  /** As the game names them; "" when it gives none. */
  name: string;
  districtName: string;
}

export interface RunView {
  on: boolean;
  type: string;
  /** "offered": in the record but not yet known to be taken; "taken"; "carrying": collected. */
  stage: "offered" | "taken" | "carrying";
  from: RunPlace;
  to: RunPlace;
  pay: number;
  /** The place to go next: `to` once collected, else `from`. */
  next: "from" | "to";
  /** True when the next place is in the district whose street is on show. */
  nextHere: boolean;
  /** True on a district's street (not in a building): another district's place means a taxi. */
  street: boolean;
  /** The area on show (-1 for none). */
  area: number;
}

export const NO_RUN: RunView = {
  on: false,
  type: "",
  stage: "offered",
  from: { district: -1, place: -1, name: "", districtName: "" },
  to: { district: -1, place: -1, name: "", districtName: "" },
  pay: 0,
  next: "from",
  nextHere: false,
  street: false,
  area: -1,
};

function runPlace(rom: Uint8Array, district: number, place: number): RunPlace {
  return {
    district,
    place,
    name: placeName(rom, district, place) || `place ${place}`,
    districtName: districtName(rom, district) || `district ${district}`,
  };
}

/** The card's view of `run` (null for none); `taken` from the log; `area` the area on show. */
export function runView(rom: Uint8Array, ram: Uint8Array, run: RunRecord | null, taken: boolean, area: number): RunView {
  if (!run) return NO_RUN;
  const carrying = ram[CARRYING] === 1;
  const next = carrying ? "to" : "from";
  const view: RunView = {
    on: true,
    type: runTypeName(run.type),
    stage: carrying ? "carrying" : taken ? "taken" : "offered",
    from: runPlace(rom, run.fromDistrict, run.fromPlace),
    to: runPlace(rom, run.toDistrict, run.toPlace),
    pay: run.pay,
    next,
    nextHere: false,
    street: TAXI_STREETS.includes(area),
    area,
  };
  view.nextHere = view[next].district === area;
  return view;
}

/** The card's lines (two, or one with no run or when `short`), in our own words. Pure. */
export function runLines(v: RunView, short = false): string[] {
  if (!v.on) return [short ? "No run taken." : "No run taken. A fixer gives them (in Redmond, the Jump House)."];
  const same = v.from.district === v.to.district;
  const where =
    same && v.from.district === v.area
      ? `${v.from.name} to ${v.to.name}`
      : same
        ? `${v.from.name} to ${v.to.name} (${v.to.districtName})`
        : `${v.from.name} (${v.from.districtName}) to ${v.to.name} (${v.to.districtName})`;
  const stage =
    v.stage === "offered"
      ? "On offer, or just taken"
      : v.stage === "taken"
        ? "Taken"
        : v.type === "Escort"
          ? "Client with you"
          : "Package in hand";
  const next = v[v.next];
  const go = v.nextHere ? "green on the map" : v.street ? `in ${next.districtName}: take a taxi` : `in ${next.districtName}`;
  if (short) {
    const verbs =
      v.type === "Delivery"
        ? ["collect", "deliver"]
        : v.type === "Escort"
          ? ["meet the client", "take them there"]
          : ["go to the first", "then the second"];
    return [`${v.type}, ${v.pay} nuyen: ${where}. Now ${verbs[v.next === "from" ? 0 : 1]} (${go}).`];
  }
  return [`${v.type}, ${v.pay} nuyen: ${where}.`, `${stage}. Next: ${next.name} (${go}).`];
}

// The taxi. The city map steps through the districts in this order (bot/route.ts, TAXI_ORDER);
// fares are those paid on the opening route's ride to each.

export const TAXI_ORDER = [2, 5, 0, 3, 1, 6, 4];
export const REDMOND = 2;
export const SALISH = 6;
/** Fare paid on the ride to each district on the opening route, by its street's area. */
export const FARES: Record<number, number> = { 5: 20, 0: 20, 3: 20, 1: 40, 4: 75 };
export const DISTRICT_NOTES: Record<number, string> = {
  2: "The start. The Jump House's fixer gives small runs; the motel holds your brother's things (250).",
  5: "The first ride from Redmond: shops for weapons, cyberware and magic.",
  0: "Roscoe the fixer; the hospital the fallen are brought to from Puyallup.",
  3: "Clubs and corporate offices.",
  1: "Dangerous: people shoot near the terminal.",
  6: "The AmerIndian lands: the cabbie wants a visa first.",
  4: "The cabbie asks before he goes there; say yes.",
};

export interface TaxiStop {
  area: number;
  name: string;
  /** "here", "yes" (rides there now), "visa", or "later" (no taxi from Redmond yet). */
  ride: "here" | "yes" | "visa" | "later";
  fare: number | null;
  /** Visited in this record (the map has seen its street). */
  visited: boolean;
  note: string;
  /** The places behind its ways in, as the game names them. */
  places: string[];
}

export interface TaxiView {
  /** The district on show, or -1 inside a building or before a game. */
  here: number;
  /** The taxi will not come yet (still in Redmond with the back rent unpaid, as far as is known). */
  waiting: boolean;
  stops: TaxiStop[];
}

const placeLists = new WeakMap<Uint8Array, string[][]>();

/** Every district's places, by street area. */
export function districtPlaces(rom: Uint8Array): string[][] {
  let got = placeLists.get(rom);
  if (!got) {
    got = [];
    for (let d = 0; d < TAXI_ORDER.length; d++) {
      const names: string[] = [];
      for (let n = 0; n <= 0x1e; n++) {
        const name = placeName(rom, d, n);
        if (name && !names.includes(name)) names.push(name);
      }
      got.push(names);
    }
    placeLists.set(rom, got);
  }
  return got;
}

/**
 * The taxi guide: each district in the city map's order. `visited` holds the district streets
 * the map has seen. Use the current back rent and visa flags. With only an exploration
 * record to hand, fall back to districts reached previously.
 */
export function taxiView(rom: Uint8Array, area: number, visited: (area: number) => boolean, ram?: Uint8Array): TaxiView {
  const places = districtPlaces(rom);
  const here = TAXI_ORDER.includes(area) ? area : -1;
  const waiting = ram ? !(ram[0xfc21] & 1) : !TAXI_ORDER.some((d) => d !== REDMOND && visited(d));
  const stops = TAXI_ORDER.map(
    (d): TaxiStop => ({
      area: d,
      name: districtName(rom, d) || `District ${d}`,
      ride: d === here ? "here" : d === SALISH && (ram ? !(ram[0xfc25] & 2) : !visited(SALISH)) ? "visa" : waiting ? "later" : "yes",
      fare: FARES[d] ?? null,
      visited: visited(d),
      note: DISTRICT_NOTES[d] ?? "",
      places: places[d] ?? [],
    }),
  );
  return { here, waiting, stops };
}

export interface LoggedRun {
  /** Milliseconds since 1970 when it was taken. */
  at: number;
  type: string;
  /** Where it was offered (the area's name on the map: the fixer's place). */
  where: string;
  from: string;
  to: string;
  pay: number;
  /** "open" while under way; "paid"; "unpaid" when the record ended with no nuyen gained. */
  outcome: "open" | "paid" | "unpaid";
  /** The record's bytes, to know it again after a restart. */
  key: string;
}

export interface MoneySample {
  at: number;
  nuyen: number;
  karma: number;
}

export interface LogRecord {
  runs: LoggedRun[];
  money: MoneySample[];
}

export interface LogView {
  runs: LoggedRun[];
  money: MoneySample[];
  taken: number;
  paid: number;
  /** Nuyen from paid runs. */
  earned: number;
  /** The place whose runs paid most on average, with that average; "" before any. */
  best: string;
  bestPay: number;
}

const KEEP_RUNS = 300;
const KEEP_SAMPLES = 1000;
const VIEW_RUNS = 40;
const VIEW_SAMPLES = 120;
/** Observations after a run ends in which its pay may still arrive. */
const GRACE = 40;

function keyOf(run: RunRecord): string {
  return [run.type, run.fromDistrict, run.fromPlace, run.toDistrict, run.toPlace, run.pay].join(".");
}

/** Every `n`-th sample so that at most `most` are left, the last always kept. */
export function thin<T>(list: T[], most: number): T[] {
  if (list.length <= most) return list;
  const step = list.length / most;
  const out: T[] = [];
  for (let i = 0; i < most - 1; i++) out.push(list[Math.floor(i * step)]);
  out.push(list[list.length - 1]);
  return out;
}

/**
 * Follows the run record and the money from one snapshot to the next. `kept` is what `record()`
 * gave in an earlier session. One record for the game (as the map's seen record).
 */
export class RunLog {
  runs: LoggedRun[] = [];
  money: MoneySample[] = [];
  version = 0;
  private readonly now: () => number;
  private pending: { key: string; run: RunRecord; area: number; taken: boolean; nuyen: number; where: string } | null = null;
  private ended: { entry: LoggedRun; nuyen: number; left: number } | null = null;
  /** True until the first snapshot with money: a run left open by an earlier session is settled then. */
  private first = true;

  constructor(kept?: unknown, now: () => number = Date.now) {
    this.now = now;
    const k = kept as Partial<LogRecord> | null | undefined;
    if (k && Array.isArray(k.runs)) this.runs = k.runs.filter((r) => r && typeof r.key === "string").slice(-KEEP_RUNS);
    if (k && Array.isArray(k.money)) this.money = k.money.filter((m) => m && typeof m.nuyen === "number").slice(-KEEP_SAMPLES);
  }

  record(): LogRecord {
    return { runs: this.runs, money: this.money };
  }

  forget(): void {
    this.runs = [];
    this.money = [];
    this.pending = null;
    this.ended = null;
    this.version++;
  }

  /** Whether the run in the record now is known to be taken. */
  get taken(): boolean {
    return !!this.pending?.taken;
  }

  /**
   * One snapshot: `run` from readRun, `area` the area's number, `where` the area's name on the
   * map, nuyen and karma from the status (null before a game is under way), the names from the ROM.
   */
  observe(
    ram: Uint8Array,
    run: RunRecord | null,
    area: number,
    where: string,
    money: { nuyen: number; karma: number } | null,
    rom: Uint8Array,
  ): void {
    if (!money) return;
    const key = run ? keyOf(run) : "";
    if (this.first) {
      this.first = false;
      // Open when the app last closed, and not in the game's record now (a save from before it, or it ended meanwhile).
      const open = this.runs[this.runs.length - 1];
      if (open?.outcome === "open" && open.key !== key) {
        open.outcome = "unpaid";
        this.version++;
      }
    }
    const last = this.money[this.money.length - 1];
    if (!last || last.nuyen !== money.nuyen || last.karma !== money.karma) {
      this.money.push({ at: this.now(), nuyen: money.nuyen, karma: money.karma });
      if (this.money.length > KEEP_SAMPLES) this.money.splice(0, this.money.length - KEEP_SAMPLES);
      this.version++;
    }
    // Pay that comes a moment after the record ended: a rise of at least the run's pay (not loot or a sale).
    if (this.ended) {
      if (money.nuyen - this.ended.nuyen >= this.ended.entry.pay && this.ended.entry.outcome === "unpaid") {
        this.ended.entry.outcome = "paid";
        this.version++;
        this.ended = null;
      } else if (--this.ended.left <= 0) this.ended = null;
    }
    if (this.pending && this.pending.key !== key) {
      const p = this.pending;
      this.pending = null;
      if (p.taken) {
        const entry = [...this.runs].reverse().find((r) => r.key === p.key && r.outcome === "open");
        if (entry) {
          entry.outcome = money.nuyen - p.nuyen >= p.run.pay ? "paid" : "unpaid";
          if (entry.outcome === "unpaid") this.ended = { entry, nuyen: money.nuyen, left: GRACE };
          this.version++;
        }
      }
    }
    if (run && !this.pending) {
      // A run still open in the record from an earlier session is the same run, already taken.
      const open = this.runs.length && this.runs[this.runs.length - 1].key === key && this.runs[this.runs.length - 1].outcome === "open";
      this.pending = { key, run, area, taken: !!open, nuyen: money.nuyen, where };
    }
    if (run && this.pending) {
      const p = this.pending;
      if (!p.taken && (area !== p.area || ram[CARRYING] === 1)) {
        p.taken = true;
        const name = (d: number, n: number) => `${placeName(rom, d, n) || `place ${n}`} (${districtName(rom, d) || `district ${d}`})`;
        this.runs.push({
          at: this.now(),
          type: runTypeName(run.type),
          where: p.where || where || "",
          from: name(run.fromDistrict, run.fromPlace),
          to: name(run.toDistrict, run.toPlace),
          pay: run.pay,
          outcome: "open",
          key,
        });
        if (this.runs.length > KEEP_RUNS) this.runs.splice(0, this.runs.length - KEEP_RUNS);
        this.version++;
      }
      p.nuyen = money.nuyen;
    }
  }

  view(): LogView {
    const paid = this.runs.filter((r) => r.outcome === "paid");
    const by = new Map<string, { sum: number; n: number }>();
    for (const r of paid) {
      const k = r.where || "a fixer";
      const b = by.get(k) ?? { sum: 0, n: 0 };
      b.sum += r.pay;
      b.n++;
      by.set(k, b);
    }
    let best = "";
    let bestAverage = 0;
    for (const [k, b] of by) {
      if (b.sum / b.n > bestAverage) {
        best = k;
        bestAverage = b.sum / b.n;
      }
    }
    const bestPay = Math.round(bestAverage);
    return {
      runs: this.runs.slice(-VIEW_RUNS).reverse(),
      money: thin(this.money, VIEW_SAMPLES),
      taken: this.runs.length,
      paid: paid.length,
      earned: paid.reduce((s, r) => s + r.pay, 0),
      best,
      bestPay,
    };
  }
}
