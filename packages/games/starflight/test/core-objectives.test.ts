// Objectives: the engine, the encoding, the working form and the validator, on invented
// objectives, an invented "ROM" and invented logs only.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decodeStored,
  decodeString,
  deriveObjectives,
  encodeString,
  encodeWork,
  needsText,
  normText,
  ObjectiveEngine,
  phrasesFromRom,
  REV01,
  romPhrase,
  SessionTracker,
  spanKey,
  validateObjectives,
  viewObjectives,
  workForEngine,
  type Cond,
  type ObjectiveDef,
  type ObjectiveFile,
  type ObjectiveInput,
  type Span,
  type WorkFile,
} from "../core/index.ts";

// An invented cartridge: a few messages at fixed places, each ended by $FF.
const ROM = new Uint8Array(0x1000).fill(0xff);
const put = (at: number, s: string) => {
  for (let i = 0; i < s.length; i++) ROM[at + i] = s.charCodeAt(i);
  return [at, s.length] as Span;
};
const BLUE = put(0x100, "THE BLUE LANTERN HANGS OVER THE RIVER");
const PLACE = put(0x200, "THE OLD MILL STANDS AT 12,34 BESIDE THE WEIR");
const SITE = put(0x300, "DIG AT 10N X 20E ON THE SECOND MOON OF 40,50");
const TWICE1 = put(0x400, "A COPPER BELL RINGS");
const TWICE2 = put(0x500, "A COPPER BELL RINGS");
put(0x600, "HELLO CAPTAIN *, WELCOME");
put(0x700, "SEVEN SLEEPY OWLS rWATCH THE ROAD");

const ctx = (seq: number, extra: Partial<Omit<ObjectiveInput, "type">> = {}): Omit<ObjectiveInput, "type"> => ({
  seq,
  stardate: `D${seq}`,
  hoursElapsed: seq,
  galaxy: { x: 1, y: 1 },
  screen: null,
  ...extra,
});
const line = (
  seq: number,
  message: number,
  text: string,
  rom = true,
  extra: Partial<Omit<ObjectiveInput, "type">> = {},
): ObjectiveInput => ({
  type: "text_line",
  id: rom ? `rom:${message.toString(16)}` : `ram:${seq}`,
  message,
  source: "message",
  text,
  ...ctx(seq, extra),
});
const def = (id: string, unlock: Cond, complete: Cond | null, more: Partial<ObjectiveDef> = {}): ObjectiveDef => ({
  id,
  group: id.split("-")[0] as ObjectiveDef["group"],
  title: encodeString(`Title ${id}`),
  body: encodeString(`Body of ${id}`),
  unlock,
  complete,
  ...more,
});
const phrasesOf = (defs: ObjectiveDef[]) => phrasesFromRom(defs, ROM);
const stateOf = (defs: ObjectiveDef[], log: ObjectiveInput[]) =>
  Object.fromEntries(deriveObjectives(defs, phrasesOf(defs), log).map((s) => [s.id, s.state]));

test("strings round-trip through the encoding, accents and all", () => {
  for (const s of ["", "Plain words.", "Ünïcødé – “quotes” and ✓"]) assert.equal(decodeString(encodeString(s)), s);
  assert.notEqual(encodeString("Find the lantern"), "Find the lantern");
  assert.throws(() => decodeString(btoa("\xff\xfe")), "not UTF-8 is refused");
});

test("a phrase is read from the ROM as the companion logs text", () => {
  assert.equal(romPhrase(ROM, BLUE), "THE BLUE LANTERN HANGS OVER THE RIVER");
  assert.equal(romPhrase(ROM, [0x700, 33]), "SEVEN SLEEPY OWLS WATCH THE ROAD", "a lower-case line break is a space");
  assert.equal(romPhrase(ROM, [0x120, 8]), null, "not text");
  assert.equal(normText("  TWO   SPACES\\ "), "TWO SPACES\\");
});

