// Tap to walk (walk.ts): the press planner as a pure function, the stop rules on a made-up game
// that takes presses the way the measured one does, the setting (off by default), and the page
// host's `pad`. The last tests play the game by buttons with a ROM in the library and saved state
// (local/states/might-and-magic-2 or $MM2_STATES; skipped without them). Never writes the game's
// memory: the made-up game is the test's own array.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Genesis, buttonMask } from "../../../machine/src/genesis.ts";
import type { MachineState } from "../../../machine/src/genesis.ts";
import { decodeState } from "../../../machine/src/state.ts";
import { readCartridge } from "../../../machine/src/cartridge.ts";
import { setupObserver } from "../../../standalone/pagehost.ts";
import { MemoryStore, companionStore } from "../../../standalone/routes.ts";
import { findGames } from "../../library.ts";
import { game } from "../module.ts";
import { PARTY, routeTo } from "../panels.ts";
import type { AutomapView, Side } from "../panels.ts";
import { ORIGINAL, openCompanion, settingsFrom } from "../views.ts";
import type { PageViews } from "../views.ts";
import {
  PRESS_BITS,
  PRESS_GAP,
  PRESS_TIMEOUT,
  Walker,
  afterPress,
  boxOpen,
  planPresses,
  poseOf,
  walkOn,
  walkRefusal,
  wayFor,
} from "../walk.ts";
import type { Held } from "../walk.ts";
import { pagePanels } from "../companion/pagepanels.ts";
import { canWalk, walkLine, walking } from "../companion/panels/shared.ts";
import { localPath } from "../../shared/localdata.ts";

const NOTHING: Held = { buttons: 0, any: false };
const cell = (w: number, s: number, e: number, n: number) => w | (s << 2) | (e << 4) | (n << 6);

/**
 * A made-up town (area 0): a ring of open squares round a block, x 0 to 2 and y 0 to 2 with 1,1
 * walled off, and a door from 2,2 east to 3,2. One member, who has Cartographer, and the game's
 * own Auto-Map holding every square of the ring.
 */
function town(x = 0, y = 0, facing: Side = "N", area = 0): Uint8Array {
  const r = new Uint8Array(0x10000);
  r[0xf3a2] = area;
  r[0xf3a4] = x;
  r[0xf3a6] = y;
  r[0xf3b4] = facing.charCodeAt(0);
  r[0xcb91] = 3;
  r.fill(cell(1, 1, 1, 1), 0xf422, 0xf422 + 256);
  const set = (cx: number, cy: number, c: number) => (r[0xf422 + cy * 16 + cx] = c);
  set(0, 0, cell(1, 1, 0, 0));
  set(1, 0, cell(0, 1, 0, 1));
  set(2, 0, cell(0, 1, 1, 0));
  set(0, 1, cell(1, 0, 1, 0));
  set(2, 1, cell(1, 0, 1, 0));
  set(0, 2, cell(1, 0, 0, 1));
  set(1, 2, cell(0, 1, 0, 1));
  set(2, 2, cell(0, 0, 2, 1));
  set(3, 2, cell(2, 1, 1, 1));
  const name = "Tester";
  r[PARTY] = name.length;
  for (let i = 0; i < name.length; i++) r[PARTY + 1 + i] = name.charCodeAt(i);
  r[PARTY + 0x55] = 3;
  // The game's own Auto-Map: rows y 0 to 2, x 0 to 2 (the highest bit is x 0).
  for (const row of [0, 1, 2]) r[0xf642 + row * 2] = row === 1 ? 0xa0 : 0xe0;
  return r;
}

/** A made-up game: reads a held press only when idle, as measured (busy 15 frames after each), and repeats a held one. */
class FakeGame {
  ram: Uint8Array;
  busy = 0;
  taken: string[] = [];
  /** Called after each press the game takes (to open a box, start a fight, move the party elsewhere). */
  after: (game: FakeGame) => void = () => {};
  constructor(ram: Uint8Array) {
    this.ram = ram;
  }
  frame(bits: number): void {
    if (this.busy > 0) return void this.busy--;
    const press = (Object.keys(PRESS_BITS) as (keyof typeof PRESS_BITS)[]).find((p) => bits & PRESS_BITS[p]);
    if (!press || boxOpen(this.ram)) return;
    const pose = poseOf(this.ram)!;
    if (press === "Up" && (this.ram[0xf422 + pose.y * 16 + pose.x] >> { W: 0, S: 2, E: 4, N: 6 }[pose.facing]) & 1) return; // a wall
    const next = afterPress(pose, press);
    this.ram[0xf3a4] = next.x;
    this.ram[0xf3a6] = next.y;
    this.ram[0xf3b4] = next.facing.charCodeAt(0);
    this.taken.push(press);
    this.busy = 15;
    this.after(this);
  }
}

