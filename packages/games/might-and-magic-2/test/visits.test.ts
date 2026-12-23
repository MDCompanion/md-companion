// Which squares count as walked for "Full layout" (visits.ts): only the ones the party on screen has
// certainly walked, through the title's demonstration, saved states on different ways, a move made at
// once after a load, a console reset, a record at its limits and a record file that cannot be read.
// A made-up game that keeps the words the measured one keeps (the clock, the frame counter, the word
// of the last move, the main menu's $FF); its work RAM is the test's own. No ROM is needed.

import { test } from "node:test";
import assert from "node:assert/strict";
import { panelSetup } from "../../../standalone/pagehost.ts";
import { PARTY } from "../panels.ts";
import { openCompanion } from "../views.ts";

const FILE = "visits.json";
const TABLE = 0x9514e;
/** A made-up ROM: two areas with every side open, told apart by one side of every square. */
const ROM = new Uint8Array(TABLE + 60 * 256);
ROM.fill(1, TABLE, TABLE + 256);
ROM.fill(4, TABLE + 17 * 256, TABLE + 18 * 256);

const INN = 0x03;
const DEMO = ["Anna", "Boris", "Cleo", "Dirk", "Edda", "Finn", "Gwen", "Hugo"];

type Store = Record<string, Uint8Array>;
type State = { game: string; tag: string };

/** The made-up game with its page: squares are numbers, y * 16 + x. */
class Play {
  day = 5;
  time = 10;
  square = INN;
  area = 0;
  counter = 1000;
  move = 900;
  box = false;
  names = ["Anna"];
  demo = false;
  menu = false;
  flag = 0;
  store: Store;
  tag: string;
  told = 0;
  private logic!: ReturnType<typeof openCompanion>;
  private view: ReturnType<ReturnType<typeof openCompanion>["observe"]> | null = null;
  constructor(store: Store, tag: string) {
    this.store = store;
    this.tag = tag;
  }
  /** Opens the page: the app started, under a session's name. */
  static async open(store: Store, tag: string): Promise<Play> {
    const p = new Play(store, tag);
    await p.page();
    return p;
  }
  async page(): Promise<void> {
    const store = this.store;
    const setup = await panelSetup(
      {
        keys: async () => Object.keys(store),
        get: async (k: string) => store[k] ?? null,
        set: async (k: string, bytes: Uint8Array) => void (store[k] = bytes),
        unreadable: () => void this.told++,
      },
      ROM,
    );
    this.logic = openCompanion(setup, () => 0);
    this.logic.act({ kind: "set", settings: { layout: true } });
    this.event("campaign", this.tag);
  }
  private event(kind: string, id = "") {
    this.logic.event({ frame: 0, kind, fields: { id }, data: new Uint8Array(0) });
  }
  private ram(): Uint8Array {
    const r = new Uint8Array(0x10000);
    const put = (at: number, value: number, bytes: number) => {
      for (let i = 0; i < bytes; i++) r[at + i] = Math.floor(value / 256 ** (bytes - 1 - i)) & 255;
    };
    r[0xf3a2] = this.menu ? 255 : this.area;
    r[0xf3a4] = this.menu ? 255 : this.square % 16;
    r[0xf3a6] = this.menu ? 255 : this.square >> 4;
    r[0xf3b4] = "N".charCodeAt(0);
    r[0x3d04] = this.box ? 0x80 : 0;
    r.set(ROM.subarray(TABLE + this.area * 256, TABLE + this.area * 256 + 256), 0xf422);
    put(0xfdce, this.time, 2);
    put(0xfea4, 9, 2);
    put(0xfe7c + 18, this.day, 2);
    put(0xfe90 + 18, 900, 2);
    put(0xfec0, this.flag, 2);
    put(0xcb9a, this.counter, 4);
    put(0xed74, this.move, 4);
    (this.demo ? DEMO : this.names).forEach((name, i) => {
      const at = PARTY + i * 0x86;
      r[at] = name.length;
      for (let k = 0; k < name.length; k++) r[at + 1 + k] = name.charCodeAt(k);
      r[at + 0x0f] = this.demo ? 0 : i;
    });
    return r;
  }
  look(): number[] {
    this.view = this.logic.observe(this.ram());
    return this.walked();
  }
  walked(): number[] {
    return [...this.view!.layout.visited].flatMap((c, i) => (c === "1" ? [i] : []));
  }
  get record(): string {
    return this.view!.layout.record;
  }
  /** Steps through squares, each next to the one before; the last-move word follows the step, as in the game. */
  walk(...squares: number[]): void {
    for (const s of squares) {
      this.square = s;
      this.counter += 8;
      if (!this.demo && ++this.time > 255) {
        this.time = 0;
        this.day++;
      }
      this.look();
      this.counter += 14;
      this.move = this.counter;
      this.counter += 4;
      this.look();
      this.counter += 12;
      this.look();
    }
  }
  /** A step with a single look at it, for the long walks. */
  pace(square: number): void {
    this.square = square;
    if (++this.time > 255) {
      this.time = 0;
      this.day++;
    }
    this.counter += 34;
    this.move = this.counter - 20;
    this.look();
  }
  turn(): void {
    this.counter += 30;
    this.move = this.counter;
    this.look();
    this.counter += 50;
    this.look();
  }
  sign(): void {
    this.box = true;
    this.counter += 60;
    this.look();
    this.box = false;
    this.counter += 60;
    this.look();
  }
  private fields = () => {
    const { day, time, square, area, counter, move, box, names, demo, menu, flag } = this;
    return { day, time, square, area, counter, move, box, names, demo, menu, flag };
  };
  state(): State {
    return { game: JSON.stringify(this.fields()), tag: this.tag };
  }
  /** Loads a saved state; `at` is what happens before the page's first look at it. */
  load(s: State, at = () => {}): number[] {
    Object.assign(this, JSON.parse(s.game));
    this.tag = s.tag;
    this.event("jump");
    this.event("campaign", s.tag);
    this.counter += 4;
    at();
    return this.look();
  }
  /** The title and its menu: the counter starts again, the calendar stays in work RAM after play. */
  title(): void {
    this.menu = true;
    this.counter = 10;
    this.move = 0;
    this.look();
  }
  demonstration(...squares: number[]): void {
    this.title();
    this.menu = false;
    this.demo = true;
    this.square = INN;
    this.counter = 5000;
    this.look();
    this.walk(...squares);
    // It stops at a door with a message, on the clock the last save was made at.
    this.sign();
    this.demo = false;
    this.title();
  }
  /** Begins from the cartridge: an inn's save (a state's game taken at the inn) or, without one, a new game. */
  start(save?: State): number[] {
    this.title();
    const at = save ? JSON.parse(save.game) : { day: 1, time: 1, square: INN, area: 0, names: ["Anna"], flag: 0 };
    Object.assign(this, { day: at.day, time: at.time, square: at.square, area: at.area, names: at.names, flag: at.flag });
    this.menu = false;
    this.counter = 1200;
    this.move = 402;
    return this.look();
  }
}
const settle = () => new Promise((done) => setTimeout(done, 0));
/** The app closed and opened again. */
async function restart(p: Play, tag: string): Promise<Play> {
  await settle();
  return Play.open(p.store, tag);
}