test("text unlocks: a phrase split over two lines of one message, a copy in RAM, not across messages", () => {
  const defs = [def("main-01", { text: BLUE }, null), def("main-02", { text: PLACE }, null)];
  // Split over two lines of one cartridge message: found.
  assert.equal(stateOf(defs, [line(1, 0x100, "THE BLUE LANTERN"), line(2, 0x100, "HANGS OVER THE RIVER.")])["main-01"], "active");
  // The same words in a message copied to RAM (as conversations are): found.
  assert.equal(
    stateOf(defs, [line(1, 0xff9b10, "THE BLUE LANTERN HANGS OVER", false), line(2, 0xff9b10, "THE RIVER.", false)])["main-01"],
    "active",
  );
  // Half in one message, half in another: not found.
  assert.equal(stateOf(defs, [line(1, 0x100, "THE BLUE LANTERN"), line(2, 0x900, "HANGS OVER THE RIVER")])["main-01"], "unknown");
  // Nothing at all: nothing known.
  assert.deepEqual(stateOf(defs, [{ type: "launched", ...ctx(1) }]), { "main-01": "unknown", "main-02": "unknown" });
});

test("places: a system entered near the pair, a landing at the site, a lead ticked by hand", () => {
  const defs = [
    def("main-01", { text: PLACE }, { visit: PLACE }),
    def("main-02", { text: SITE }, { land: SITE }),
    def("main-03", { text: BLUE }, { lead: PLACE }),
  ];
  const known = [
    line(1, 0x200, "THE OLD MILL STANDS AT 12,34 BESIDE THE WEIR."),
    line(2, 0x300, "DIG AT 10N X 20E ON THE SECOND MOON OF 40,50."),
    line(3, 0x100, "THE BLUE LANTERN HANGS OVER THE RIVER."),
  ];
  const far = { type: "entered_system", system: { x: 20, y: 34 }, ...ctx(4) };
  assert.deepEqual(stateOf(defs, [...known, far]), { "main-01": "active", "main-02": "active", "main-03": "active" });
  const near = { type: "entered_system", system: { x: 13, y: 35 }, ...ctx(5) };
  const planet = { key: "40,50:p2", system: { x: 40, y: 50 }, x: 0, y: 0 };
  // 10N 20E is cell (70.6, 27.9) of the 128 by 64 map.
  const landWrong = { type: "landed", planet, site: { x: 90, y: 28 }, ...ctx(6) };
  const landRight = { type: "landed", planet, site: { x: 71, y: 27 }, ...ctx(7) };
  const s = stateOf(defs, [...known, far, near, landWrong]);
  assert.equal(s["main-01"], "done", "entered within 2 map units of 12,34");
  assert.equal(s["main-02"], "active", "landed too far away");
  assert.equal(s["main-03"], "done", "the lead of that message was visited by entering its system");
  assert.equal(stateOf(defs, [...known, landRight])["main-02"], "done");
  // A lead ticked as visited by the player (its id ends with the message key) counts as well.
  const tick = { type: "lead_marked", lead: "g:12,34@m200", state: "visited", ...ctx(8) };
  assert.equal(stateOf(defs, [...known, tick])["main-03"], "done");
});

test("counts, replays after a jump in time, money gained on a screen, planets", () => {
  const defs = [
    def("start-01", { start: true }, { event: "landed", n: 2 }),
    def("start-02", { start: true }, { event: "balance_changed", gain: true, screen: "starport.tradeDepot" }),
    def("start-03", { start: true }, { planet: encodeString("5,5:p1"), did: "scanned" }),
  ];
  const planet = { key: "5,5:p1", system: { x: 5, y: 5 }, x: 0, y: 0 };
  const landing = (seq: number, hours: number) => ({ type: "landed", planet, site: { x: 1, y: 1 }, ...ctx(seq, { hoursElapsed: hours }) });
  // The same landing replayed after a loaded state (same game hour) is one landing.
  const log = [landing(1, 7), { type: "state_discontinuity", reason: "state_restored", ...ctx(2) }, landing(3, 7)];
  assert.equal(stateOf(defs, log)["start-01"], "active");
  assert.equal(stateOf(defs, [...log, landing(4, 9)])["start-01"], "done");
  const spend = { type: "balance_changed", delta: -50, balance: 950, ...ctx(5, { screen: "starport.tradeDepot" }) };
  const earnElsewhere = { type: "balance_changed", delta: 50, balance: 1000, ...ctx(6, { screen: "starport.personnel" }) };
  assert.equal(stateOf(defs, [spend, earnElsewhere])["start-02"], "active");
  assert.equal(stateOf(defs, [spend, { ...earnElsewhere, seq: 7, screen: "starport.tradeDepot" }])["start-02"], "done");
  assert.equal(stateOf(defs, [{ type: "readout", id: "5,5:p1|X|Y", planet, label: "X", value: "Y", ...ctx(8) }])["start-03"], "done");
});