/** Runs the walker against the made-up game until it is no longer walking; `held` says what the player holds on each frame. */
function runWalk(walker: Walker, fake: FakeGame, held: (frame: number) => Held = () => NOTHING, most = 2000): number {
  let frame = 0;
  for (; frame < most && walker.state === "walking"; frame++) {
    const h = held(frame);
    fake.frame(walker.pad(fake.ram, h) | h.buttons);
  }
  return frame;
}

/** The automap of a made-up snapshot through the companion's own logic, with tap to walk on. */
function open(ram: Uint8Array, settings: Record<string, unknown> = { walk: true }) {
  const kept: Record<string, unknown> = {};
  const logic = openCompanion({ rom: null, kept, keep: (name, value) => (kept[name] = value) }, () => 0);
  logic.act({ kind: "set", settings });
  return { logic, kept, views: () => logic.observe(ram) };
}

test("the press planner: the turns that face each square, then a step", () => {
  assert.deepEqual(PRESS_BITS, { Up: buttonMask("Up"), Left: buttonMask("Left"), Right: buttonMask("Right") }, "the machine's own bits");
  assert.deepEqual(
    afterPress({ x: 5, y: 6, facing: "S" }, "Left"),
    { x: 5, y: 6, facing: "E" },
    "as measured: facing south, Left faces east",
  );
  assert.deepEqual(afterPress({ x: 5, y: 6, facing: "S" }, "Right"), { x: 5, y: 6, facing: "W" });
  assert.deepEqual(afterPress({ x: 5, y: 6, facing: "S" }, "Up"), { x: 5, y: 5, facing: "S" });
  const presses = (from: { x: number; y: number; facing: Side }, way: { x: number; y: number }[]) =>
    planPresses(from, way)
      ?.map((s) => s.press)
      .join(" ");
  assert.equal(
    presses({ x: 0, y: 0, facing: "N" }, [
      { x: 0, y: 1 },
      { x: 0, y: 2 },
    ]),
    "Up Up",
    "straight on: no turn",
  );
  assert.equal(presses({ x: 0, y: 0, facing: "N" }, [{ x: 1, y: 0 }]), "Right Up");
  assert.equal(
    presses({ x: 1, y: 0, facing: "N" }, [{ x: 0, y: 0 }]),
    "Left Up",
    "a quarter turn to the left is one Left, never three Rights",
  );
  assert.equal(presses({ x: 0, y: 1, facing: "N" }, [{ x: 0, y: 0 }]), "Right Right Up", "about turn: two Rights");
  assert.equal(
    presses({ x: 0, y: 0, facing: "W" }, [
      { x: 0, y: 1 },
      { x: 1, y: 1 },
      { x: 1, y: 0 },
    ]),
    "Right Up Right Up Right Up",
  );
  assert.deepEqual(planPresses({ x: 0, y: 0, facing: "N" }, []), [], "nowhere to go: no press");
  assert.equal(planPresses({ x: 0, y: 0, facing: "N" }, [{ x: 2, y: 0 }]), null, "a square not beside the one before: no plan");
  assert.equal(planPresses({ x: 0, y: 0, facing: "N" }, [{ x: 1, y: 1 }]), null, "nor a diagonal");
  // Every step says where the party must be once the game has taken it.
  const plan = planPresses({ x: 0, y: 0, facing: "N" }, [
    { x: 1, y: 0 },
    { x: 2, y: 0 },
  ])!;
  assert.deepEqual(
    plan.map((s) => `${s.expect.x},${s.expect.y}${s.expect.facing}`),
    ["0,0E", "1,0E", "2,0E"],
  );
  // No press other than a turn or a step forward is ever planned.
  assert.ok(plan.every((s) => s.press === "Left" || s.press === "Right" || s.press === "Up"));
});