test("the title's demonstration is nobody's walk, with an empty calendar or the last game's", async () => {
  const p = await Play.open({}, "a");
  p.start();
  p.walk(4, 5, 4, INN);
  p.sign();
  const save = p.state();
  const mine = [3, 4, 5];
  // The main menu, left alone: the demonstration walks with the calendar of the play before it.
  p.demonstration(19, 35, 51);
  assert.deepEqual(p.start(save), mine, "the inn's save after it, in the same session");
  const next = await restart(p, "b");
  Object.assign(next, { day: 0, time: 0 });
  next.demonstration(19, 35, 51);
  assert.deepEqual(next.start(save), mine, "and in the next one, where nothing was played before it");
  next.walk(4, 20, 4, INN);
  next.sign();
  const later = next.state();
  const third = await restart(next, "c");
  assert.deepEqual(third.start(later), [3, 4, 5, 20], "after signing at the inn");
  third.demonstration(19, 35);
  assert.deepEqual(third.start(), [3], "a new game has walked nowhere");
});

test("saved states on two ways each show their own, back and forth, after a restart and after a reset", async () => {
  let p = await Play.open({}, "a");
  p.start();
  p.walk(4, 5);
  const s0 = p.state();
  p.walk(21, 37, 53);
  p.turn();
  const a = p.state();
  p.load(s0);
  p.walk(6, 7, 23, 39, 55);
  const b = p.state();
  const ways = () => {
    for (let k = 0; k < 2; k++) {
      assert.deepEqual(p.load(a), [3, 4, 5, 21, 37, 53]);
      assert.deepEqual(p.load(b), [3, 4, 5, 6, 7, 23, 39, 55]);
      assert.deepEqual(p.load(s0), [3, 4, 5]);
    }
  };
  ways();
  p = await restart(p, "b");
  ways();
  // The console's reset and a new game: the session keeps its name.
  p.start();
  p.walk(19, 35, 51, 67, 83, 99);
  const second = p.state();
  ways();
  assert.deepEqual(p.load(second), [3, 19, 35, 51, 67, 83, 99]);
});