test("ship, crew and balance states, also as reported after a jump", () => {
  const defs = [
    def("start-01", { start: true }, { ship: { named: true, engine: 2 } }),
    def("start-02", { start: true }, { crew: { assigned: 5, trained: true } }),
    def("start-03", { start: true }, { balance: 2000 }),
  ];
  const ship = (seq: number, named: boolean, engine: number) => ({
    type: "ship_changed",
    ship: { named, engine, shield: 0, armor: 0, weapon: 0, pods: 0 },
    ...ctx(seq),
  });
  const crew = (seq: number, assigned: number, trained: boolean) => ({
    type: "crew_changed",
    crew: { count: 5, assigned, trained },
    ...ctx(seq),
  });
  assert.equal(
    stateOf(defs, [ship(1, true, 1), ship(2, false, 2)])["start-01"],
    "done",
    "reached at some point: both fields, not necessarily together",
  );
  assert.equal(stateOf(defs, [crew(1, 5, false)])["start-02"], "active");
  assert.equal(stateOf(defs, [crew(1, 5, false), crew(2, 4, true)])["start-02"], "done");
  // A discontinuity says how things stand on the far side of the jump.
  const jump = {
    type: "state_discontinuity",
    reason: "first_snapshot",
    ship: { named: true, engine: 3, shield: 0, armor: 0, weapon: 0, pods: 1 },
    crew: { count: 5, assigned: 5, trained: false },
    ...ctx(1, { money: 2500 }),
  };
  const s = stateOf(defs, [jump]);
  assert.equal(s["start-01"], "done");
  assert.equal(s["start-03"], "done", "the balance comes with every event");
});

test("done before it was known is shown done once known, stamped then; dependencies chain", () => {
  const defs = [def("main-01", { text: BLUE }, { visit: PLACE }), def("main-02", { all: [{ done: "main-01" }, { text: TWICE1 }] }, null)];
  const eng = new ObjectiveEngine(defs, phrasesOf(defs));
  // The place is visited first, before the game said anything about it... (its coordinates come
  // from the span, whether or not the message was seen)
  eng.push({ type: "entered_system", system: { x: 12, y: 34 }, ...ctx(1) });
  assert.equal(eng.get("main-01")!.state, "unknown", "never shown before it is known");
  eng.push(line(2, 0x100, "THE BLUE LANTERN HANGS OVER THE RIVER."));
  const st = eng.get("main-01")!;
  assert.equal(st.state, "done");
  assert.deepEqual(st.doneBy, [1]);
  assert.equal(st.doneAt!.seq, 2, "stamped when it became known");
  assert.deepEqual(st.unlockedBy, [2]);
  assert.equal(eng.get("main-02")!.state, "unknown");
  eng.push(line(3, 0x400, "A COPPER BELL RINGS."));
  assert.equal(eng.get("main-02")!.state, "active");
});

