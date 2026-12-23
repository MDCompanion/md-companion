// The game's own story state: what the tracker reads and logs, when it
// is safe to read, and the objective conditions built on it. Invented memory and invented
// objectives only: items, places and flags are numbers here and mean nothing.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decodeStoryState,
  decodeStored,
  deriveObjectives,
  encodeString,
  encodeWork,
  itemHeld,
  REV01,
  SessionTracker,
  validateObjectives,
  viewObjectives,
  workForEngine,
  type Cond,
  type GameEvent,
  type HookEvent,
  type ObjectiveDef,
  type ObjectiveInput,
  type StorySummary,
  type WorkFile,
} from "../core/index.ts";

interface Mem {
  cls: number;
  items?: Record<number, number>;
  a?: number[];
  b?: number[];
  mirror?: "same" | "zero";
  flags?: Partial<Record<"f1" | "f2" | "f3", number>>;
  landed?: number;
  hold?: number;
  vehicle?: number;
  hours?: number;
  captain?: string;
}
function ram(o: Mem): Uint8Array {
  const r = new Uint8Array(0x10000);
  const w16 = (a: number, v: number) => {
    r[a & 0xffff] = v >> 8;
    r[(a + 1) & 0xffff] = v & 255;
  };
  w16(REV01.locationClass.addr, o.cls);
  r.set([o.hours ?? 0, 1, 1, 0x20], REV01.dateHourBcd.addr & 0xffff);
  r.set(
    [...(o.captain ?? "CAPT")].map((c) => c.charCodeAt(0)),
    REV01.captainName.addr & 0xffff,
  );
  for (let n = 0; n < 17; n++) w16(REV01.specialItems.addr + 2 * n, o.items?.[n] ?? (n === 11 || n === 13 ? 4 : 0));
  const words = new Map<number, number>();
  for (const p of o.a ?? []) words.set(p, (words.get(p) ?? 0x1923) | 0x8000);
  for (const p of o.b ?? []) words.set(p, (words.get(p) ?? 0x1923) | 0x4000);
  for (const [p, v] of words) {
    w16(REV01.places.addr + 2 * p, v);
    if (o.mirror !== "zero") w16(REV01.placesMirror.addr + 2 * p, v);
  }
  r[REV01.storyFlag1.addr & 0xffff] = o.flags?.f1 ?? 0;
  r[REV01.storyFlag2.addr & 0xffff] = o.flags?.f2 ?? 0;
  r[REV01.storyFlag3.addr & 0xffff] = o.flags?.f3 ?? 0;
  w16(REV01.placeLanded.addr, o.landed ?? 0);
  w16(REV01.cargoHold.addr + 42, o.hold ?? 200);
  w16(REV01.cargoVehicle.addr + 42, o.vehicle ?? 0);
  return r;
}
const STORY_TYPES = new Set(["story_state", "item_changed", "place_marked", "story_flag", "cargo_changed"]);
const story = (evs: GameEvent[]) =>
  evs
    .filter((e) => STORY_TYPES.has(e.type))
    .map(({ frame: _f, stardate: _s, hoursElapsed: _h, galaxy: _g, screen: _c, fuel: _u, money: _m, ...rest }) => rest);
const jump = (frame: number): HookEvent => ({ frame, kind: "jump", fields: {}, data: new Uint8Array(0) });

test("the stores are read only in a game and only while the places table agrees with its mirror", () => {
  assert.equal(decodeStoryState(ram({ cls: 0 })), "title");
  assert.equal(decodeStoryState(ram({ cls: 5 })), "title");
  assert.equal(decodeStoryState(ram({ cls: 1, b: [779], mirror: "zero" })), "mirror");
  const s = decodeStoryState(
    ram({ cls: 2, items: { 1: 3 }, a: [5, 731], b: [779], flags: { f2: 1 }, landed: 731, hold: 250, vehicle: 30 }),
  );
  assert.ok(typeof s !== "string");
  assert.deepEqual(
    [s.items[1], s.items[11], s.items[13], s.a, s.b, s.flags, s.placeLanded, s.fuel],
    [3, 4, 4, [5, 731], [779], { f1: 0, f2: 1, f3: 0 }, 731, { hold: 250, vehicle: 30 }],
  );
});