test("the way goes round a square to avoid when another way is known", () => {
  const cells = Array.from(town().subarray(0xf422, 0xf422 + 256)).map((c, i) => (i % 16 < 3 && i < 48 && i !== 17 ? c : -1));
  const from = { x: 0, y: 0 };
  const to = { x: 2, y: 0 };
  assert.deepEqual(routeTo(cells, from, to), [
    { x: 1, y: 0 },
    { x: 2, y: 0 },
  ]);
  assert.equal(routeTo(cells, from, to, false, new Set([1]))?.length, 6, "round the ring");
  assert.equal(routeTo(cells, from, to, false, new Set([1, 16])), null, "both ways closed: none");
  assert.deepEqual(routeTo(cells, from, { x: 1, y: 0 }, false, new Set([1])), [{ x: 1, y: 0 }], "the target may be a square to avoid");
});

test("a walk on the made-up game: presses held until taken, one at a time, to the square", () => {
  const fake = new FakeGame(town(0, 0, "N"));
  const { views } = open(fake.ram);
  const map = views().automap;
  assert.equal(map.on, true);
  const walker = new Walker();
  assert.equal(walker.start(fake.ram, wayFor(map, { x: 2, y: 2 })), "");
  assert.equal(walker.state, "walking");
  assert.match(walker.text, /^Walking to 2,2: 4 steps to go/);
  const bits: number[] = [];
  let frames = 0;
  while (walker.state === "walking" && frames++ < 1000) {
    const b = walker.pad(fake.ram, NOTHING);
    bits.push(b);
    fake.frame(b);
  }
  assert.equal(walker.state, "arrived");
  assert.equal(walker.text, "Arrived at 2,2.");
  assert.deepEqual(poseOf(fake.ram), { x: 2, y: 2, facing: "E" });
  assert.deepEqual(fake.taken, ["Up", "Up", "Right", "Up", "Up"], "exactly the planned presses reached the game");
  assert.ok(
    bits.every((b) => b === 0 || b === 1 || b === 4 || b === 8),
    "never two buttons together, never A, B, C or Start",
  );
  // After each press taken there are frames with nothing held.
  const runs = bits.join("").replace(/0+$/, "").split(/[^0]+/).filter(Boolean);
  assert.ok(runs.length >= 4 && runs.every((r) => r.length >= PRESS_GAP), "a gap between presses");
  assert.equal(walker.pad(fake.ram, NOTHING), 0, "nothing more is pressed once it has arrived");
});

test("stops at once: the player's own button or key, and it never tries again", () => {
  for (const held of [
    { buttons: buttonMask("B"), any: true },
    { buttons: 0, any: true },
  ]) {
    const fake = new FakeGame(town(0, 0, "N"));
    const walker = new Walker();
    walker.start(fake.ram, [
      { x: 0, y: 1 },
      { x: 0, y: 2 },
      { x: 1, y: 2 },
    ]);
    const frames = runWalk(walker, fake, (f) => (f === 20 ? held : NOTHING));
    assert.equal(frames, 21, "the very frame the player pressed");
    assert.equal(walker.state, "stopped");
    assert.equal(walker.text, "Stopped at 0,2: you pressed a button or a key.");
    const taken = fake.taken.length;
    for (let f = 0; f < 300; f++) fake.frame(walker.pad(fake.ram, NOTHING));
    assert.equal(fake.taken.length, taken, "no retry");
    assert.equal(walker.state, "stopped");
  }
  // The key or button that asked for the walk is let go first: it does not stop the walk it started.
  const fake = new FakeGame(town(0, 0, "N"));
  const walker = new Walker();
  walker.start(fake.ram, [{ x: 0, y: 1 }]);
  for (let f = 0; f < 10; f++) assert.equal(walker.pad(fake.ram, { buttons: 0, any: true }), 0, "nothing pressed while it is still down");
  assert.equal(walker.state, "walking");
  runWalk(walker, fake);
  assert.equal(walker.state, "arrived");
});

