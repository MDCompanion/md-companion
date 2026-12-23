// The squares "Full layout" shows as walked, with the game watched at every frame as in the app
// (watch.ts, walks.ts): by buttons, through the player's own fast-forward, saved states and Rewind,
// after a restart, past the record's limits and with files that are lost, old, foreign or damaged.
// They need the ROM in the library and are skipped without it. What the map shows is compared with
// the squares the machine says the party stood on, frame by frame.

import { before, test } from "node:test";
import assert from "node:assert/strict";
import { Live, found } from "./live.ts";
import type { Files, Saved } from "./live.ts";
import { isDemo, sideOf } from "../panels.ts";
import { MAX_NUMBERS, MAX_RUNS, Walks } from "../walks.ts";
import type { Run } from "../walks.ts";
import { WALK } from "../watch.ts";

const skip = found ? false : "no Might and Magic ROM found";
const WHOLE = "visits.json";
const PART = "visits-now.json";

/** A new game on the street before the inn, and the files of the session that began it. */
let begun: { files: Files; state: Saved; battery: Uint8Array };
before(async () => {
  if (skip) return;
  const p = await Live.open("first");
  await p.newGame();
  await p.settle();
  begun = { files: p.files, state: p.save(), battery: p.machine.battery!.slice() };
});
/** The app opened again on that game, from its last moment. */
const goOn = (name: string, files: Files = { ...begun.files }, from = begun.state) =>
  Live.open(name, files, { from, battery: begun.battery });

const without = (files: Files, name: string): Files => Object.fromEntries(Object.entries(files).filter(([k]) => k !== name));
const right = (p: Live, what: string) => assert.deepEqual(p.bright(), p.own(), what);
const json = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes));
const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));

/** Fills the record up to its limit with runs put after the first `keep`, so that the ones before go at the next step. */
async function fill(p: Live, keep: number): Promise<void> {
  // Written whole in a session of its own, then changed: no play by buttons gets there in a test.
  await p.settle();
  const whole = json(p.files[WHOLE]) as { runs: Run[] };
  const [like] = whole.runs;
  const more = Array.from({ length: MAX_RUNS }, (_, i) => ({ ...like, tag: `full${i}`, from: null, base: [], marks: [] }));
  whole.runs.splice(keep, 0, ...more);
  p.files[WHOLE] = bytes(whole);
}
const tags = (p: Live) => (json(p.files[WHOLE]).runs as Run[]).map((r) => r.tag);

/** Walks fast, goes back by a load or by Rewind, and compares; `times` for each way of doing it. */
async function backAndForth(p: Live, speed: number, times: number, what: string): Promise<number> {
  let tried = 0;
  const safe = p.save();
  for (let r = 0; r < times; r++)
    for (const when of ["still fast", "just let go", "a second later"])
      for (const by of ["Rewind", "load"]) {
        p.load(safe);
        await p.run(12);
        await p.run(20 * (2 + (r % 4)) + ((r * 5) % 19), "Up", speed);
        await p.run(24 + (r % 5), r % 2 ? "Left" : "Right", speed);
        const s = p.save();
        await p.run(20 * (1 + (r % 3)) + ((r * 7) % 17), "Up", speed);
        if (when === "a second later") await p.run(60, "Up");
        if (by === "load") p.load(s);
        else p.rewind(14 + ((r * 37 + tried * 11) % 90));
        await p.run(when === "still fast" ? 64 : 12, by === "load" ? "Up" : "", when === "still fast" ? speed : 1);
        await p.run(24);
        right(p, `${what}, ${speed}x, ${by}, ${when}, ${r}`);
        assert.equal(p.note, "", "and nothing is said to be missing");
        tried++;
      }
  return tried;
}

test("fast-forward: every step is noted, and a load or a Rewind while fast, just after or a second later loses nothing", {
  skip,
}, async () => {
  const p = await goOn("fast");
  await p.walkTo(7, 5, 8);
  await p.walkTo(5, 6, 8);
  right(p, "walked at eight times the speed");
  await p.face("N");
  await p.run(60);
  assert.equal((await backAndForth(p, 8, 2, "every moment kept")) + (await backAndForth(p, 4, 2, "every moment kept")), 24);
});

test("fast-forward after the oldest moments were dropped, and from a state older than the record", { skip }, async () => {
  const first = await goOn("long");
  await first.walkTo(7, 5);
  const old = first.save();
  await first.run(30);
  const p = await first.again("long2", first.save());
  await p.walkTo(5, 6);
  await p.face("N");
  await fill(p, 2);
  const now = await p.again("long3", p.save());
  await now.run(60);
  await now.press("Left", 60);
  await now.press("Right", 60);
  await now.settle();
  assert.ok(!tags(now).includes(old.tag), "the run of the first state is gone");
  await backAndForth(now, 8, 1, "oldest dropped");
  // One of the moments that are gone: only the square stood on, and it is said.
  now.load(old);
  await now.run(12);
  assert.deepEqual(now.bright(), ["7,5"]);
  assert.match(now.note, /past what the map can remember/);

  // A player who updates with a state from before: the record begins in the middle of a play.
  const q = await Live.open("older", {}, { from: { ...old, tag: "before", trod: new Set(["0:7,5"]) }, battery: begun.battery });
  await q.walkTo(9, 5);
  await q.walkTo(5, 6);
  await q.face("N");
  await q.run(60);
  right(q, "from there on every square");
  assert.match(q.note, /no record of/, "and what was walked before is said to be missing");
  const safe = q.save();
  for (const by of ["load", "Rewind", "load", "Rewind"]) {
    q.load(safe);
    await q.run(12);
    await q.run(70, "Up", 8);
    const s = q.save();
    await q.run(60, "Up", 8);
    if (by === "load") q.load(s);
    else q.rewind(50);
    await q.run(40, "", 8);
    right(q, `begun from an older state, ${by}`);
  }
});