test("the player's ticks and hints are events in the log, applied in order", () => {
  const defs = [
    def("main-01", { text: BLUE }, { visit: PLACE }, { hints: [encodeString("one"), encodeString("two")] }),
    def("main-02", { text: TWICE1 }, null),
  ];
  const known = line(1, 0x100, "THE BLUE LANTERN HANGS OVER THE RIVER.");
  const mark = (seq: number, id: string, done: boolean) => ({ type: "objective_marked", objective: id, done, ...ctx(seq) });
  const hint = (seq: number, id: string, n: number) => ({ type: "objective_hint", objective: id, hint: n, ...ctx(seq) });
  // A tick on an objective not yet known does nothing.
  assert.equal(stateOf(defs, [mark(1, "main-02", true)])["main-02"], "unknown");
  const st = deriveObjectives(defs, phrasesOf(defs), [known, mark(2, "main-01", true), hint(3, "main-01", 1)]).find(
    (s) => s.id === "main-01",
  )!;
  assert.equal(st.state, "done");
  assert.equal(st.doneHow, "player");
  assert.deepEqual(st.hintsRevealed, [1]);
  // Ticked by the game, then unticked by the player: the old evidence does not tick it again.
  const visit = { type: "entered_system", system: { x: 12, y: 34 }, ...ctx(4) };
  const after = deriveObjectives(defs, phrasesOf(defs), [known, visit, mark(5, "main-01", false), { type: "launched", ...ctx(6) }]).find(
    (s) => s.id === "main-01",
  )!;
  assert.equal(after.state, "active");
  // The view carries only revealed hints, and nothing of objectives not yet known.
  const statuses = deriveObjectives(defs, phrasesOf(defs), [known, hint(2, "main-01", 1)]);
  const view = viewObjectives(defs, phrasesOf(defs), statuses);
  assert.deepEqual(
    view.map((v) => v.id),
    ["main-01"],
  );
  assert.deepEqual(view[0].hints, [{ n: 1, text: "one" }]);
  assert.equal(view[0].hintCount, 2);
  assert.equal(view[0].title, "Title main-01");
  assert.ok(!JSON.stringify(view).includes("two"), "an unrevealed hint never leaves the host");
});

test("an objective links to the leads of the messages it names", () => {
  const defs = [def("side-01", { text: BLUE }, null, { leads: [PLACE] })];
  const statuses = deriveObjectives(defs, phrasesOf(defs), [line(1, 0x100, "THE BLUE LANTERN HANGS OVER THE RIVER.")]);
  const leads = [
    { id: "g:12,34@m200", message: "THE OLD MILL STANDS AT 12,34 BESIDE THE WEIR. THEN GO TO 7,7.", text: "12,34" },
    { id: "g:7,7@m200", message: "THE OLD MILL STANDS AT 12,34 BESIDE THE WEIR. THEN GO TO 7,7.", text: "7,7" },
    { id: "g:9,9@m900", message: "ELSEWHERE AT 9,9.", text: "9,9" },
  ];
  assert.deepEqual(
    viewObjectives(defs, phrasesOf(defs), statuses, leads)[0].leads,
    ["g:12,34@m200"],
    "not the other place the same message names",
  );
});

test("fed one event at a time, the engine agrees with a whole-log derivation", () => {
  const defs = [
    def("main-01", { text: BLUE }, { event: "launched" }),
    def("main-02", { any: [{ text: PLACE }, { text: SITE }] }, { done: "main-01" }),
  ];
  const log = [
    line(1, 0x100, "THE BLUE LANTERN"),
    line(2, 0x100, "HANGS OVER THE RIVER."),
    { type: "launched", ...ctx(3) },
    line(4, 0x300, "DIG AT 10N X 20E ON THE SECOND MOON OF 40,50."),
  ];
  const eng = new ObjectiveEngine(defs, phrasesOf(defs));
  const changes = log.map((e) => eng.push(e));
  assert.deepEqual(changes, [[], ["main-01"], ["main-01"], ["main-02"]]);
  assert.deepEqual(eng.all(), deriveObjectives(defs, phrasesOf(defs), log));
  assert.equal(eng.get("main-02")!.state, "done", "done because main-01 was, stamped when known");
});