test("stops at once: a fight, a message box, a square or facing not expected, another area, the map gone", () => {
  const cases: [string, (g: FakeGame) => void, RegExp][] = [
    ["a fight", (g) => ((g.ram[0xfe4a] = 2), (g.ram[0xfdc2] = 24)), /^Stopped at 0,1: a fight started\.$/],
    ["a message box", (g) => (g.ram[0x3d04] = 0x80), /^Stopped at 0,1: the game is showing a message\.$/],
    ["another square", (g) => (g.ram[0xf3a4] = 2), /^Stopped at 0,0: the party is at 2,1 facing N, which is not on the way\.$/],
    [
      "another facing",
      (g) => (g.ram[0xf3b4] = "S".charCodeAt(0)),
      /^Stopped at 0,0: the party is at 0,1 facing S, which is not on the way\.$/,
    ],
    ["another area", (g) => (g.ram[0xf3a2] = 11), /^Stopped at 0,0: the party is now in Sector C2\.$/],
    ["no map", (g) => (g.ram[0xf3b4] = 0), /^Stopped at 0,0: the game left the map\.$/],
  ];
  for (const [name, happen, text] of cases) {
    const fake = new FakeGame(town(0, 0, "N"));
    let done = false;
    fake.after = (g) => {
      if (!done) happen(g);
      done = true;
    };
    const walker = new Walker();
    walker.start(fake.ram, [
      { x: 0, y: 1 },
      { x: 0, y: 2 },
      { x: 1, y: 2 },
    ]);
    runWalk(walker, fake);
    assert.equal(walker.state, "stopped", name);
    assert.match(walker.text, text, name);
    assert.deepEqual(fake.taken, ["Up"], `${name}: nothing pressed after it`);
    assert.equal(walker.pad(fake.ram, NOTHING), 0);
  }
});

test("a box at the square walked to is an arrival; a press the game does not take is given up; a side not open is not walked into", () => {
  // The last step opens the place's own box: arrived, not stopped.
  const fake = new FakeGame(town(0, 0, "N"));
  fake.after = (g) => {
    if (g.taken.length === 2) g.ram[0x3d04] = 0x80;
  };
  const walker = new Walker();
  walker.start(fake.ram, [
    { x: 0, y: 1 },
    { x: 0, y: 2 },
  ]);
  runWalk(walker, fake);
  assert.deepEqual([walker.state, walker.text], ["arrived", "Arrived at 0,2."]);
  // A game that is not reading presses (a menu the walk cannot see): given up after PRESS_TIMEOUT frames.
  const deaf = new FakeGame(town(0, 0, "N"));
  deaf.busy = 100000;
  const w2 = new Walker();
  w2.start(deaf.ram, [{ x: 0, y: 1 }]);
  const frames = runWalk(w2, deaf);
  assert.equal(frames, PRESS_TIMEOUT + 1);
  assert.equal(w2.text, "Stopped at 0,0: the game did not take the press (a step forward).");
  // The wall in the game is not the one the way was made from: no press at all.
  const walled = new FakeGame(town(0, 0, "N"));
  walled.ram[0xf422] = cell(1, 1, 0, 1);
  const w3 = new Walker();
  w3.start(walled.ram, [{ x: 0, y: 1 }]);
  runWalk(w3, walled);
  assert.equal(w3.text, "Stopped at 0,0: the way ahead is not open.");
  assert.deepEqual(walled.taken, []);
});

test("a walk is refused, with the reason: off, outside a town, no way known, a box open, a fight", () => {
  const map = (ram: Uint8Array, settings: Record<string, unknown> = { walk: true }): AutomapView => open(ram, settings).views().automap;
  assert.equal(walkOn(undefined), false);
  assert.equal(walkOn("on") && walkOn(true), true);
  assert.match(walkRefusal(false, map(town())), /^Tap to walk is off/);
  assert.equal(walkRefusal(true, map(town())), "");
  assert.equal(walkRefusal(true, map(town(0, 0, "N", 11))), "Tap to walk works in towns only.", "a sector");
  assert.equal(walkRefusal(true, map(town(0, 0, "N", 17))), "Tap to walk works in towns only.", "a cavern");
  for (const area of [0, 1, 2, 3, 4]) assert.equal(walkRefusal(true, map(town(0, 0, "N", area))), "", "the five towns");
  assert.match(walkRefusal(true, map(town(), { walk: true, automap: "off" })), /^Tap to walk needs the automap/);
  const w = new Walker();
  assert.equal(w.start(town(0, 0, "N", 11), [{ x: 0, y: 1 }]), "Tap to walk works in towns only.");
  assert.equal(w.start(town(), null), "No way known yet through the squares on the map.");
  assert.equal(w.start(town(), []), "The party is already there.");
  const boxed = town();
  boxed[0x3d04] = 0x80;
  assert.equal(w.start(boxed, [{ x: 0, y: 1 }]), "The game is showing a message: answer it first.");
  const fight = town();
  fight[0xfe4a] = 1;
  fight[0xfdc2] = 24;
  assert.equal(w.start(fight, [{ x: 0, y: 1 }]), "Not in a fight.");
  assert.equal(w.state, "stopped");
  assert.equal(w.pad(town(), NOTHING), 0);
  // A way through a square the map does not have is no way: only 3,2 beyond the door may be unknown, as the target.
  const m = map(town());
  assert.deepEqual(wayFor(m, { x: 3, y: 2 })?.at(-1), { x: 3, y: 2 }, "the target itself may be a square not stood on yet");
  assert.equal(wayFor(m, { x: 4, y: 2 }), null, "but nothing beyond it");
});