test("a Rewind goes on from the very frame it went back to, though the game has run one more since", { skip }, async () => {
  const p = await goOn("exact");
  await p.walkTo(7, 5);
  for (const back of [20, 47, 90]) {
    await p.run(100);
    const { tag } = p.save();
    const to = p.rewind(back);
    await p.run(12);
    await p.settle();
    const run = (json(p.files[PART]).runs as Run[]).find((r) => r.tag === p.save().tag);
    assert.deepEqual(run?.from, [tag, to], `back by ${back} frames`);
    assert.equal(run?.marks.length, 0, "nothing new was walked");
  }
});

test("a direction held into a wall right after a load or a Rewind", { skip }, async () => {
  const p = await goOn("wall");
  await p.walkTo(7, 5);
  await p.walkTo(5, 6);
  await p.walkTo(5, 9);
  await p.walkTo(9, 6);
  // By the map, not by trying: a bump before would be on record, and hide what this looks for.
  const cell = p.machine.ram[0xf422 + p.at.y * 16 + p.at.x];
  await p.face((["N", "E", "S", "W"] as const).find((side) => sideOf(cell, side) % 2 === 1)!);
  await p.run(60);
  const s = p.save();
  const n = p.own().length;
  assert.ok(n > 10);
  for (const held of ["Up", ""])
    for (const speed of [1, 8]) {
      p.load(s);
      await p.run(40, held, speed);
      assert.equal(p.bright().length, n, `a load, ${held || "nothing"} held, ${speed}x`);
      await p.run(50, "", speed);
      p.rewind(30);
      await p.run(40, held, speed);
      assert.equal(p.bright().length, n, `a Rewind, ${held || "nothing"} held, ${speed}x`);
      right(p, "the squares themselves");
      assert.equal(p.note, "");
    }
  const next = await p.again("wall2", p.save());
  await next.run(20, "Up");
  right(next, "and in the next session");
});

/** Two ways from 7,5 to 8,6 in as many steps and turns that end alike to the frame: clock, side faced and last move. */
const WAYS = {
  "over 8,5": { keys: ["Right", "Up", "Left", "Up"], wait: 20 },
  "over 7,6": { keys: ["Up", "Right", "Up", "Left"], wait: 22 },
} as const;
type Way = keyof typeof WAYS;
async function walkWay(p: Live, fork: Saved, which: Way): Promise<Saved> {
  const { keys, wait } = WAYS[which];
  p.load(fork);
  for (const [i, key] of keys.entries()) {
    await p.run(4, key);
    await p.run(24 + (i === 2 ? wait : 0));
  }
  await p.run(90 - wait);
  return p.save();
}
const lastMove = (s: Saved) => (s.machine as unknown as { ram: Uint8Array }).ram.slice(0xed74, 0xed78).join();
async function forkAt(p: Live): Promise<Saved> {
  await p.walkTo(7, 5);
  await p.face("N");
  await p.run(60);
  return p.save();
}

test("two ways alike to the frame, for a host without the watch: only what both walked", { skip }, async () => {
  for (const order of [
    ["over 8,5", "over 7,6"],
    ["over 7,6", "over 8,5"],
  ] as const) {
    const p = await Live.open(`plain-${order[0].replace(/\W/g, "")}`, {}, { battery: begun.battery, watched: false });
    await p.newGame();
    const fork = await forkAt(p);
    const states = [await walkWay(p, fork, order[0]), await walkWay(p, fork, order[1])];
    assert.equal(lastMove(states[0]), lastMove(states[1]), "alike to the frame");
    assert.equal(states[0].machine.frame, states[1].machine.frame);
    for (const q of [p, await p.again("twins2")])
      for (const s of states) {
        q.load(s);
        await q.run(12);
        assert.deepEqual(
          q.bright(),
          ["7,3", "7,4", "7,5", "8,6"],
          `${order[0]} first, state ${states.indexOf(s)}, ${q === p ? "at once" : "later"}`,
        );
        q.load(fork);
        await q.run(12);
        right(q, "the state both went on from");
        assert.equal(q.note, "", "and nothing is missing there");
      }
  }
});

test("two ways alike to the frame, in both orders and after a restart: each shows its own squares, all of them", { skip }, async () => {
  for (const order of [
    ["over 8,5", "over 7,6"],
    ["over 7,6", "over 8,5"],
  ] as const) {
    const p = await goOn(`twins-${order[0].replace(/\W/g, "")}`);
    const fork = await forkAt(p);
    const states = [await walkWay(p, fork, order[0]), await walkWay(p, fork, order[1])];
    assert.equal(lastMove(states[0]), lastMove(states[1]), "alike to the frame");
    assert.equal(states[0].machine.frame, states[1].machine.frame);
    for (const q of [p, await p.again("twins2")])
      for (const s of [...states, fork, ...states]) {
        q.load(s);
        await q.run(12);
        right(q, `${order[0]} first, state ${states.indexOf(s)}, ${q === p ? "at once" : "later"}`);
        assert.equal(q.note, "", "and nothing is missing");
      }
  }
});

/** A state as the app made it before this record: under a name nobody else has. */
const before_ = (s: Saved): Saved => ({ ...s, tag: "older" });

test("two ways alike to the frame, in states without a name: only the square stood on, and it is said", { skip }, async () => {
  const p = await Live.open("nameless", {}, { from: begun.state, battery: begun.battery, named: false });
  const fork = await forkAt(p);
  const states = [await walkWay(p, fork, "over 8,5"), await walkWay(p, fork, "over 7,6")];
  assert.equal(lastMove(states[0]), lastMove(states[1]), "alike to the frame");
  for (const q of [p, await p.again("nameless2")])
    for (const s of states) {
      q.load(s);
      await q.run(12);
      assert.deepEqual(q.bright(), ["8,6"]);
      assert.match(q.note, /may be missing/);
    }
  // From a state without a name the app goes on under names: from there on each way is whole, and before it nothing is claimed.
  const m = await Live.open("mixed", {}, { from: before_(fork), battery: begun.battery });
  await m.run(12);
  const safe = m.save();
  const later = [await walkWay(m, safe, "over 8,5"), await walkWay(m, safe, "over 7,6")];
  for (const q of [m, await m.again("mixed2")])
    for (const [i, s] of later.entries()) {
      q.load(s);
      await q.run(12);
      assert.deepEqual(q.bright(), ["7,5", ["8,5", "7,6"][i], "8,6"].sort());
      assert.match(q.note, /may be missing/);
      q.load(before_(states[i]));
      await q.run(12);
      assert.deepEqual(q.bright(), ["8,6"], "a state without a name, among the named ones");
      assert.match(q.note, /may be missing/);
    }
});