test("held: states 1, 2 and 3 count alike; 4 counts only for an item that did not start in the shop", () => {
  for (const v of [1, 2, 3]) {
    assert.equal(itemHeld(0, v), true);
    assert.equal(itemHeld(11, v), true);
  }
  assert.equal(itemHeld(0, 0), false);
  assert.equal(itemHeld(0, 4), true, "sold to the shop after being held");
  assert.equal(itemHeld(11, 4), false, "item 11 starts in the shop");
  assert.equal(itemHeld(13, 4), false, "so does item 13");
});

test("the first snapshot carries a summary; then each change is one event, and nothing else is logged", () => {
  const t = new SessionTracker();
  const first = t.onSnapshot(1, ram({ cls: 1, a: [3] })).events;
  const d = first[0] as GameEvent & { story?: StorySummary };
  assert.equal(d.type, "state_discontinuity");
  assert.deepEqual(d.story, { items: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 0, 4, 0, 0, 0], a: [3], b: [], flags: { f1: 0, f2: 0, f3: 0 } });
  assert.deepEqual(story(t.onSnapshot(2, ram({ cls: 1, a: [3] })).events), [], "no change, no event");
  const next = t.onSnapshot(3, ram({ cls: 1, a: [3, 40], b: [779], items: { 11: 1 }, flags: { f1: 1 } })).events;
  assert.deepEqual(story(next), [
    { type: "item_changed", item: 11, from: 4, to: 1 },
    { type: "place_marked", place: 40, mark: "a" },
    { type: "place_marked", place: 779, mark: "b" },
    { type: "story_flag", flag: "f1", value: 1 },
  ]);
  // A mark that is already there is not logged again; items going 1 -> 3 -> 1 are logged as they come.
  assert.deepEqual(story(t.onSnapshot(4, ram({ cls: 1, a: [3, 40], b: [779], items: { 11: 3 }, flags: { f1: 1 } })).events), [
    { type: "item_changed", item: 11, from: 1, to: 3 },
  ]);
});

test("a snapshot that disagrees with the mirror is skipped; the change is logged once it agrees", () => {
  const t = new SessionTracker();
  t.onSnapshot(1, ram({ cls: 2 }));
  assert.deepEqual(story(t.onSnapshot(2, ram({ cls: 2, b: [779], items: { 1: 1 }, mirror: "zero" })).events), [], "skipped whole");
  assert.deepEqual(story(t.onSnapshot(3, ram({ cls: 2, b: [779], items: { 1: 1 } })).events), [
    { type: "item_changed", item: 1, from: 0, to: 1 },
    { type: "place_marked", place: 779, mark: "b" },
  ]);
});

test("at the title nothing is read; a game reached from there gets a summary once two readings agree", () => {
  const t = new SessionTracker();
  const atTitle = t.onSnapshot(1, ram({ cls: 0, a: [1, 2, 3], b: [4, 5] })).events;
  assert.equal((atTitle[0] as { story?: unknown }).story, undefined, "the title's work buffer is not a summary");
  // In a game again: the first reading is held back, the second (equal) one is logged.
  assert.deepEqual(story(t.onSnapshot(2, ram({ cls: 1, items: { 1: 1 } })).events), []);
  const sum = story(t.onSnapshot(3, ram({ cls: 1, items: { 1: 1 } })).events);
  assert.equal(sum.length, 1);
  assert.equal(sum[0].type, "story_state");
  assert.equal((sum[0] as unknown as { story: StorySummary }).story.items[1], 1);
  // Nothing at all before the captain has a name (no playthrough log yet).
  const u = new SessionTracker();
  u.onSnapshot(1, ram({ cls: 1, captain: "" }));
  assert.deepEqual(story(u.onSnapshot(2, ram({ cls: 1, captain: "", items: { 2: 1 } })).events), []);
});