test("two ways that meet on one square after as many steps: each its own, or what both share when nothing tells them apart", async () => {
  const p = await Play.open({}, "a");
  p.start();
  const s0 = p.state();
  p.walk(4, 20);
  p.counter += 5;
  p.look();
  const a = p.state();
  p.load(s0);
  p.turn();
  p.walk(19, 20);
  const b = p.state();
  assert.deepEqual(p.load(a), [3, 4, 20]);
  assert.deepEqual(p.load(b), [3, 19, 20]);
  p.load(s0, () => (p.counter -= 4));
  p.walk(19, 20);
  const same = p.state();
  assert.deepEqual(p.load(same), [3, 20], "the same clock, square and last move as the first way: neither 4 nor 19");
});

test("a move made at once after a load leaves no square of the way left", async () => {
  let p = await Play.open({}, "a");
  p.start();
  p.walk(4, 5);
  const s0 = p.state();
  p.walk(6, 7);
  const long = p.state();
  const step = (late: number) => () => {
    p.square = 21;
    p.time++;
    p.counter += late;
    // The last-move word follows some 14 frames after the step.
    if (late >= 14) p.move = p.counter - late + 14;
  };
  for (let session = 0; session < 2; session++) {
    for (const late of [0, 4, 12, 16, 24]) {
      p.load(long);
      assert.deepEqual(p.load(s0, step(late)), [3, 4, 5, 21], `first look ${late} frames after the step`);
    }
    assert.deepEqual(p.load(long), [3, 4, 5, 6, 7]);
    p = await restart(p, "b");
  }
});

test("a state nobody saw being made, and a save from elsewhere, show no squares but the party's own", async () => {
  const p = await Play.open({}, "a");
  p.start();
  p.walk(4, 5, 4, INN);
  p.sign();
  const s = p.state();
  assert.deepEqual(p.load({ ...s, tag: "elsewhere" }), [3]);
  const other = JSON.stringify({ ...JSON.parse(s.game), flag: 7 });
  assert.deepEqual(p.start({ ...s, game: other }), [3], "the same clock and names, another story");
});

test("a new game has walked nowhere, although every new game begins with the same moment", async () => {
  const p = await Play.open({}, "a");
  p.start();
  p.sign();
  const first = p.state();
  // The next one begins in another place, at the same clock, and comes to the first one's town later.
  p.start({ ...first, game: JSON.stringify({ ...JSON.parse(first.game), area: 17 }) });
  p.area = 0;
  p.walk(99);
  assert.deepEqual(p.walked(), [99]);
});

/** Steps and turns on the spot until the oldest are dropped from the record. */
const turns = (p: Play, n: number) => {
  for (let k = 0; k < n; k++) {
    p.counter += 34;
    p.move = p.counter - 20;
    p.look();
  }
};