test("a state of a run that is not on record never gets the squares of one that ended just before it", { skip }, async () => {
  const older = {
    "automap.json": bytes({
      0: { stood: "0".repeat(83) + "1" + "0".repeat(172), game: "0".repeat(256), walls: "00".repeat(256), notes: [] },
    }),
  };
  const last = {
    "lasttime.json": bytes({
      at: 1,
      area: 0,
      x: 3,
      y: 5,
      day: 1,
      year: 900,
      party: [{ name: "Terwin III", hp: 1, hpMax: 1, condition: "Good", age: 18 }],
    }),
  };
  for (const [first, second] of [
    ["over 8,5", "over 7,6"],
    ["over 7,6", "over 8,5"],
  ] as const) {
    const p = await goOn("before");
    const fork = await forkAt(p);
    const a = await walkWay(p, fork, first);
    const { own } = { own: () => [...a.trod].map((s) => s.slice(2)) };
    // The square of the older files belongs to no walk: every state from before the record shows it, and it is said.
    const never = (q: Live, what: string, older: string[] = []) => {
      assert.deepEqual(
        q.bright().filter((s) => !own().includes(s)),
        older,
        `${what}: no square never walked`,
      );
      assert.match(
        q.note,
        older.length ? /from before each save kept its own map: .*missing/ : /may be missing/,
        `${what}: and it is said`,
      );
    };
    // A player updates: the way back to the fork is loaded first, the other way walked, and the app closed on it.
    for (const files of [{}, { ...older, ...last }] as Files[]) {
      const q = await Live.open("updated", { ...files }, { from: before_(fork), battery: begun.battery });
      await q.run(12);
      await walkWay(q, q.save(), second);
      const r = await q.again("updated2", before_(a));
      await r.run(12);
      const old = "automap.json" in files ? ["3,5"] : [];
      never(r, `made before the record, ${Object.keys(files).length} older files`, old);
      const t = await r.again("updated3");
      t.load(before_(a));
      await t.run(12);
      never(t, "in a third session", old);
    }
    // The first way's writes never land, the second's do.
    const q = await goOn("refused");
    q.load(fork);
    q.refuse = () => true;
    const unwritten = await walkWay(q, fork, first);
    q.refuse = () => false;
    const u = await q.again("refused2", fork);
    await walkWay(u, fork, second);
    const v = await u.again("refused3", unwritten);
    await v.run(12);
    never(v, "its writes never landed");
    // The record lost.
    const w = await Live.open("lost", without(without({ ...p.files }, WHOLE), PART), { from: fork, battery: begun.battery });
    await walkWay(w, fork, second);
    const x = await w.again("lost2", a);
    await x.run(12);
    never(x, "the record was lost");
  }
});

test("the second way walked only after the first one's moments were dropped: never its squares as the first one's", { skip }, async () => {
  for (const [first, second] of [
    ["over 8,5", "over 7,6"],
    ["over 7,6", "over 8,5"],
  ] as const) {
    const p = await goOn("before-drop");
    const fork = await forkAt(p);
    const a = await walkWay(p, fork, first);
    const one = await p.again("drop1", a);
    await one.run(30);
    await fill(one, 99);
    const two = await one.again("drop2", one.save());
    await two.press("Left", 60);
    await two.settle();
    assert.ok(!tags(two).includes(a.tag), "the first way's run is gone");
    const b = await walkWay(two, fork, second);
    assert.equal(lastMove(a), lastMove(b), "alike to the frame");
    for (const q of [two, await two.again("drop3")]) {
      q.load(a);
      await q.run(12);
      const wrong = q.bright().filter((s) => !q.own().includes(s));
      assert.deepEqual(wrong, [], "no square of the other way");
      assert.match(q.note, /may be missing/);
    }
  }
});

test("the inn's save, a new game and the title's demonstration", { skip }, async () => {
  const p = await goOn("inn");
  await p.walkTo(7, 5);
  await p.walkTo(5, 6);
  await p.walkTo(7, 3);
  await p.run(150);
  await p.press("C", 200);
  await p.leave();
  await p.no();
  const saved = p.own();
  await p.walkTo(9, 5);
  right(p, "walked on, not signed");
  const later = p.save();
  // The app closed; the title left alone until it walks by itself; then the inn's save.
  const q = await p.again("inn2");
  await q.run(8000, "", 8);
  assert.deepEqual(q.bright(), [], "the demonstration is nobody's walk");
  await q.press("Start", 300);
  await q.loadGame();
  assert.deepEqual(q.bright(), saved);
  assert.equal(q.note, "");
  const after = await q.again("inn3");
  await after.newGame();
  assert.deepEqual(after.bright(), ["7,3"], "a new game has walked nowhere");
  assert.equal(after.note, "", "and nothing is missing");
  await after.walkTo(7, 5);
  after.load(later);
  await after.run(12);
  right(after, "the first game's state, after the new game");
});

test("closing the app: on the way, in the inn's box, and at once after a step", { skip }, async () => {
  for (const [what, act] of [
    ["in mid-walk", (p: Live) => p.run(52, "Up")],
    ["just after a step", async (p: Live) => p.run(24, "Up")],
    ["at the inn's question", async (p: Live) => (await p.walkTo(7, 3), p.run(30))],
    ["while fast", (p: Live) => p.run(90, "Up", 8)],
    ["at sixteen times the speed", (p: Live) => p.run(90, "Up", 16)],
  ] as [string, (p: Live) => Promise<unknown>][]) {
    const p = await goOn("closing");
    await p.walkTo(7, 5);
    await p.face("N");
    await act(p);
    // The page has a third of a second to write what is new.
    await p.run(24);
    const last = p.save();
    const q = await p.again("closed", last);
    await q.run(12);
    right(q, what);
    assert.equal(q.note, "", what);
  }
});