test("the setting is off by default, and the page's logic walks only with it on", () => {
  assert.equal(ORIGINAL.walk, false);
  assert.equal(settingsFrom({}).walk, false);
  assert.equal(settingsFrom({ walk: "on" }).walk, true);
  assert.equal(settingsFrom({ walk: "yes" }).walk, false);
  const fake = new FakeGame(town(0, 0, "N"));
  const { logic, kept } = open(fake.ram, {});
  let v = logic.observe(fake.ram) as PageViews;
  assert.deepEqual([v.settings.walk, v.walk.on, v.walk.state, canWalk(v)], [false, false, "idle", false]);
  logic.act({ kind: "walk", area: 0, x: 0, y: 2 });
  v = logic.observe(fake.ram);
  assert.equal(v.walk.state, "stopped");
  assert.match(v.walk.text, /^Tap to walk is off/);
  for (let f = 0; f < 100; f++) assert.equal(logic.pad(fake.ram, NOTHING), 0, "off: nothing is ever pressed");
  assert.equal(walkLine(v, true), "", "and the panels say nothing of it");
  // On: kept with the other settings, and the walk goes.
  logic.act({ kind: "set", settings: { walk: true } });
  assert.equal((kept["settings.json"] as { walk: boolean }).walk, true);
  logic.act({ kind: "walk", area: 0, x: 0, y: 2 });
  v = logic.observe(fake.ram);
  assert.deepEqual([v.walk.state, canWalk(v), walking(v)], ["walking", true, true]);
  assert.deepEqual(v.walk.way, [
    { x: 0, y: 1 },
    { x: 0, y: 2 },
  ]);
  assert.deepEqual(v.walk.target, { x: 0, y: 2 });
  for (let f = 0; f < 200; f++) fake.frame(logic.pad(fake.ram, NOTHING));
  v = logic.observe(fake.ram);
  assert.deepEqual([v.walk.state, v.walk.text, v.automap.party], ["arrived", "Arrived at 0,2.", { x: 0, y: 2, facing: "N" }]);
  assert.equal(walkLine(v, false), "Arrived at 0,2.");
  // Another area's square, and Stop.
  logic.act({ kind: "walk", area: 3, x: 0, y: 0 });
  assert.equal(logic.observe(fake.ram).walk.text, "That square is not in the area the party is in.");
  logic.act({ kind: "walk", area: 0, x: 2, y: 0 });
  for (let f = 0; f < 30; f++) fake.frame(logic.pad(fake.ram, NOTHING));
  logic.act({ kind: "stopwalk" });
  assert.equal(logic.observe(fake.ram).walk.text, "Stopped.");
  const taken = fake.taken.length;
  for (let f = 0; f < 100; f++) fake.frame(logic.pad(fake.ram, NOTHING));
  assert.equal(fake.taken.length, taken);
  // Turned off in the middle of a walk: it stops.
  logic.act({ kind: "walk", area: 0, x: 2, y: 2 });
  assert.equal(logic.observe(fake.ram).walk.state, "walking");
  logic.act({ kind: "set", settings: { walk: false } });
  assert.equal(logic.observe(fake.ram).walk.state, "stopped");
  assert.equal(logic.pad(fake.ram, NOTHING), 0);
});

test("the page host hands the companion's presses on (PageObserver.pad), and only this game has any", async () => {
  const store = companionStore(new MemoryStore(), "might-and-magic-2");
  const observer = await setupObserver(pagePanels, { rom: new Uint8Array(0), store, now: () => 0 });
  assert.equal(typeof observer.pad, "function");
  const fake = new FakeGame(town(0, 0, "N"));
  observer.take(4, fake.ram, []);
  observer.act!({ kind: "set", settings: { walk: true } });
  observer.views();
  observer.act!({ kind: "walk", area: 0, x: 0, y: 1 });
  assert.equal((observer.views() as PageViews).walk.state, "walking");
  assert.equal(observer.pad!(fake.ram, NOTHING), PRESS_BITS.Up);
  const plain = await setupObserver({ open: () => ({ observe: () => ({}) }), panels: [] }, { rom: new Uint8Array(0), store, now: () => 0 });
  assert.equal(plain.pad, undefined, "a companion without presses gives the player nothing to call");
});