test("a state whose own moment was pushed out shows none of another way's squares, however alike the two ways are", async () => {
  const p = await Play.open({}, "a");
  p.start();
  p.walk(4, 20);
  const fork = p.state();
  // From square 20 to 37 in two steps: over 21, and then, as often again and some frames slower, over 36.
  const half: State[] = [];
  const way = (over: number, slower: number, slowerThen = slower) => {
    p.load(fork, () => (p.counter -= 4));
    p.counter += slower;
    p.walk(over);
    half.push(p.state());
    p.counter += slowerThen;
    p.walk(37);
  };
  way(21, 0);
  const end = p.move;
  const first = p.state();
  const at = (more: object): State => ({ tag: "a", game: JSON.stringify({ ...JSON.parse(first.game), ...more }) });
  // The state as made at once, later, and in the first frames after the step, with the last-move word still the step's before.
  const made = [first, at({ counter: end + 20 }), at({ counter: end + 80 }), at({ counter: end - 6, move: end - 38 })];
  const seconds: State[] = [];
  const count = () => {
    const { stretches } = JSON.parse(new TextDecoder().decode(p.store[FILE])) as { stretches: { moves: number[] }[] };
    return stretches.map((s) => s.moves.length / 4);
  };
  await settle();
  const older = count().length;
  for (const slower of [0, 1, 3, 8, 20]) {
    way(36, slower);
    seconds.push(p.state());
    // A turn on the spot fits the state before it as well.
    p.turn();
  }
  way(36, 0, 5);
  seconds.push(p.state());
  await settle();
  const later = count().slice(older);
  const ask = async (s: State, at?: () => (p: Play) => void) => {
    const q = await Play.open({ ...p.store }, "b");
    return q.load(s, () => at?.()(q));
  };
  for (const a of made) assert.ok(!(await ask(a)).includes(36), "while both ways are kept");
  turns(p, 4000 - later.reduce((n, m) => n + m, 0));
  await settle();
  assert.ok(
    count()
      .slice(0, older)
      .every((n) => n === 0),
    "the first way's moments are gone",
  );
  assert.ok(
    count()
      .slice(older, older + later.length)
      .every((n) => n > 0),
    "the second way's are kept",
  );
  const stepped = () => (q: Play) => {
    q.square = 38;
    q.time++;
  };
  for (const [k, a] of made.entries()) {
    assert.ok(!(await ask(a)).includes(36), `the first way's state ${k + 1}`);
    assert.ok(!(await ask(a, stepped)).includes(36), `the first way's state ${k + 1} and a step at once`);
  }
  assert.ok(
    !(await ask(half[0], () => (q) => void ((q.square = 37), q.time++))).includes(36),
    "a state on the first way, and a step at once",
  );
  // The second way's own, but where not one word of the game tells it from a moment that is gone.
  for (const [k, b] of seconds.entries()) assert.deepEqual(await ask(b), k ? [3, 4, 20, 36, 37] : [37], `the second way's state ${k + 1}`);
  assert.deepEqual(await ask(fork), [3, 4, 20], "the state both began from, still known by the way kept");
  assert.ok(!p.load(made[1]).includes(36), "and in the same session");
});

test("after moments were pushed out, a kept state is still known with a direction held, and a late first look shows too little", async () => {
  const p = await Play.open({}, "a");
  p.start();
  p.walk(4, 5);
  const early = p.state();
  turns(p, 4100);
  p.walk(6, 7);
  const kept = p.state();
  const step = (late: number) => () => {
    p.square = 23;
    p.time++;
    p.counter += late;
    if (late >= 14) p.move = p.counter - late + 14;
  };
  for (const late of [0, 4, 8, 12])
    assert.deepEqual(p.load(kept, step(late)), [3, 4, 5, 6, 7, 23], `first look ${late} frames after the step`);
  // From here the last-move word is the new step's: nothing ties the look to the state for certain.
  assert.deepEqual(p.load(kept, step(16)), [23]);
  assert.deepEqual(p.load(kept), [3, 4, 5, 6, 7], "and the state itself again");
  assert.deepEqual(p.load(early), [5], "one whose moment is gone");
});

test("a state from before the record, in a session played on since, is not taken for a near moment of another way", async () => {
  const older = await Play.open({}, "a");
  older.start();
  older.walk(4, 20);
  const fork = older.state();
  older.walk(21, 37);
  const a = older.state();
  const p = await Play.open({}, "b");
  assert.deepEqual(p.load(fork), [20]);
  for (const s of [36, 37]) {
    p.counter += 3;
    p.walk(s);
  }
  assert.deepEqual(p.load(a), [37]);
});

test("a state two games fit equally well shows only what both walked", async () => {
  const p = await Play.open({}, "a");
  const ends: State[] = [];
  for (const way of [
    [4, 20, 21],
    [19, 20, 21],
  ]) {
    // The console's reset and a new game, under one session name, at the same pace.
    p.start();
    p.walk(...way);
    ends.push(p.state());
  }
  assert.equal(ends[0].game, ends[1].game, "nothing in the game tells the two apart");
  for (const q of [p, await restart(p, "b")]) assert.deepEqual(q.load(ends[0]), [3, 20, 21]);
});