test("closing the app at sixteen times the speed, in the very moment steps were told: they are written without waiting for the panel's next look", {
  skip,
}, async () => {
  // The panels are looked at every 60 milliseconds: 64 frames at this speed, up to three steps. The
  // waits put the closing at different places between two looks. A step of the very last frames can
  // still be on its way to the companion; these moments have none.
  const p = await goOn("closing-at-once");
  await p.walkTo(7, 5);
  await p.walkTo(5, 6);
  await p.face("N");
  await p.run(60);
  const home = p.save();
  for (const wait of [40, 41, 42])
    for (const frames of [48, 64, 80]) {
      p.load(home);
      await p.run(wait);
      await p.run(frames, "Up", 16);
      await p.settle();
      const q = await goOn("closed-at-once", { ...p.files }, p.save());
      await q.run(12);
      right(q, `closed after ${wait} and ${frames} frames`);
      assert.equal(q.note, "", `closed after ${wait} and ${frames} frames`);
    }
});

test("the app closed with steps not written: one is no loss, a few are said; long before, it is still the same run, or not taken without a name", {
  skip,
}, async () => {
  for (const [what, named, steps, wait, squares, note] of [
    ["one step", true, 1, 30, ["7,3", "7,4", "7,5", "7,6"], /^$/],
    // At 7,7 somebody speaks, so this one is closed with a box open too.
    ["two steps", true, 2, 0, ["7,3", "7,4", "7,5", "7,7"], /the app was closed before/],
    ["two steps, and longer than a write can take", true, 2, 900, ["7,3", "7,4", "7,5", "7,7"], /the app was closed before/],
    ["the same, in a state without a name", false, 2, 200, ["7,7"], /no record of/],
  ] as [string, boolean, number, number, string[], RegExp][]) {
    const p = await goOn("unwritten");
    await p.walkTo(7, 5);
    await p.face("N");
    await p.run(60);
    await p.settle();
    p.refuse = () => true;
    for (let i = 0; i < steps; i++) await p.press("Up", 30);
    await p.run(wait);
    const q = await p.again("unwritten-2", named ? p.save() : before_(p.save()));
    await q.run(12);
    assert.deepEqual(q.bright(), squares, what);
    assert.match(q.note, note, what);
  }
});

test("the title's demonstration walks, and nothing of it is on record", { skip }, async () => {
  // After play, back at the main menu without a restart: that play's calendar is still in work RAM.
  const q = await goOn("demo");
  await q.walkTo(7, 5);
  await q.walkTo(7, 3);
  await q.run(150);
  await q.press("C", 200);
  for (let i = 0; i < 3; i++) await q.press("Down");
  await q.press("C", 300);
  assert.equal(q.area, 255, "at the main menu");
  await q.settle();
  const record = () => [WHOLE, PART].map((name) => (q.files[name] ? json(q.files[name]).runs : []));
  const before = record();
  const places = new Set<string>();
  for (let i = 0; i < 160 && places.size < 4; i++) {
    await q.run(50, "", 8);
    if (isDemo(q.machine.ram) && q.at.x < 16) places.add(`${q.at.x},${q.at.y}`);
  }
  assert.ok(places.size >= 4, "it was seen walking");
  await q.settle();
  assert.deepEqual(record(), before);
});

test("what is walked after going back to where an earlier session was closed is written at once", { skip }, async () => {
  const p = await goOn("back-1");
  await p.walkTo(7, 5);
  const left = p.save();
  const q = await p.again("back-2");
  await q.newGame();
  await q.walkTo(7, 5);
  await q.run(30);
  // The state the first session was closed with, loaded in the middle of this one.
  q.load(left);
  await q.walkTo(9, 5);
  await q.run(12);
  const r = await q.again("back-3", q.save());
  await r.run(12);
  right(r, "closed soon after");
  assert.equal(r.note, "");
});

/** What a session leaves that was stopped after its first write. */
async function wholeOnly(files: Files, state: Saved): Promise<Files> {
  const p = await Live.open("whole", { ...files }, { from: state, battery: begun.battery });
  p.refuse = (name) => name === PART;
  await p.run(12);
  await p.settle();
  return p.files;
}