const found = findGames().find((g) => g.known.game.id === "might-and-magic-2");
const STATES = process.env.MM2_STATES ?? localPath("states/might-and-magic-2");
const TOWN = join(STATES, "middlegate-cartographer.state");
const rom = found ? new Uint8Array(readFileSync(found.path)) : null;
const skip = rom && existsSync(TOWN) ? false : "no ROM or no saved state";
const at = (m: Genesis) => `${m.ram[0xf3a4]},${m.ram[0xf3a6]}${String.fromCharCode(m.ram[0xf3b4])}`;

/** The game and the page's logic as the player runs them: each frame the walk's button with the player's own, a look every 4 frames. */
class Rig {
  m = new Genesis(rom!, { render: false, sound: false, cartridge: readCartridge(rom!, game.cartridge) });
  logic = openCompanion({ rom, kept: {}, keep: () => {} }, () => 0);
  views!: PageViews;
  frames = 0;
  /** The frame each of the walk's presses began, with its button. */
  presses: { press: string; frame: number }[] = [];
  /** The frame the game took each press (the square or the facing changed), and whether it was a step. */
  taken: { step: boolean; frame: number }[] = [];
  private last = 0;
  constructor() {
    this.m.restore(decodeState(new Uint8Array(readFileSync(TOWN))) as MachineState);
    this.logic.act({ kind: "set", settings: { walk: true } });
    this.run(8);
  }
  run(n: number, player = 0, key = false): void {
    for (let i = 0; i < n; i++) {
      const auto = this.logic.pad(this.m.ram, { buttons: player, any: key || player !== 0 });
      if (auto && auto !== this.last) this.presses.push({ press: auto === 1 ? "Up" : auto === 4 ? "Left" : "Right", frame: this.frames });
      this.last = auto;
      const before = at(this.m);
      this.m.setButtons(0, auto | player);
      this.m.runFrame();
      this.frames++;
      if (at(this.m) !== before) this.taken.push({ step: at(this.m).slice(0, -1) !== before.slice(0, -1), frame: this.frames });
      if (this.frames % 4 === 0) this.views = this.logic.observe(this.m.ram.slice());
    }
  }
  tap(button: string, after = 60): void {
    this.run(4, buttonMask(button));
    this.run(after);
  }
  walk(x: number, y: number): string {
    this.presses = [];
    this.taken = [];
    this.logic.act({ kind: "walk", area: 0, x, y });
    const from = this.frames;
    this.run(4);
    while (this.views.walk.state === "walking" && this.frames - from < 4000) this.run(1);
    this.run(4);
    return `${this.views.walk.state} at ${at(this.m)}: ${this.views.walk.text}`;
  }
}