test("an inn's save nobody saw made is not taken for a box another game had open on another square", async () => {
  const p = await Play.open({}, "a");
  p.start();
  p.walk(4, 20);
  p.flag = 3;
  p.sign();
  const box = JSON.parse(p.state().game);
  const next = await restart(p, "b");
  assert.deepEqual(next.start({ tag: "", game: JSON.stringify({ ...box, square: INN }) }), [3]);
  assert.deepEqual(next.start({ tag: "", game: JSON.stringify(box) }), [3, 4, 20], "on that square it is that save");
});

test("the limits: the party in play keeps its inn's save and newest states, older playthroughs go first", async () => {
  const p = await Play.open({}, "a");
  p.start();
  p.walk(4, 5, 4, INN);
  p.flag = 1;
  p.sign();
  const save = p.state();
  const others: State[] = [];
  for (let k = 0; k < 30; k++) {
    p.start();
    p.walk(4, 20, 4, INN);
    p.flag = 100 + k;
    p.sign();
    others.push(p.state());
  }
  assert.deepEqual(p.start(save), [3, 4, 5], "30 other playthroughs since");
  // Message boxes in the town, none of them the inn's: more than any count of saves kept.
  p.walk(4, 5, 6);
  for (let k = 0; k < 400; k++) {
    p.pace(k % 2 ? 6 : 7);
    p.sign();
  }
  // Then a long walk with rewinds, past every limit.
  for (let k = 0; k < 350; k++) {
    p.pace(k % 2 ? 6 : 22);
    p.load(p.state());
  }
  for (let k = 0; k < 4200; k++) p.pace(k % 2 ? 6 : 22);
  const newest = p.state();
  p.walk(38, 54);
  const kept = JSON.parse(new TextDecoder().decode(p.store[FILE]));
  assert.ok(kept.stretches.length <= 301, `${kept.stretches.length} stretches`);
  assert.ok(p.store[FILE].length < 200_000, `${p.store[FILE].length} bytes`);
  const next = await restart(p, "b");
  assert.deepEqual(next.load(newest), [3, 4, 5, 6, 7, 22]);
  assert.deepEqual(next.start(save), [3, 4, 5], "the inn's save, never signed again");
  assert.deepEqual(next.start(others[0]), [3], "the playthrough unplayed the longest went first");
});

/** The files of an app from before this record: the squares stood on by area, and who played last. */
function earlier(day: number, names: string[], stood: Record<number, number[]>): Store {
  const line = (squares: number[]) => Array.from({ length: 256 }, (_, i) => (squares.includes(i) ? "1" : "0")).join("");
  // What it copied from the game's own Auto-Map was the first town's row in every area.
  const game = line([1, 2, 3, 4, 5, 6]);
  const areas = Object.entries(stood).map(([area, s]) => [area, { stood: line(s), game, walls: "00".repeat(256), notes: [] }]);
  const party = names.map((name) => ({ name, hp: 1, hpMax: 1, condition: "Good", age: 18 }));
  const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));
  return {
    "automap.json": bytes(Object.fromEntries(areas)),
    "lasttime.json": bytes({ at: 1, area: 0, x: 1, y: 0, day, year: 900, party }),
  };
}
const inSave = (day: number, names: string[], area = 0): State => ({
  tag: "",
  game: JSON.stringify({ day, time: 40, square: INN, area, names, flag: 3 }),
});

test("squares from before the record: the ones stood on, not a copy of the game's map, nor what a later game walks", async () => {
  const p = await Play.open(earlier(5, ["Anna", "Cleo"], { 0: [20, 21], 17: [40] }), "a");
  // First a new game, by another party, in the same files.
  p.start({ ...inSave(1, ["Boris"]), game: JSON.stringify({ day: 1, time: 1, square: INN, area: 0, names: ["Boris"], flag: 0 }) });
  p.walk(4, 5, 6);
  assert.deepEqual(p.walked(), [3, 4, 5, 6]);
  assert.match(p.record, /maybe by another party/, "it is told of the squares it does not get");
  const next = await restart(p, "b");
  assert.deepEqual(next.start(inSave(5, ["Anna"])), [3, 20, 21], "the party that played last");
  assert.equal(next.record, "");
  next.area = 17;
  next.walk(41);
  assert.deepEqual(next.walked(), [40, 41], "in the other area only what was stood on there");
  const third = await restart(next, "c");
  assert.deepEqual(third.start(inSave(5, ["Anna"])), [3, 20, 21], "and again from the same save");
  assert.deepEqual(third.start(inSave(6, ["Cleo"])), [3], "once only");
});