test("the two files: stopped between the writes, one lost, old, foreign or damaged", { skip }, async () => {
  let p = await goOn("files");
  await p.walkTo(7, 5);
  await p.settle();
  p = await p.again("files", p.save());
  await p.walkTo(8, 5);
  await p.settle();
  const early = { ...p.files };
  await p.walkTo(5, 6);
  await p.run(30);
  await p.settle();
  const state = p.save();
  const good = { ...p.files };
  assert.ok(good[PART], "both files are there");
  const own = p.own();
  // The same session gone on with elsewhere, to other squares.
  let other = await goOn("files", { ...begun.files });
  await other.walkTo(7, 5);
  await other.walkTo(9, 5);
  await other.settle();
  other = await other.again("files", other.save());
  await other.walkTo(9, 6);
  await other.run(30);
  await other.settle();

  // A record of its own, by the same buttons as far as they go: as long a walk.
  const foreign = await Live.open("files", {}, { from: begun.state, battery: begun.battery });
  await foreign.walkTo(7, 5);
  await foreign.walkTo(9, 5);
  await foreign.settle();
  // The same folder played on in two copies of the app.
  const copy = await Live.open("copy-1", { ...early }, { from: state, battery: begun.battery });
  await copy.walkTo(5, 9);
  await copy.settle();
  const mine = await Live.open("copy-2", { ...early }, { from: state, battery: begun.battery });
  await mine.run(30);
  await mine.settle();
  assert.equal(json(copy.files[WHOLE]).serial, json(mine.files[WHOLE]).serial, "written as often");

  const cut = (b: Uint8Array) => b.slice(0, b.length >> 1);
  const cases: [what: string, files: Files, all: boolean, renewed: boolean][] = [
    ["both", good, true, false],
    ["a new whole beside the part of the one before", { ...good, ...(await wholeOnly(good, state)) }, true, false],
    ["the part is older, of the same whole", { ...good, [PART]: early[PART] }, false, false],
    ["the part is lost", without(good, PART), false, true],
    ["the whole is lost", without(good, WHOLE), false, true],
    ["another walk's part beside this whole", { ...good, [PART]: other.files[PART] }, false, true],
    // The part has all that is new since the whole both walks began from, so nothing is missing and nothing is said.
    ["this part beside another walk's whole", { ...good, [WHOLE]: other.files[WHOLE] }, true, true],
    ["the part half written", { ...good, [PART]: cut(good[PART]) }, false, true],
    ["the whole half written", { ...good, [WHOLE]: cut(good[WHOLE]) }, false, true],
    ["both half written", { ...good, [WHOLE]: cut(good[WHOLE]), [PART]: cut(good[PART]) }, false, true],
    ["a later version", { ...good, [WHOLE]: bytes({ ...json(good[WHOLE]), version: 3 }) }, false, true],
    ["an older whole beside this part", { ...good, [WHOLE]: begun.files[WHOLE] }, true, true],
    ["another record's part beside this whole", { ...good, [PART]: foreign.files[PART] }, false, true],
    ["this part beside another record's whole", { ...good, [WHOLE]: foreign.files[WHOLE] }, false, true],
    ["the part of a copy of the folder, written as often", { ...mine.files, [PART]: copy.files[PART] }, false, true],
  ];
  for (const [what, files, all, renewed] of cases) {
    const was = { ...files };
    let q = await Live.open("files-2", { ...files }, { from: state, battery: begun.battery });
    await q.run(12);
    const wrong = q.bright().filter((s) => !own.includes(s));
    assert.deepEqual(wrong, [], `${what}: no foreign square`);
    if (all) right(q, what);
    else assert.match(q.note, /missing/, `${what}: it is said`);
    if (renewed && !all) {
      const gone = /^(the whole is lost|the whole half|both half|a later)/.test(what) ? WHOLE : PART;
      assert.ok(
        q.note.startsWith(`The file ${gone} is missing, cannot be read or is not this map's.`),
        `${what}: ${gone} is named, not "${q.note}"`,
      );
    }
    // Play goes on, is remembered, and the older files stay as they are.
    await q.walkTo(5, 9);
    await q.run(30);
    const next = q.save();
    const bright = q.bright();
    q = await q.again("files-3", next);
    await q.run(12);
    assert.deepEqual(q.bright(), bright, `${what}: remembered from there on`);
    for (const name of [WHOLE, PART]) if (renewed) assert.deepEqual(q.files[name], was[name], `${what}: ${name} stays as it is`);
    assert.equal("visits-2.json" in q.files, renewed, `${what}: ${renewed ? "a new record beside it" : "the same record"}`);
  }
});

test("a write that never lands: the whole or the part, and play goes on", { skip }, async () => {
  for (const stopped of [WHOLE, PART]) {
    const p = await goOn("landing");
    await p.walkTo(7, 5);
    await p.settle();
    let q = await p.again("landing2", p.save());
    q.refuse = (name) => name === stopped;
    await q.walkTo(5, 6);
    await q.run(30);
    // The same again in a second session, before the disk has room.
    q = await q.again("landing-twice", q.save());
    q.refuse = (name) => name === stopped;
    await q.walkTo(5, 7);
    await q.run(30);
    const last = q.save();
    const r = await q.again("landing3", last);
    await r.run(12);
    assert.deepEqual(
      r.bright().filter((s) => !r.own().includes(s)),
      [],
      `${stopped} never written: no wrong square`,
    );
    // Without the whole nothing is lost, as the part has all that is new since the last one: so nothing is said.
    if (stopped === WHOLE) right(r, "every square is back");
    assert.match(r.note, stopped === WHOLE ? /^$/ : /missing/, `${stopped}: said when squares are lost`);
    await r.walkTo(5, 9);
    await r.run(30);
    const s = await r.again("landing4", r.save());
    await s.run(12);
    assert.ok(s.bright().includes("5,9"), "and remembered from there on");
    if (stopped === WHOLE) right(s, "and nothing lost later");
  }
});

test("squares from before the record: to the party that played last, every time, and automap.json stays the app's own", {
  skip,
}, async () => {
  const line = (squares: number[]) => Array.from({ length: 256 }, (_, i) => (squares.includes(i) ? "1" : "0")).join("");
  const older = (name: string): Files => ({
    "automap.json": bytes({ 0: { stood: line([0x99, 0x9a]), game: line([1, 2]), walls: "00".repeat(256), notes: [] } }),
    "lasttime.json": bytes({
      at: 1,
      area: 0,
      x: 1,
      y: 0,
      day: 1,
      year: 900,
      party: [{ name, hp: 1, hpMax: 1, condition: "Good", age: 18 }],
    }),
  });
  const walked = await goOn("older-1");
  await walked.walkTo(7, 5);
  const from = { ...walked.save(), tag: "before", trod: new Set(["0:7,5"]) };
  const mine = await Live.open("older-2", older("Terwin III"), { from, battery: begun.battery });
  await mine.run(12);
  assert.deepEqual(mine.bright(), ["10,9", "7,5", "9,9"]);
  mine.load({ ...from, tag: "another" });
  await mine.run(12);
  assert.deepEqual(mine.bright(), ["10,9", "7,5", "9,9"], "every time");
  assert.match(mine.note, /from before each save kept its own map: .*or missing/, "and that is said");
  const other = await Live.open("older-3", older("Boris"), { from, battery: begun.battery });
  await other.run(12);
  assert.deepEqual(other.bright(), ["7,5"], "to nobody else");
  assert.match(other.note, /maybe by another party/);
  // The record from before is put right in a file of its own, and goes on there.
  const { stood } = json(other.files["automap-2.json"])[0];
  assert.equal(stood, line([0x57, 0x99, 0x9a]), "and the automap's own record goes on as ever");
  assert.deepEqual(other.files["automap.json"], older("Boris")["automap.json"], "the old file stays as it was");
});