test("buttons only: walks to two services and a pin in Middlegate, and the frames a turn and a step need", { skip }, () => {
  const r = new Rig();
  assert.equal(at(r.m), "5,6S");
  // The tavern, beside the start: a turn and a step, and its own box opens afterwards.
  assert.equal(r.walk(4, 6), "arrived at 4,6W: Arrived at 4,6.");
  assert.deepEqual(
    r.presses.map((p) => p.press),
    ["Right", "Up"],
  );
  r.run(90);
  assert.equal(boxOpen(r.m.ram), true, "the tavern's box, as when the player steps in");
  assert.equal(r.views.scene, "town");
  assert.equal(r.walk(5, 6), "stopped at 4,6W: The game is showing a message: answer it first.");
  r.tap("C");
  r.tap("B");
  assert.equal(boxOpen(r.m.ram), false);
  // The Cartographer's teacher at 0,15, across the squares on the game's own Auto-Map.
  assert.equal(r.walk(0, 15), "arrived at 0,15W: Arrived at 0,15.");
  assert.equal(r.presses.filter((p) => p.press === "Up").length, 15, "15 steps");
  // The frames from one press taken to the next taken: what a turn and a step need before the game reads again.
  const gaps = r.taken.slice(1).map((t, i) => ({ step: r.taken[i].step, frames: t.frame - r.taken[i].frame }));
  const range = (step: boolean) => {
    const f = gaps.filter((g) => g.step === step).map((g) => g.frames);
    return [Math.min(...f), Math.max(...f)];
  };
  const [stepLeast, stepMost] = range(true);
  const [turnLeast, turnMost] = range(false);
  if (process.env.MM2_WALK_FRAMES)
    console.log(`frames to the next press taken: after a step ${stepLeast} to ${stepMost}, after a turn ${turnLeast} to ${turnMost}`);
  // Measured: 12 to 27 after a step, 16 to 25 after a turn; never as long as the walk waits for a press
  // (PRESS_TIMEOUT).
  assert.ok(stepLeast >= 8 && stepMost <= 40 && stepMost < PRESS_TIMEOUT, `a step: ${stepLeast} to ${stepMost} frames`);
  assert.ok(turnLeast >= 8 && turnMost <= 40 && turnMost < PRESS_TIMEOUT, `a turn: ${turnLeast} to ${turnMost} frames`);
  r.run(120);
  assert.equal(boxOpen(r.m.ram), true, "the teacher's offer");
  r.tap("B");
  if (boxOpen(r.m.ram)) r.tap("C"), r.tap("B");
  assert.equal(boxOpen(r.m.ram), false);
  // A pin dropped on 8,10, then walked to.
  r.logic.act({ kind: "note", area: 0, x: 8, y: 10, text: "quest" });
  assert.equal(r.walk(8, 10), "arrived at 8,10E: Arrived at 8,10.");
  assert.deepEqual(r.views.automap.notes, [{ x: 8, y: 10, text: "quest" }]);
  assert.equal(r.walk(14, 1), "stopped at 8,10E: No way known yet through the squares on the map.");
});

test("buttons only: a walk stopped by a pressed key, by the player's own button, and by a message on the way", { skip }, () => {
  const r = new Rig();
  // A key that is no console button, 40 frames into a walk of 7 steps.
  r.logic.act({ kind: "walk", area: 0, x: 5, y: 11 });
  r.run(40);
  r.presses = [];
  r.run(2, 0, true);
  r.run(30);
  assert.equal(r.views.walk.state, "stopped");
  assert.match(r.views.walk.text, /you pressed a button or a key\.$/);
  // A press the game had already read is still carried out; nothing is pressed after the key.
  const where = at(r.m);
  r.run(200);
  assert.equal(at(r.m), where, "it stays where the player stopped it");
  assert.deepEqual(r.presses, [], "no press after the key");
  // The player's own turn while the walk is on: the game takes the player's press, and the walk ends.
  r.logic.act({ kind: "walk", area: 0, x: 5, y: 11 });
  r.run(30);
  r.run(4, buttonMask("Left"));
  r.run(60);
  assert.equal(r.views.walk.state, "stopped");
  r.run(200);
  assert.equal(r.views.walk.state, "stopped", "never tries again by itself");
  // A message on the way: from 5,6 to 4,7 the only known way enters the tavern (4,6) facing west, and its box opens.
  const t = new Rig();
  assert.equal(t.walk(4, 6), "arrived at 4,6W: Arrived at 4,6.");
  t.run(90);
  t.tap("C");
  t.tap("B");
  t.tap("Right", 40);
  t.tap("Up");
  assert.equal(at(t.m), "4,7N", "by hand, one square north of the tavern");
  // Back through the tavern from the north: it says nothing that way, and the walk goes on to 5,6.
  assert.equal(t.walk(5, 6), "arrived at 5,6E: Arrived at 5,6.");
  assert.equal(t.walk(4, 7), "stopped at 4,6W: Stopped at 4,6: the game is showing a message.");
  assert.deepEqual(t.presses.map((p) => p.press).slice(0, 3), ["Right", "Right", "Up"]);
  t.run(120);
  assert.equal(boxOpen(t.m.ram), true);
  assert.equal(at(t.m), "4,6W", "nothing was pressed into the box");
  // The box is the one the player's own step gets: the message and the game's state beside it are the same bytes.
  const hand = new Rig();
  hand.tap("Right", 30);
  hand.tap("Up", 300);
  t.run(120);
  assert.equal(at(hand.m), "4,6W");
  assert.deepEqual(Array.from(t.m.ram.subarray(0xf000, 0xf400)), Array.from(hand.m.ram.subarray(0xf000, 0xf400)));
});