test("the working form round-trips through the stored form, and holds no phrase in the stored one", () => {
  const work: WorkFile = {
    format: 1,
    objectives: [
      {
        id: "main-01",
        group: "main",
        title: "Find the lantern",
        body: "Somewhere near water.",
        unlock: { text: "BLUE LANTERN HANGS" },
        complete: { any: [{ visit: "THE OLD MILL STANDS AT 12,34" }, { text: "A COPPER BELL RINGS", at: "0x000500" }] },
        leads: ["THE OLD MILL STANDS AT 12,34"],
        hints: ["Look up."],
      },
      { id: "start-01", group: "start", title: "Begin", body: "", unlock: { start: true }, complete: { planet: "5,5:p1", did: "landed" } },
    ],
  };
  const { file, problems, notes } = encodeWork(work, ROM);
  assert.deepEqual(problems, []);
  assert.deepEqual(notes, []);
  const stored = JSON.stringify(file);
  for (const plain of ["LANTERN", "lantern", "MILL", "Look up", "5,5:p1"])
    assert.ok(!stored.includes(plain), "nothing readable in the stored form");
  assert.deepEqual((file.objectives[0].complete as { any: Cond[] }).any[1], { text: [0x500, 19] }, "the occurrence asked for");
  const back = decodeStored(file, ROM);
  assert.equal(back.objectives[0].title, "Find the lantern");
  assert.deepEqual(encodeWork(back, ROM).file, file, "decode then encode gives the same file");
  // A phrase the ROM does not have is a problem, and a phrase found twice without "at" is a note.
  assert.equal(
    encodeWork({ format: 1, objectives: [{ ...work.objectives[0], unlock: { text: "NOT ON THIS CARTRIDGE" } }] }, ROM).problems.length,
    1,
  );
  assert.equal(encodeWork({ format: 1, objectives: [{ ...work.objectives[0], unlock: { text: "A COPPER BELL" } }] }, ROM).notes.length, 1);
});

test("the validator: good data passes; references, cycles, spoilers, spans and places are checked", () => {
  const good: ObjectiveFile = {
    format: 1,
    objectives: [
      def("start-01", { start: true }, { event: "launched" }),
      def("main-01", { text: BLUE }, { visit: PLACE }, { leads: [SITE], hints: [encodeString("a")] }),
      def("main-02", { all: [{ text: TWICE2 }, { done: "main-01" }] }, null),
    ],
  };
  assert.deepEqual(validateObjectives(good, ROM), []);
  const bad = (o: ObjectiveDef[]) => validateObjectives({ format: 1, objectives: o }, ROM);
  assert.match(bad([def("main-01", { text: BLUE }, { done: "main-09" })]).join(), /does not exist/);
  assert.match(
    bad([
      def("main-01", { all: [{ text: BLUE }, { done: "main-02" }] }, null),
      def("main-02", { all: [{ text: BLUE }, { done: "main-01" }] }, null),
    ]).join(),
    /cycle/,
  );
  assert.match(bad([def("main-01", { start: true }, null)]).join(), /only "start"/);
  assert.match(bad([def("main-01", { any: [{ text: BLUE }, { event: "launched" }] }, null)]).join(), /without any text/);
  assert.match(bad([def("main-01", { text: [0x120, 8] }, null)]).join(), /plain text/);
  assert.match(bad([def("main-01", { text: [0x600, 24] }, null)]).join(), /placeholder/);
  assert.match(bad([def("main-01", { text: BLUE }, { visit: BLUE })]).join(), /no coordinate pair/);
  assert.match(bad([def("main-01", { text: BLUE }, { event: "teleported" })]).join(), /not one the log has/);
  assert.match(bad([def("main-01", { text: BLUE }, null), def("main-01", { text: BLUE }, null)]).join(), /used twice/);
  assert.match(bad([def("main-01", { text: BLUE }, null, { title: "not base64!" })]).join(), /base64/);
  assert.match(bad([def("side-01", { text: BLUE }, null, { hints: ["YQ==", "YQ==", "YQ==", "YQ=="] })]).join(), /three hints/);
  assert.match(bad([{ ...def("main-01", { text: BLUE }, null), group: "side" }]).join(), /does not match/);
  assert.equal(needsText({ all: [{ done: "x" }, { text: BLUE }] }), true);
  assert.equal(needsText({ any: [{ done: "x" }, { text: BLUE }] }), false);
  assert.equal(spanKey([1, 2]), "1:2");
});