test("squares from before the record, when the title's demonstration was the last to walk: nobody's, and said so", async () => {
  const p = await Play.open(earlier(0, DEMO, { 0: [20, 21] }), "a");
  assert.deepEqual(p.start(inSave(5, ["Anna"])), [3]);
  assert.match(p.record, /maybe by another party/);
});

test("a lost record is not a first start: no squares from the automap in its place, and it is said", async () => {
  const store = earlier(5, ["Anna"], { 0: [20, 21] });
  const first = await Play.open(store, "a");
  assert.deepEqual(first.start(inSave(5, ["Anna"])), [3, 20, 21]);
  await settle();
  const last = JSON.parse(new TextDecoder().decode(store["lasttime.json"]));
  assert.deepEqual([last.day, last.party[0].name], [5, "Anna"], "who played last is still in its file");
  for (const damage of [undefined, "{cut"]) {
    const now = { ...store };
    delete now[FILE];
    if (damage) now[FILE] = new TextEncoder().encode(damage);
    const p = await Play.open(now, "b");
    assert.deepEqual(p.start(inSave(5, ["Anna"])), [3]);
    assert.match(p.record, /missing or cannot be read/);
    assert.match(p.record, /visits\.json.*If the file is there, nothing new is remembered/);
    await settle();
    if (damage) assert.equal(new TextDecoder().decode(now[FILE]), damage);
  }
});

test("one inn's save loaded forty times, with a box open each time, is still known", async () => {
  const p = await Play.open({}, "a");
  p.start();
  p.walk(4, 5, 4, INN);
  p.sign();
  const save = p.state();
  for (let k = 0; k < 40; k++) {
    assert.deepEqual(p.start(save), [3, 4, 5], `time ${k + 1}`);
    p.sign();
    p.walk(4, 20);
  }
  const { saves } = JSON.parse(new TextDecoder().decode(p.store[FILE]));
  assert.ok(saves.length <= 2, `written down ${saves.length} times`);
});

test("a record file that cannot be read whole is kept as it is, said so, and never filled from elsewhere", async () => {
  const first = await Play.open({}, "a");
  first.start();
  first.walk(4, 5, 4, INN);
  first.sign();
  const save = first.state();
  await settle();
  const good = new TextDecoder().decode(first.store[FILE]);
  const change = (f: (o: Record<string, never>) => void) => {
    const o = JSON.parse(good);
    f(o);
    return JSON.stringify(o);
  };
  const files: [string, () => string | null, "page" | "panel" | ""][] = [
    ["missing", () => null, ""],
    ["empty", () => "", "page"],
    ["cut short", () => good.slice(0, -9), "page"],
    ["another thing", () => "[1, 2]", "panel"],
    ["nothing in it", () => "null", "panel"],
    ["a later version", () => change((o) => Object.assign(o, { version: 2 })), "panel"],
    ["a field more", () => change((o) => Object.assign(o, { pins: [1] })), "panel"],
    ["squares kept another way", () => change((o) => Object.assign(o.stretches[0], { marks: "packed" })), "panel"],
    ["a square that is not one", () => change((o) => (o.stretches[0] as { marks: number[] }).marks.push(1, 99999, 0)), "panel"],
    ["a stretch from nowhere", () => change((o) => Object.assign(o.stretches[0], { from: [77, 0] })), "panel"],
  ];
  for (const [name, make, told] of files) {
    const body = make();
    const store: Store = { ...first.store };
    delete store[FILE];
    if (body !== null) store[FILE] = new TextEncoder().encode(body);
    const p = await Play.open(store, "b");
    assert.deepEqual(p.start(save), [3], `${name}: no squares of the play before`);
    p.walk(4);
    assert.deepEqual(p.walked(), [3, 4], `${name}: and it goes on`);
    await settle();
    assert.equal(p.told, told === "page" ? 1 : 0, `${name}: the page is told`);
    assert.equal(/kept as it is/.test(p.record), told === "panel", `${name}: the panel says so`);
    if (told === "panel") assert.match(p.record, /visits\.json.*not remembered/, `${name}: and that nothing new is remembered`);
    if (body !== null) assert.equal(new TextDecoder().decode(store[FILE]), body, `${name}: not written over`);
    else assert.ok(store[FILE], "a new one is begun");
  }
  const p = await Play.open(first.store, "b");
  assert.deepEqual(p.start(save), [3, 4, 5], "the good one is read");
  assert.equal(p.record, "");
});