test("across a jump in time: a summary on the discontinuity, never the differences", () => {
  const t = new SessionTracker();
  t.onSnapshot(1, ram({ cls: 1, items: { 11: 1 }, b: [779] }));
  t.onHook(jump(2));
  const e = t.onSnapshot(2, ram({ cls: 1 })).events; // rewound to before the purchase and the mark
  assert.deepEqual(story(e), []);
  const d = e[0] as GameEvent & { reason?: string; story?: StorySummary };
  assert.deepEqual([d.type, d.reason, d.story?.items[11], d.story?.b], ["state_discontinuity", "state_restored", 4, []]);
  // Game time going back without a jump event is the same.
  t.onSnapshot(3, ram({ cls: 1, hours: 5, items: { 3: 1 } }));
  const back = t.onSnapshot(4, ram({ cls: 1, hours: 1 })).events;
  assert.deepEqual(story(back), []);
  assert.equal((back[0] as { story?: StorySummary }).story?.items[3], 0);
});

test("a landing carries the place number; the fuel element rising on a surface is logged, falling and flight are not", () => {
  const t = new SessionTracker();
  t.onSnapshot(1, ram({ cls: 2, landed: 12 }));
  const land = t.onSnapshot(2, ram({ cls: 4, landed: 731 })).events.find((e) => e.type === "landed") as GameEvent & { place?: number };
  assert.equal(land.place, 731);
  assert.deepEqual(story(t.onSnapshot(3, ram({ cls: 4, landed: 731, vehicle: 25 })).events), [
    { type: "cargo_changed", element: 21, where: "vehicle", from: 0, to: 25 },
  ]);
  assert.deepEqual(story(t.onSnapshot(4, ram({ cls: 4, landed: 731, vehicle: 0, hold: 225 })).events), [
    { type: "cargo_changed", element: 21, where: "hold", from: 200, to: 225 },
  ]);
  assert.deepEqual(story(t.onSnapshot(5, ram({ cls: 4, landed: 731, hold: 224 })).events), [], "a fall is not logged");
  t.onSnapshot(6, ram({ cls: 3, hold: 224 }));
  assert.deepEqual(story(t.onSnapshot(7, ram({ cls: 3, hold: 230 })).events), [], "not on a surface");
});

const ctx = (seq: number, extra: Partial<Omit<ObjectiveInput, "type">> = {}): Omit<ObjectiveInput, "type"> => ({
  seq,
  stardate: `D${seq}`,
  hoursElapsed: seq,
  galaxy: { x: 1, y: 1 },
  screen: null,
  ...extra,
});
const def = (id: string, complete: Cond | null): ObjectiveDef => ({
  id,
  group: "side",
  title: encodeString(`Title ${id}`),
  body: encodeString(""),
  unlock: { text: [0x7f000000, 24] },
  complete,
});
const PHRASES = new Map([["2130706432:24", "AN INVENTED NOTICE HERE"]]);
const told = (seq: number): ObjectiveInput => ({
  type: "text_line",
  id: "rom:900",
  message: 0x900,
  source: "notice",
  text: "AN INVENTED NOTICE HERE.",
  ...ctx(seq),
});
const summary = (seq: number, s: Partial<StorySummary>): ObjectiveInput => ({
  type: "state_discontinuity",
  reason: "first_snapshot",
  story: {
    items: Array.from({ length: 17 }, (_, n) => (n === 11 || n === 13 ? 4 : 0)),
    a: [],
    b: [],
    flags: { f1: 0, f2: 0, f3: 0 },
    ...s,
  },
  ...ctx(seq),
});
const states = (defs: ObjectiveDef[], log: ObjectiveInput[]) =>
  Object.fromEntries(deriveObjectives(defs, PHRASES, log).map((s) => [s.id, s.state]));