test("the tracker now says how ship and crew stand, and when an officer was trained", () => {
  const r = new Uint8Array(0x10000);
  const put8 = (a: number, v: number) => {
    r[a & 0xffff] = v;
  };
  r.set([0, 1], REV01.locationClass.addr & 0xffff); // starport
  r.set(
    [..."CAPT"].map((c) => c.charCodeAt(0)),
    REV01.captainName.addr & 0xffff,
  );
  r.set([0, 1, 1, 0x20], REV01.dateHourBcd.addr & 0xffff);
  put8(REV01.crewCount.addr, 1);
  r.set(
    [..."ANNA"].map((c) => c.charCodeAt(0)),
    REV01.crewNames.addr & 0xffff,
  );
  const t = new SessionTracker();
  const first = t.onSnapshot(1, r).events[0] as unknown as {
    type: string;
    ship: { named: boolean };
    crew: { count: number; assigned: number };
  };
  assert.equal(first.type, "state_discontinuity");
  assert.deepEqual([first.ship.named, first.crew.count, first.crew.assigned], [false, 1, 0]);
  put8(REV01.crewSkills.addr + 1, 30); // a skill rises: trained
  const trained = t.onSnapshot(2, r).events.find((e) => e.type === "crew_changed") as unknown as { crew: { trained: boolean } };
  assert.equal(trained.crew.trained, true);
  put8(REV01.stationAssignments.addr, 1); // a station given: not training
  const assigned = t.onSnapshot(3, r).events.find((e) => e.type === "crew_changed") as unknown as {
    crew: { assigned: number; trained: boolean };
  };
  assert.deepEqual([assigned.crew.assigned, assigned.crew.trained], [1, false]);
  r.set(
    [..."SHIP"].map((c) => c.charCodeAt(0)),
    REV01.shipName.addr & 0xffff,
  );
  const named = t.onSnapshot(4, r).events.find((e) => e.type === "ship_changed") as unknown as { ship: { named: boolean } };
  assert.equal(named.ship.named, true);
});

test("an invented working file can be used directly, with no ROM, for tests and page checks", () => {
  const work: WorkFile = {
    format: 1,
    objectives: [
      {
        id: "main-01",
        group: "main",
        title: "Invented",
        body: "",
        unlock: { text: "AN INVENTED NOTICE APPEARS" },
        complete: { visit: "MEET AT 20,30 SOON" },
        leads: ["MEET AT 20,30 SOON"],
      },
    ],
  };
  const { file, phrases } = workForEngine(work);
  assert.deepEqual(validateObjectives(file), []);
  const st = deriveObjectives(file.objectives, phrases, [
    line(1, 0x900, "AN INVENTED NOTICE APPEARS."),
    { type: "entered_system", system: { x: 20, y: 31 }, ...ctx(2) },
  ]);
  assert.equal(st[0].state, "done");
});

test("an objective can be learned from either of two messages, one of which also completes it", () => {
  // Known from a message elsewhere, or from the completing message itself.
  const defs = [def("side-01", { any: [{ text: BLUE }, { text: TWICE1 }] }, { any: [{ text: TWICE1 }, { item: 3 }] })];
  assert.equal(stateOf(defs, [line(1, 0x100, "THE BLUE LANTERN HANGS OVER THE RIVER.")])["side-01"], "active", "the first phrase alone");
  const eng = new ObjectiveEngine(defs, phrasesOf(defs));
  eng.push(line(1, 0x400, "A COPPER BELL RINGS."));
  const st = eng.get("side-01")!;
  assert.equal(st.state, "done", "the second phrase alone makes it known and done in the same moment");
  assert.deepEqual([st.unlockedBy, st.doneBy, st.doneAt!.seq], [[1], [1], 1]);
  assert.equal(
    stateOf(defs, [{ type: "item_changed", item: 3, from: 0, to: 1, ...ctx(1) }])["side-01"],
    "unknown",
    "memory alone never makes it known",
  );
});