/** Play without the game: the events the watch sends, a step every 24 frames, a new run every `every` steps. */
function longPlay(walks: Walks, steps: number, every: number, name: string, save = every): { tag: string; at: number; squares: number }[] {
  const states: { tag: string; at: number; squares: number }[] = [];
  let tag = "";
  for (let i = 0; i < steps; i++) {
    const at = 100 + i * 24;
    const square = (i * 7) % (57 * 256);
    const place = { at: String(at), clock: String(i), place: String(square) };
    if (i % every === 0) {
      const from = tag;
      tag = `${name}${i}`;
      const back = { how: "back", from, to: String(at - 1), clock: String(i - 1), place: String((square + 57 * 256 - 7) % (57 * 256)) };
      walks.event(WALK, { ...place, did: "run", tag, ...(i ? back : { how: "cartridge" }) });
    }
    walks.event(WALK, { ...place, did: "look", square: String(square), party: "Anna/0", day: "162005", ...(i ? {} : { fresh: "1" }) });
    if (i % save === save >> 1) states.push({ tag, at, squares: Math.min(i + 1, 57 * 256) });
  }
  return states;
}
/** Another session loads a state: how many squares it has, in all areas, and whether that is all. */
function known(kept: Record<string, unknown>, s: { tag: string; at: number }): [squares: number, all: boolean] {
  const w = new Walks(structuredClone(kept), 1, null, new Map());
  w.event(WALK, { did: "run", how: "back", tag: "looking", at: String(s.at + 1), from: s.tag, to: String(s.at), clock: "0", place: "0" });
  const way = w as unknown as { now: Run | null; known: Set<number> };
  return way.now ? [way.known.size, way.now.gap === 0] : [0, false];
}

test("squares from before the record: every state without a name shows them, each time, and play from it; no new game does", {
  skip,
}, async () => {
  const LINE = "This save is from before each save kept its own map: squares may be from other play, or missing.";
  const files = (name: string, squares: string[]): Files => {
    const at = squares.map((s) => Number(s.split(",")[1]) * 16 + Number(s.split(",")[0]));
    const stood = Array.from({ length: 256 }, (_, i) => (at.includes(i) ? "1" : "0")).join("");
    const party = [{ name, hp: 1, hpMax: 1, condition: "Good", age: 18 }];
    return {
      "automap.json": bytes({ 0: { stood, game: "0".repeat(256), walls: "00".repeat(256), notes: [] } }),
      "lasttime.json": bytes({ at: 1, area: 0, x: 1, y: 0, day: 1, year: 900, party }),
      // The title's demonstration never ran: its two hirelings are not in it, so its way is this play's own (mend.ts).
      "hirelings.json": bytes({}),
    };
  };
  const p = await goOn("before-both");
  const fork = await forkAt(p);
  // What the older version noted for both: 9,5 is on neither way.
  const older = ["7,3", "7,4", "7,5", "8,5", "7,6", "8,6", "9,5"].sort();
  const states = [await walkWay(p, fork, "over 8,5"), await walkWay(p, fork, "over 7,6")].map(before_);
  const shows = (q: Live, squares: string[], note: string, what: string) => {
    assert.deepEqual(q.bright(), [...squares].sort(), what);
    assert.equal(q.note, note, what);
  };
  for (const [i, k] of [
    [0, 1],
    [1, 0],
  ]) {
    const q = await Live.open("every-1", files("Terwin III", older), { from: states[i], battery: begun.battery });
    await q.run(12);
    shows(q, older, LINE, `state ${i} as the app starts`);
    for (const [n, s] of [i, k, i, i, k].entries()) {
      q.load(states[s]);
      await q.run(12);
      shows(q, older, LINE, `state ${s}, load ${n}`);
    }
    // New play goes on from it, and is this play's own.
    await q.walkTo(5, 6);
    await q.run(30);
    const on = q.save();
    const more = q.bright();
    assert.ok(more.includes("5,6") && older.every((s) => more.includes(s)));
    shows(q, more, LINE, "play from there has them too");
    q.load(states[k]);
    await q.run(12);
    shows(q, older, LINE, "the other state after that play: none of its squares");
    const r = await q.again("every-2", states[k]);
    await r.run(12);
    shows(r, older, LINE, "after a restart");
    r.load(on);
    await r.run(12);
    shows(r, more, LINE, "the newer state after a restart");
    // A new game of the same people has none of them, nor its states.
    const g = await r.again("every-new");
    await g.newGame();
    await g.walkTo(7, 5);
    await g.run(30);
    right(g, "a new game");
    const mine = g.save();
    g.load(states[i]);
    await g.run(12);
    shows(g, older, LINE, "an older state after the new game");
    const t = await g.again("every-3", mine);
    await t.run(12);
    right(t, "the new game's state after a restart");
  }
  // The line goes when each of them was walked since; another party gets none.
  const q = await Live.open("every-4", files("Terwin III", ["9,5", "7,5"]), { from: before_(fork), battery: begun.battery });
  await q.run(12);
  shows(q, ["7,5", "9,5"], LINE, "one of them not walked");
  await q.walkTo(9, 5);
  await q.run(30);
  assert.equal(q.note, "", "all walked now");
  assert.ok(q.bright().includes("9,5"));
  const other = await Live.open("every-5", files("Boris", ["9,5"]), { from: before_(fork), battery: begun.battery });
  for (let n = 0; n < 2; n++) {
    await other.run(12);
    assert.deepEqual(other.bright(), ["7,5"], "to nobody else");
    assert.match(other.note, /maybe by another party/);
    other.load(before_(fork));
  }
});

/** Made-up files of the older version: squares stood on in Middlegate, 7,3 in sector C2, and the party. */
const line256 = (squares: string[]) =>
  Array.from({ length: 256 }, (_, i) => (squares.includes(`${i % 16},${i >> 4}`) ? "1" : "0")).join("");
const areaRecord = (squares: string[]) => ({ stood: line256(squares), game: line256([]), walls: "00".repeat(256), notes: [] });
const olderFiles = (middlegate: string[]): Files => ({
  "automap.json": bytes({ 0: areaRecord(middlegate), 11: areaRecord(["7,3"]) }),
  "lasttime.json": bytes({
    at: 1,
    area: 0,
    x: 1,
    y: 0,
    day: 1,
    year: 900,
    party: [{ name: "Terwin III", hp: 1, hpMax: 1, condition: "Good", age: 18 }],
  }),
});
const FROM_BEFORE = /^This save is from before each save kept its own map: .*or missing\.$/;