test("each condition: item, place (one or any), flag, surface and cargo", () => {
  const defs = [
    def("side-01", { item: 1 }),
    def("side-02", { item: 11 }),
    def("side-03", { item: 13 }),
    def("side-04", { place: 779, is: "b" }),
    def("side-05", { place: "any", is: "a" }),
    def("side-06", { place: 779, is: "a" }),
    def("side-07", { flag: "f1" }),
    def("side-08", { flag: "f3" }),
    def("side-09", { surface: 731 }),
    def("side-10", { cargo: 21 }),
  ];
  const log: ObjectiveInput[] = [
    told(1),
    summary(2, { items: [0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 0, 4, 0, 0, 0], flags: { f1: 0, f2: 5, f3: 0 } }),
    { type: "item_changed", item: 11, from: 4, to: 1, ...ctx(3) },
    { type: "place_marked", place: 779, mark: "b", ...ctx(4) },
    { type: "place_marked", place: 40, mark: "a", ...ctx(5) },
    { type: "story_flag", flag: "f1", value: 1, ...ctx(6) },
    { type: "landed", planet: null, site: null, place: 731, ...ctx(7) },
    { type: "cargo_changed", element: 21, where: "vehicle", from: 0, to: 30, ...ctx(8) },
  ];
  assert.deepEqual(states(defs, log), {
    "side-01": "done",
    "side-02": "done",
    "side-03": "active",
    "side-04": "done",
    "side-05": "done",
    "side-06": "active",
    "side-07": "done",
    "side-08": "active",
    "side-09": "done",
    "side-10": "done",
  });
  // Each one waits for its own event: before them, only side-01 (held in the summary) is done.
  assert.deepEqual(
    Object.entries(states(defs, log.slice(0, 2)))
      .filter(([, s]) => s === "done")
      .map(([id]) => id),
    ["side-01"],
  );
  // A flag reset to 0, or a landing with no place, proves nothing.
  assert.equal(
    states([def("side-07", { flag: "f1" })], [told(1), { type: "story_flag", flag: "f1", value: 0, ...ctx(2) }])["side-07"],
    "active",
  );
  assert.equal(
    states([def("side-09", { surface: 0 })], [told(1), { type: "landed", planet: null, site: null, ...ctx(2) }])["side-09"],
    "active",
  );
});

test("unknown stays hidden though the game shows it done; known later, it is done; the player can still untick and tick", () => {
  const defs: ObjectiveDef[] = [
    def("side-15", { item: 11 }),
    { ...def("side-16", { text: [0x7f000000, 24] }), unlock: { text: [0x7f001000, 20] } },
  ];
  const phrases = new Map([...PHRASES, ["2130710528:20", "ANOTHER INVENTED LINE"]]);
  const bought: ObjectiveInput = { type: "item_changed", item: 11, from: 4, to: 1, ...ctx(2) };
  let st = deriveObjectives(defs, phrases, [summary(1, {}), bought]);
  assert.equal(st[0].state, "unknown");
  assert.deepEqual(
    viewObjectives(defs, phrases, st).map((v) => v.id),
    [],
    "the page is sent nothing",
  );
  st = deriveObjectives(defs, phrases, [summary(1, {}), bought, told(3)]);
  assert.deepEqual([st[0].state, st[0].doneHow, st[0].doneFromMemory, st[0].doneBy], ["done", "game", true, [2]]);
  const view = viewObjectives(defs, phrases, st)[0];
  assert.deepEqual([view.state, view.fromMemory, view.tickOnly], ["done", true, false]);
  // Unticked by the player, it stays open; ticked again, it is the player's.
  const untick: ObjectiveInput = { type: "objective_marked", objective: "side-15", done: false, ...ctx(4) };
  st = deriveObjectives(defs, phrases, [summary(1, {}), bought, told(3), untick]);
  assert.equal(st[0].state, "active");
  st = deriveObjectives(defs, phrases, [
    summary(1, {}),
    bought,
    told(3),
    untick,
    { type: "objective_marked", objective: "side-15", done: true, ...ctx(5) },
  ]);
  assert.deepEqual([st[0].state, st[0].doneHow, st[0].doneFromMemory], ["done", "player", false]);
  // Done from text, it does not claim the game's record.
  const t = deriveObjectives(defs, phrases, [
    told(1),
    { type: "text_line", id: "rom:a00", message: 0xa00, source: "notice", text: "ANOTHER INVENTED LINE.", ...ctx(2) },
  ]);
  assert.deepEqual([t[1].state, t[1].doneFromMemory], ["done", false]);
});