test("held before it was known (an item from the game's record) is shown done on becoming known", () => {
  // The step is taken on an earlier lead, the objective is learned later.
  const defs = [def("main-01", { text: BLUE }, { any: [{ item: 4 }, { item: 5 }] })];
  const eng = new ObjectiveEngine(defs, phrasesOf(defs));
  eng.push({ type: "item_changed", item: 5, from: 0, to: 3, ...ctx(1) });
  assert.equal(eng.get("main-01")!.state, "unknown", "never shown before it is known");
  eng.push(line(2, 0x100, "THE BLUE LANTERN HANGS OVER THE RIVER."));
  const st = eng.get("main-01")!;
  assert.deepEqual([st.state, st.doneHow, st.doneFromMemory, st.doneBy, st.doneAt!.seq], ["done", "game", true, [1], 2]);
  const v = viewObjectives(defs, phrasesOf(defs), eng.all());
  assert.deepEqual([v.length, v[0].state, v[0].fromMemory], [1, "done", true]);
});

test("the system condition: exactly the star the index names, read from the ROM's star table", () => {
  // An invented cartridge with an invented star table of 100 records (u16 x, u16 y, u16 class).
  const rom = new Uint8Array(0x1000).fill(0xff);
  rom.set(ROM.subarray(0, 0x800));
  for (let i = 0; i < 100; i++) rom.set([0, 10 + i, 0, 20 + (i % 50), 0, 10 + (i % 6)], 0x800 + i * 6);
  // Star 7 is at 17,27; star 8 at 18,28 lies within the 2 units a visit allows of it.
  const defs = [def("side-01", { text: BLUE }, { system: 7 })];
  assert.deepEqual(validateObjectives({ format: 1, objectives: defs }, rom), []);
  const phrases = phrasesFromRom(defs, rom);
  assert.equal(phrases.get("star:7"), "17,27", "only the index is stored; the coordinates come from the ROM");
  const known = line(1, 0x100, "THE BLUE LANTERN HANGS OVER THE RIVER.");
  const enter = (seq: number, x: number, y: number) => ({ type: "entered_system", system: { x, y }, ...ctx(seq) });
  assert.equal(deriveObjectives(defs, phrases, [known, enter(2, 18, 28)])[0].state, "active", "a neighbouring star does not count");
  assert.equal(deriveObjectives(defs, phrases, [known, enter(2, 18, 28), enter(3, 17, 27)])[0].state, "done");
  assert.equal(
    deriveObjectives(defs, phrases, [{ type: "launched", ...ctx(1), galaxy: { x: 17, y: 27 } }, known])[0].state,
    "done",
    "launched into it counts, as for a visit",
  );
  // Checked: a whole number below the table's size, a star this ROM has, and never enough to unlock.
  const bad = (c: Cond, u: Cond = { text: BLUE }) => validateObjectives({ format: 1, objectives: [def("side-01", u, c)] }, rom).join();
  assert.match(bad({ system: 270 }), /system is not a whole number/);
  assert.match(bad({ system: 150 }), /does not have/);
  assert.match(bad(null as unknown as Cond, { any: [{ text: BLUE }, { system: 7 }] }), /without any text/);
  // Without a star table (no ROM, no invented stars) it never holds; workForEngine takes invented stars.
  const work: WorkFile = {
    format: 1,
    objectives: [
      {
        id: "side-01",
        group: "side",
        title: "Invented",
        body: "",
        unlock: { text: "AN INVENTED NOTICE APPEARS" },
        complete: { system: 3 },
      },
    ],
  };
  const log = [line(1, 0x900, "AN INVENTED NOTICE APPEARS."), enter(2, 40, 41)];
  const bare = workForEngine(work);
  assert.equal(deriveObjectives(bare.file.objectives, bare.phrases, log)[0].state, "active");
  const withStars = workForEngine(work, [{ index: 3, x: 40, y: 41 }]);
  assert.deepEqual(validateObjectives(withStars.file), []);
  assert.equal(deriveObjectives(withStars.file.objectives, withStars.phrases, log)[0].state, "done");
  // The working form carries it unchanged both ways.
  assert.deepEqual(decodeStored(encodeWork(work, ROM).file, ROM).objectives[0].complete, { system: 3 });
});