test("squares taken out of the older record with the demonstration's: it is said while they are missing, and no longer", {
  skip,
}, async () => {
  const p = await goOn("taken-1");
  await p.walkTo(7, 5);
  const old = before_(p.save());
  assert.deepEqual(p.own(), ["7,3", "7,4", "7,5"]);
  const met = { level: 1, area: 0, day: 0, year: 0 };
  // Nothing else is left of Middlegate, only of the sector outside.
  const files = { ...olderFiles(["7,3", "7,4", "7,5"]), "hirelings.json": bytes({ sirhyron: met, drog: met }) };
  let q = await Live.open("taken-2", files, { from: old, battery: begun.battery });
  for (const when of ["as the app starts", "after a restart"]) {
    await q.run(12);
    assert.deepEqual(q.bright(), ["7,5"], when);
    assert.match(q.note, FROM_BEFORE, when);
    q = await q.again("taken-3", old);
  }
  await q.walkTo(7, 4);
  await q.run(30);
  assert.match(q.note, FROM_BEFORE, "7,3 is still missing");
  await q.walkTo(7, 3);
  await q.run(30);
  assert.deepEqual(q.bright(), ["7,3", "7,4", "7,5"]);
  assert.equal(q.note, "", "all walked again");
  const g = await q.again("taken-4");
  await g.newGame();
  await g.run(30);
  right(g, "a new game");
  assert.equal(g.note, "", "a new game");
});

test("squares from before the record come from the record the automap uses, whichever of its files is there or damaged", {
  skip,
}, async () => {
  const p = await goOn("which-1");
  await p.walkTo(7, 5);
  const old = before_(p.save());
  const open = async (files: Files) => {
    const q = await Live.open("which-2", { ...files }, { from: old, battery: begun.battery });
    await q.run(30);
    await q.settle();
    return q;
  };
  const damaged = new TextEncoder().encode('{"0":');
  const older = olderFiles(["7,3", "9,5"]);
  const mended = bytes({ 0: areaRecord(["10,5"]), checked: 1 });
  for (const [what, files, squares, note] of [
    ["only the old one: the demonstration's 7,3 is out", older, ["7,5", "9,5"], FROM_BEFORE],
    ["both: the one put right", { ...older, "automap-2.json": mended }, ["10,5", "7,5"], FROM_BEFORE],
    ["the one put right is damaged: the old one, put right again", { ...older, "automap-2.json": damaged }, ["7,5", "9,5"], FROM_BEFORE],
    ["the old one is damaged", { ...older, "automap.json": damaged }, ["7,5"], /no record of/],
    ["none", without(older, "automap.json"), ["7,5"], /no record of/],
  ] as [string, Files, string[], RegExp][]) {
    const q = await open(files);
    assert.deepEqual(q.bright(), squares, what);
    assert.match(q.note, note, what);
    if (files["automap.json"]) assert.deepEqual(q.files["automap.json"], files["automap.json"], `${what}: the old file stays as it was`);
    if (files["automap-2.json"] === damaged) assert.deepEqual(q.files["automap-2.json"], damaged, `${what}: and the damaged one`);
  }
});

test("the record's size: forty hours of steps in one run, and far more; the file under what the app takes", () => {
  // Some 40 steps a minute over forty hours, menus and fights between them.
  const walks = new Walks({}, 0, null, new Map());
  const states = longPlay(walks, 96_000, 1e9, "long", 1000);
  const file = { [WHOLE]: Object.fromEntries(walks.due(1e9, true))[WHOLE] };
  const size = JSON.stringify(file[WHOLE]).length;
  assert.ok(size < 2_500_000, `${size} bytes after forty hours`);
  // Every square walked by then, from the first hour to the last.
  for (const [i, s] of states.entries()) if (i % 12 === 0) assert.deepEqual(known(file, s), [s.squares, true], `state ${i}`);

  const full = new Walks({}, 0, null, new Map());
  const many = longPlay(full, 500_000, 1e9, "longer", 1000);
  const whole = { [WHOLE]: Object.fromEntries(full.due(1e9, true))[WHOLE] };
  const most = JSON.stringify(whole[WHOLE]).length;
  assert.ok(most < 7_000_000, `${most} bytes`);
  // The length of play drops nothing any more: the oldest too.
  for (const s of [many[0], many[Math.floor(many.length / 3)], many.at(-1)!]) assert.deepEqual(known(whole, s), [s.squares, true]);
});

test("a hole between the two files is said: the whole did not land after the second file had been emptied into it", () => {
  // Made-up play: by buttons it takes some 2,000 new squares in a session to get there.
  const files: Record<string, unknown> = {};
  let ms = 0;
  let refuse = "";
  const write = (w: Walks) => {
    for (const [name, value] of w.due((ms += 70_000))) if (name !== refuse) files[name] = structuredClone(value);
  };
  const run = (w: Walks, tag: string, how: Record<string, string>) =>
    w.event(WALK, { did: "run", tag, at: String(ms), clock: "0", place: "0", ...how });
  const walk = (w: Walks, first: number, last: number) => {
    for (let square = first; square < last; square++)
      w.event(WALK, {
        did: "look",
        at: String(square),
        clock: String(square),
        place: String(square),
        square: String(square),
        party: "Anna/0",
        day: "162005",
        fresh: "1",
      });
  };
  const back = (from: string, to: number) => ({ how: "back", from, to: String(to), clock: String(to), place: String(to) });
  const w = new Walks({}, 0, null, new Map());
  run(w, "one", { how: "cartridge" });
  walk(w, 1, 11);
  write(w);
  walk(w, 11, 2600);
  refuse = WHOLE;
  write(w);
  walk(w, 2600, 2610);
  run(w, "two", back("one", 2609));
  walk(w, 2610, 2620);
  write(w);
  for (const [from, to] of [
    ["one", 2609],
    ["two", 2619],
  ] as const) {
    const r = new Walks(structuredClone(files), 1, null, new Map());
    run(r, "later", back(from, to));
    const { known } = r as unknown as { known: Set<number> };
    assert.ok(known.size > 0 && known.size < to, `${from}: some squares are in no file: ${known.size} of ${to}`);
    assert.match(r.notice(new Uint8Array(65_536)), /Squares may be missing here/, `${from}: and it is said`);
  }
});