test("a memory condition beside a text one: whichever came first, and the page says which", () => {
  const defs = [def("main-05", { any: [{ text: [0x7f000000, 24] }, { item: 2 }] })];
  const byItem = deriveObjectives(defs, PHRASES, [
    { type: "text_line", id: "rom:1", message: 1, source: "notice", text: "AN INVENTED NOTICE", ...ctx(1) },
    { type: "item_changed", item: 2, from: 0, to: 1, ...ctx(2) },
    told(3),
  ]);
  assert.equal(byItem[0].doneFromMemory, true);
  const byText = deriveObjectives(defs, PHRASES, [told(1), { type: "item_changed", item: 2, from: 0, to: 1, ...ctx(2) }]);
  assert.equal(byText[0].doneFromMemory, false);
});

test("an old log with no summary: the conditions stay open until the next summary", () => {
  const defs = [def("side-09", { item: 8 }), def("side-18", { place: 779, is: "b" })];
  const old: ObjectiveInput[] = [
    told(1),
    { type: "state_discontinuity", reason: "first_snapshot", ...ctx(2) },
    { type: "launched", ...ctx(3) },
  ];
  assert.deepEqual(states(defs, old), { "side-09": "active", "side-18": "active" });
  const later = [...old, summary(4, { items: [0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 0, 4, 0, 4, 0, 0, 0], b: [779] })];
  assert.deepEqual(states(defs, later), { "side-09": "done", "side-18": "done" });
  // A summary replayed after a jump changes nothing more.
  assert.deepEqual(
    deriveObjectives(defs, PHRASES, [...later, summary(5, { b: [779] })]).map((s) => s.doneAt?.seq),
    [4, 4],
  );
});

test("the validator, the working form and the tool's forms accept the new conditions, and refuse bad ones", () => {
  const good: Cond[] = [
    { item: 0 },
    { item: 16 },
    { place: 0, is: "a" },
    { place: 810, is: "b" },
    { place: "any", is: "a" },
    { flag: "f1" },
    { flag: "f2" },
    { flag: "f3" },
    { surface: 731 },
    { cargo: 21 },
    { event: "item_changed" },
    { event: "place_marked" },
  ];
  for (const c of good) assert.deepEqual(validateObjectives({ format: 1, objectives: [def("side-01", c)] }), [], JSON.stringify(c));
  const bad: Cond[] = [
    { item: 17 },
    { item: -1 },
    { item: 1.5 },
    { place: 811, is: "a" },
    { place: 3, is: "c" as "a" },
    { flag: "f4" as "f1" },
    { surface: 900 },
    { cargo: 22 },
  ];
  for (const c of bad) assert.equal(validateObjectives({ format: 1, objectives: [def("side-01", c)] }).length, 1, JSON.stringify(c));
  // An unlock on memory alone is refused outside "start": being shown done is not being told.
  assert.equal(validateObjectives({ format: 1, objectives: [{ ...def("side-01", null), unlock: { item: 1 } }] }).length, 1);
  // Working form -> stored -> working (with a ROM), and used directly (with none): the conditions pass through as they are.
  const rom = new Uint8Array(0x100).fill(0xff);
  const phrase = "AN INVENTED NOTICE HERE";
  for (let i = 0; i < phrase.length; i++) rom[0x10 + i] = phrase.charCodeAt(i);
  const work: WorkFile = {
    format: 1,
    objectives: [
      {
        id: "side-01",
        group: "side",
        title: "T",
        body: "",
        unlock: { text: phrase },
        complete: { any: [{ text: phrase }, { item: 4 }, { place: 779, is: "b" }, { flag: "f1" }, { surface: 731 }, { cargo: 21 }] },
      },
    ],
  };
  const { file, problems } = encodeWork(work, rom);
  assert.deepEqual([problems, validateObjectives(file, rom)], [[], []]);
  assert.deepEqual(decodeStored(file, rom).objectives[0].complete, {
    any: [{ text: phrase, at: "0x000010" }, { item: 4 }, { place: 779, is: "b" }, { flag: "f1" }, { surface: 731 }, { cargo: 21 }],
  });
  assert.deepEqual(validateObjectives(workForEngine(work).file), []);
});