test("writes that land or fail as chance has it, over five sessions: silent only when every square is back", () => {
  let silent = 0;
  let said = 0;
  for (let seed = 1; seed <= 9; seed++) {
    let n = seed * 7919;
    const chance = (of: number) => (n = (n * 48271) % 2147483647) % of === 0;
    const files: Record<string, unknown> = {};
    const states: { tag: string; at: number; walked: Set<number> }[] = [];
    let frame = 100;
    let number = 0;
    for (let k = 0; k < 5; k++) {
      const w = new Walks(structuredClone(files), files.number ? Number(files.number) : 0, null, new Map());
      // A third of the sessions fail often, and some of them all the time.
      const bad = [1, 2, 1e9][seed % 3 === 0 ? k % 3 : 2];
      const write = () => {
        for (const [name, value] of w.due(frame * 17)) if (!chance(bad)) files[name] = structuredClone(value);
        // Noted beside it, in a file of its own that may fail as well.
        if (!chance(bad * 2)) files.number = w.n;
      };
      let from = k ? states[(n + k) % states.length] : null;
      for (let run = 0; run < 30; run++) {
        const tag = `s${seed}r${number++}`;
        const walked = new Set(from?.walked);
        const at = { at: String(++frame), clock: String(frame), place: "0" };
        const back = from && { how: "back", from: from.tag, to: String(from.at), clock: String(from.at), place: "0" };
        w.event(WALK, { ...at, did: "run", tag, ...(back ?? { how: "cartridge" }) });
        write();
        // Long enough for the whole to be written again in between.
        for (let i = 0; i < 90; i++) {
          frame += 300;
          const square = (number * 131 + i * 17) % 14_592;
          walked.add(square);
          const place = { at: String(frame), clock: String(frame), place: String(square), square: String(square) };
          w.event(WALK, { ...place, did: "look", party: "Anna/0", day: "162005", ...(from ? {} : { fresh: "1" }) });
          write();
        }
        states.push({ tag, at: frame, walked });
        from = chance(3) ? states[n % states.length] : states.at(-1)!;
      }
      const kept = Object.fromEntries(Object.entries(files).filter(([name]) => name !== "number"));
      for (const s of states.filter((_, i) => i % 7 === k)) {
        const r = new Walks(structuredClone(kept), Number(files.number ?? 0), null, new Map());
        r.event(WALK, { did: "run", how: "back", tag: "x", at: "9", from: s.tag, to: String(s.at), clock: String(s.at), place: "0" });
        const way = r as unknown as { now: Run | null; known: Set<number> };
        const known = way.now ? [...way.known].map((m) => Math.floor(m / 65_536)) : [];
        assert.ok(
          known.every((q) => s.walked.has(q)),
          `seed ${seed}, session ${k}: no wrong square`,
        );
        if (way.now && !way.now.gap) {
          silent++;
          assert.equal(known.length, s.walked.size, `seed ${seed}, session ${k}, ${s.tag}: silent, so every square is back`);
        } else said++;
      }
    }
  }
  assert.ok(silent > 60 && said > 10, `both happen: ${silent} silent, ${said} said`);
});

test("the record's limits: forty hours of steps, and which runs go first", () => {
  const walks = new Walks({}, 0, null, new Map());
  // A run every 100 steps, some 40 seconds: 3,600 of them.
  const states = longPlay(walks, 360_000, 100, "a");
  const whole = (w: Walks) => ({ "visits.json": w.due(1e9, true)[0][1] as { runs: Run[] } });
  const file = whole(walks);
  const size = JSON.stringify(file).length;
  assert.ok(size < 1_000_000, `${size} bytes after forty hours`);
  for (const i of [0, 10, 900, 3599]) assert.equal(known(file, states[i])[0], states[i].squares, `state ${i}`);
  // Up to the limit with runs of another playthrough, played before and after this one's: they go first, the oldest of them first of all.
  const other = (i: number): Run => ({
    ...file["visits.json"].runs[0],
    tag: `other${i}`,
    play: "other0",
    from: null,
    base: [],
    marks: [100, 7, 0],
  });
  const many = Array.from({ length: MAX_RUNS - states.length }, (_, i) => other(i));
  const filled = { ...file["visits.json"], runs: [...many.slice(0, 5000), ...file["visits.json"].runs, ...many.slice(5000)] };
  const full = new Walks({ "visits.json": structuredClone(filled) }, 1, null, new Map());
  const back = (at: { tag: string; at: number }, tag: string) =>
    full.event(WALK, { did: "run", how: "back", tag, at: "9", from: at.tag, to: String(at.at), clock: "0", place: "0" });
  back(states[3599], "here");
  const after = whole(full);
  assert.ok(after["visits.json"].runs.length <= MAX_RUNS * 0.9);
  assert.equal(known(after, { tag: "other0", at: 200 })[0], 0, "nothing is claimed for the oldest");
  assert.equal(known(after, { tag: `other${many.length - 1}`, at: 200 })[0], 1);
  for (const i of [0, 10, 900, 3599]) assert.equal(known(after, states[i])[0], states[i].squares, `state ${i} of the one in play`);
  // Only this playthrough left: its oldest go, and what went on from them keeps its squares.
  const alone = {
    ...file["visits.json"],
    runs: file["visits.json"].runs.map((r, i) => ({ ...r, base: i ? r.base : new Array(MAX_NUMBERS).fill(0) })),
  };
  const last = new Walks({ "visits.json": structuredClone(alone) }, 1, null, new Map());
  last.event(WALK, {
    did: "run",
    how: "back",
    tag: "there",
    at: "9",
    from: states[3599].tag,
    to: String(states[3599].at),
    clock: "0",
    place: "0",
  });
  const left = whole(last);
  assert.equal(known(left, states[0])[0], 0);
  assert.equal(known(left, states[3599])[0], states[3599].squares);
  // Eight figures and a comma at most for each number, and some 150 letters of names for each run.
  assert.ok(MAX_NUMBERS * 9 + MAX_RUNS * 150 < 8_000_000, "what the app takes");
});
